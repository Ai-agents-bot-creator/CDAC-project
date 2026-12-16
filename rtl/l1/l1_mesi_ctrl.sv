`timescale 1ns/1ps
// l1_mesi_ctrl.sv — L1 MESI controller (4-set x 4-way, tree-PLRU)
// Fixes applied:
//   1. Added noc_req_ready handshake so TX serializer & issue never drop flits on backpressure.
//   2. Clears way_valid/way_dirty immediately when evicting an E/M PLRU victim (B2),
//      preventing rx_other stale matches while awaiting PUTACK.
//   3. Stores 16x512 way_data and 4x512 txq_data in unreset Distributed LUTRAM
//      and streams TX data directly from txq_data[tx_rd] (saves >10,700 FFs/tile).
`ifndef L1_MESI_CTRL_SV
`define L1_MESI_CTRL_SV

module l1_mesi_ctrl import tile_pkg::*; (
  input  logic                  clk,
  input  logic                  rst_n,
  input  logic [TILE_ID_W-1:0]  tile_id,
  // Core interface (LLD req/rsp + legacy core_evict_valid compatibility)
  input  logic                  core_req_valid,
  output logic                  core_req_ready,
  input  core_req_e             core_req_type,
  input  logic                  core_req_is_write,
  input  logic [ADDR_W-1:0]     core_req_addr,
  input  logic [LINE_BITS-1:0]  core_req_wdata,
  input  logic                  core_evict_valid,
  output logic                  core_rsp_valid,
  output logic [LINE_BITS-1:0]  core_rsp_rdata,
  output logic                  core_rsp_hit,
  output logic                  core_rsp_ack,
  // L2 bank interface (R3 frozen / unused on F1-F8)
  output logic                  bank_req_valid,
  output logic                  bank_req_is_write,
  output logic [ADDR_W-1:0]     bank_req_addr,
  output logic [LINE_BITS-1:0]  bank_req_wdata,
  output logic [LINE_BITS/8-1:0] bank_req_wstrb,
  output bank_src_e             bank_req_source,
  input  logic                  bank_rsp_valid,
  input  logic [LINE_BITS-1:0]  bank_rsp_rdata,
  input  logic [LINE_BITS/8-1:0] bank_rsp_rstrb,
  input  logic                  bank_rsp_rlast,
  // NoC interface (flit level, 64 b; L1 <-> intra_tile_mux)
  output logic                  noc_req_valid,
  output logic [FLIT_W-1:0]     noc_req_flit,
  input  logic                  noc_req_ready,
  input  logic                  noc_rsp_valid,
  input  logic [FLIT_W-1:0]     noc_rsp_flit,
  output logic                  noc_rsp_ready,
  // Observability
  output l1_state_t             mesi_state,
  output logic [ADDR_W-1:0]     line_addr,
  output logic [LINE_BITS-1:0]  line_data,
  output logic                  vic_valid_o,
  output l1_state_t             vic_state_o,
  output logic [ADDR_W-1:0]     vic_addr_o,
  output logic                  rx_oflow_o,
  output logic                  tx_oflow_o,
  output logic                  dispatch_o,
  output msg_type_t             rx_msg_o,
  output logic                  abort_o
);

  localparam int WAY_W      = $clog2(L1_WAYS); // 2
  localparam int TOTAL_WAYS = L1_SETS * L1_WAYS; // 16
  localparam int TX_DEPTH   = 4;

  l1_state_t            state;
  logic [ADDR_W-1:0]    addr_q, vic_addr;
  logic [LINE_BITS-1:0] data_q;
  logic [LINE_BITS-1:0] wdata_q;
  logic                 vic_valid;
  logic                 evict_pend;
  logic                 flush_pend;
  l1_state_t            vic_state;

  // Small metadata in FFs
  logic                 way_valid [L1_SETS][L1_WAYS];
  logic [L1_TAG_W-1:0]  way_tag   [L1_SETS][L1_WAYS];
  logic                 way_dirty [L1_SETS][L1_WAYS];
  l1_state_t            way_state [L1_SETS][L1_WAYS];
  logic [PLRU_BITS-1:0] plru      [L1_SETS];

  // Cache line data in unreset Distributed LUTRAM (16 x 512)
  (* ram_style = "distributed" *)
  logic [LINE_BITS-1:0] way_data_ram [0:TOTAL_WAYS-1];

  logic [L1_SET_W-1:0]  cur_set;
  logic [WAY_W-1:0]     cur_way;

  // TX engine
  msg_type_t            txq_msg  [TX_DEPTH];
  logic [ADDR_W-1:0]    txq_addr [TX_DEPTH];
  (* ram_style = "distributed" *)
  logic [LINE_BITS-1:0] txq_data [0:TX_DEPTH-1];
  logic                 txq_we   [TX_DEPTH];
  logic                 txq_excl [TX_DEPTH];

  logic [$clog2(TX_DEPTH)-1:0] tx_wr, tx_rd;
  logic [2:0]           tx_cnt;
  logic                 tx_busy;
  logic [3:0]           tx_flt;
  logic [5:0]           tx_len;

  msg_type_t            tx_cur_msg;
  logic [ADDR_W-1:0]    tx_cur_addr;
  logic                 tx_cur_we, tx_cur_excl;
  logic [LINE_BITS-1:0] tx_cur_data;

  // Issue stage
  msg_type_t            iss0_msg,  iss1_msg;
  logic [ADDR_W-1:0]    iss0_addr, iss1_addr;
  logic [LINE_BITS-1:0] iss0_data;
  logic                 iss0_we, iss1_we, iss0_excl, iss1_excl;
  logic [1:0]           iss_n;

  // RX engine (single-buffered 9-flit reassembler)
  logic                 rx_active;
  logic [3:0]           rx_flt;
  msg_type_t            rx_hdr_msg;
  logic [ADDR_W-1:0]    rx_hdr_addr;
  logic                 rx_hdr_excl;
  logic [447:0]         rx_data;
  logic                 rx_pending;
  msg_type_t            rx_msg;
  logic [ADDR_W-1:0]    rx_addr;
  logic                 rx_excl;
  logic [LINE_BITS-1:0] rx_line;
  logic                 rx_publish;

  function automatic logic [ADDR_W-1:0] line_of(input logic [ADDR_W-1:0] a);
    line_of = a & ~((1 << OFFSET_W) - 1);
  endfunction

  function automatic logic is_stable(input l1_state_t s);
    case (s)
      L1_I, L1_S, L1_E, L1_M: is_stable = 1'b1;
      default:                is_stable = 1'b0;
    endcase
  endfunction

  function automatic logic is_miss(input l1_state_t s);
    case (s)
      L1_IS_D, L1_IM_D, L1_SM_D: is_miss = 1'b1;
      default:                   is_miss = 1'b0;
    endcase
  endfunction

  function automatic logic is_held(input l1_state_t s);
    case (s)
      L1_S, L1_E, L1_M: is_held = 1'b1;
      default:          is_held = 1'b0;
    endcase
  endfunction

  function automatic logic [FLIT_W-1:0] mk_hdr(
    input msg_type_t           m,
    input logic [ADDR_W-1:0]   a,
    input logic                we,
    input logic                excl
  );
    mk_hdr = '0;
    mk_hdr[HDR_DEST_HI:HDR_DEST_LO] = {{(8-TILE_ID_W){1'b0}}, a[HOME_HI:HOME_LO]};
    mk_hdr[HDR_SRC_HI:HDR_SRC_LO]   = {{(8-TILE_ID_W){1'b0}}, tile_id};
    mk_hdr[HDR_MSG_HI:HDR_MSG_LO]   = m;
    mk_hdr[HDR_VC_HI:HDR_VC_LO]     = msg_to_vc(m);
    mk_hdr[HDR_HEAD]                = 1'b1;
    mk_hdr[HDR_TAIL]                = (msg_to_len(m) == 6'd1);
    mk_hdr[HDR_WE]                  = we;
    mk_hdr[HDR_EXCL]                = excl;
    mk_hdr[HDR_LEN_HI:HDR_LEN_LO]   = msg_to_len(m);
    mk_hdr[HDR_ADDR_HI:HDR_ADDR_LO] = a;
  endfunction

  task automatic send(
    input msg_type_t             m,
    input logic [ADDR_W-1:0]     a,
    input logic [LINE_BITS-1:0]  d,
    input logic                  we,
    input logic                  excl
  );
    if (iss_n == 2'd0) begin
      iss0_msg = m; iss0_addr = a; iss0_data = d; iss0_we = we; iss0_excl = excl;
      iss_n = 2'd1;
    end else begin
      iss1_msg = m; iss1_addr = a; iss1_we = we; iss1_excl = excl;
      iss_n = 2'd2;
    end
  endtask

  function automatic logic [PLRU_BITS-1:0] plru_mru(
    input logic [PLRU_BITS-1:0] cur,
    input logic [WAY_W-1:0]     way
  );
    plru_mru = cur;
    case (way)
      WAY_W'(0): begin
        plru_mru[PLRU_BITS-1] = 1'b1;
        plru_mru[1]           = 1'b1;
      end
      WAY_W'(1): begin
        plru_mru[PLRU_BITS-1] = 1'b1;
        plru_mru[1]           = 1'b0;
      end
      WAY_W'(2): begin
        plru_mru[PLRU_BITS-1] = 1'b0;
        plru_mru[0]           = 1'b1;
      end
      default: begin
        plru_mru[PLRU_BITS-1] = 1'b0;
        plru_mru[0]           = 1'b0;
      end
    endcase
  endfunction

  // Array lookups
  logic [L1_SET_W-1:0] ca_set;
  logic [L1_TAG_W-1:0] ca_tag;
  assign ca_set = core_req_addr[L1_SET_HI:L1_SET_LO];
  assign ca_tag = core_req_addr[ADDR_W-1:L1_SET_HI+1];

  logic               ca_hit;
  logic [WAY_W-1:0]   ca_way;
  l1_state_t          ca_st;
  logic               ca_dirty;

  always_comb begin
    ca_hit   = 1'b0;
    ca_way   = '0;
    ca_st    = L1_I;
    ca_dirty = 1'b0;
    for (int w = 0; w < L1_WAYS; w++) begin
      if (!ca_hit && way_valid[ca_set][w] && way_tag[ca_set][w] == ca_tag) begin
        ca_hit   = 1'b1;
        ca_way   = WAY_W'(w);
        ca_st    = way_state[ca_set][w];
        ca_dirty = way_dirty[ca_set][w];
      end
    end
  end

  logic [L1_SET_W-1:0] rx_set;
  logic [L1_TAG_W-1:0] rx_tag;
  assign rx_set = rx_addr[L1_SET_HI:L1_SET_LO];
  assign rx_tag = rx_addr[ADDR_W-1:L1_SET_HI+1];

  logic               rx_hit;
  logic [WAY_W-1:0]   rx_way;
  l1_state_t          rx_st;
  logic               rx_dirty;
  logic               rx_other;

  always_comb begin
    rx_hit   = 1'b0;
    rx_way   = '0;
    rx_st    = L1_I;
    rx_dirty = 1'b0;
    for (int w = 0; w < L1_WAYS; w++) begin
      if (!rx_hit && way_valid[rx_set][w] && way_tag[rx_set][w] == rx_tag) begin
        rx_hit   = 1'b1;
        rx_way   = WAY_W'(w);
        rx_st    = way_state[rx_set][w];
        rx_dirty = way_dirty[rx_set][w];
      end
    end
    rx_other = rx_hit && !((rx_set == cur_set) && (rx_way == cur_way));
  end

  // Miss allocation
  logic                 miss_free;
  logic [WAY_W-1:0]     miss_way;
  l1_state_t            vic_st;
  logic [ADDR_W-1:0]    vic_ad;
  logic [LINE_BITS-1:0] vic_dat;
  logic                 vic_defer;

  // 2-read-port LUTRAM access: cur_way_data + 1 time-shared alt_way_data (halves LUTRAM replication)
  logic [L1_SET_W+WAY_W-1:0] rd_slot_b;
  wire  [LINE_BITS-1:0]      cur_way_data = way_data_ram[{cur_set, cur_way}];
  wire  [LINE_BITS-1:0]      alt_way_data = way_data_ram[rd_slot_b];
  wire  [LINE_BITS-1:0]      ca_way_data  = alt_way_data;
  wire  [LINE_BITS-1:0]      rx_way_data  = alt_way_data;
  wire  [LINE_BITS-1:0]      vic_way_data = alt_way_data;

  always_comb begin
    miss_free = 1'b0;
    miss_way  = '0;
    for (int w = 0; w < L1_WAYS; w++) begin
      if (!miss_free && !way_valid[ca_set][w]) begin
        miss_free = 1'b1;
        miss_way  = WAY_W'(w);
      end
    end
    if (!miss_free) begin
      if (plru[ca_set][PLRU_BITS-1]) miss_way = plru[ca_set][0] ? WAY_W'(3) : WAY_W'(2);
      else                            miss_way = plru[ca_set][1] ? WAY_W'(1) : WAY_W'(0);
    end
  end

  assign rd_slot_b = rx_pending ? {rx_set, rx_way} : {ca_set, (ca_hit ? ca_way : miss_way)};

  always_comb begin
    if (miss_way == cur_way && ca_set == cur_set) begin
      vic_st  = state;
      vic_dat = data_q;
    end else begin
      vic_st  = way_state[ca_set][miss_way];
      vic_dat = vic_way_data;
    end
    vic_ad    = {way_tag[ca_set][miss_way], ca_set, {OFFSET_W{1'b0}}};
    vic_defer = !miss_free && ((vic_st == L1_E) || (vic_st == L1_M));
  end

  // TX capacity (ready-gated)
  logic [2:0] tx_free;
  logic       tx_push_ok;
  logic       tx_pop;
  logic       tx_advance;

  assign tx_advance     = tx_busy && noc_req_ready;
  assign tx_pop         = tx_advance && ({2'b00, tx_flt} == (tx_len - 6'd1));
  assign tx_free        = 3'(TX_DEPTH) - tx_cnt + (tx_pop ? 3'd1 : 3'd0);
  assign tx_push_ok     = (iss_n != 2'd0) && ({1'b0, iss_n} <= tx_free);
  assign noc_rsp_ready  = rx_active || !rx_pending;
  assign core_req_ready = is_stable(state) && !vic_valid && !core_evict_valid && !rx_pending && (tx_free >= 3'd2);

  wire eff_is_write  = core_req_is_write || (core_req_type == CORE_STORE);
  wire core_hs       = core_req_valid && core_req_ready;
  wire core_flush_hs = core_hs && (core_req_type == CORE_FLUSH);
  wire core_mem_hs   = core_hs && (core_req_type != CORE_FLUSH);
  wire rx_beat_accept = noc_rsp_valid && noc_rsp_ready;

  // Combinational decision tree
  logic                 want_flush;
  logic                 want_evict;
  logic                 want_dispatch;
  logic                 want_core;
  logic                 want_data_install;
  logic                 flush_accept;
  logic                 evict_accept;
  logic                 dispatch;
  logic                 core_accept;
  logic                 data_install;
  logic [ADDR_W-1:0]    ca;
  logic                 flush_is_cur;
  logic [LINE_BITS-1:0] flush_dat;

  always_comb begin
    ca                = line_of(core_req_addr);
    flush_is_cur      = (ca_set == cur_set) && (ca_way == cur_way);
    flush_dat         = flush_is_cur ? data_q : ca_way_data;
    iss0_msg          = MSG_RSVD0;
    iss0_addr         = '0;
    iss0_data         = '0;
    iss0_we           = 1'b0;
    iss0_excl         = 1'b0;
    iss1_msg          = MSG_RSVD0;
    iss1_addr         = '0;
    iss1_we           = 1'b0;
    iss1_excl         = 1'b0;
    iss_n             = 2'd0;
    want_flush        = 1'b0;
    want_evict        = 1'b0;
    want_dispatch     = 1'b0;
    want_core         = 1'b0;
    want_data_install = 1'b0;

    if (rx_pending) begin
      want_dispatch = 1'b1;
      case (rx_msg)
        MSG_DATA: begin
          if (is_miss(state) && rx_addr == addr_q) begin
            want_data_install = 1'b1;
            send(MSG_UNBLOCK, addr_q, '0, 1'b0, 1'b0);
          end
        end
        MSG_FWD_GETS: begin
          if ((state == L1_E || state == L1_EI_A) && rx_addr == addr_q)
            send(MSG_DATAFWD, addr_q, data_q, 1'b0, 1'b0);
          else if ((state == L1_M || state == L1_MI_A) && rx_addr == addr_q)
            send(MSG_DATAFWD, addr_q, data_q, 1'b1, 1'b0);
          else if (state == L1_S && rx_addr == addr_q)
            send(MSG_DATAFWD, addr_q, data_q, 1'b0, 1'b0);
          else if (rx_other && (rx_st == L1_E || rx_st == L1_M || rx_st == L1_S))
            send(MSG_DATAFWD, rx_addr, rx_way_data, rx_st == L1_M, 1'b0);
          else if (evict_pend && rx_addr == vic_addr && vic_state == L1_M)
            send(MSG_DATAFWD, vic_addr, data_q, 1'b1, 1'b0);
          else
            send(MSG_INVACK, rx_addr, '0, 1'b0, 1'b0);
        end
        MSG_FWD_GETM: begin
          if ((state == L1_E || state == L1_EI_A) && rx_addr == addr_q)
            send(MSG_DATAFWD, addr_q, data_q, 1'b0, 1'b0);
          else if ((state == L1_M || state == L1_MI_A) && rx_addr == addr_q)
            send(MSG_DATAFWD, addr_q, data_q, 1'b1, 1'b0);
          else if (state == L1_S && rx_addr == addr_q)
            send(MSG_DATAFWD, addr_q, data_q, 1'b0, 1'b0);
          else if (rx_other && (rx_st == L1_E || rx_st == L1_M || rx_st == L1_S))
            send(MSG_DATAFWD, rx_addr, rx_way_data, rx_st == L1_M, 1'b0);
          else if (evict_pend && rx_addr == vic_addr && vic_state == L1_M)
            send(MSG_DATAFWD, vic_addr, data_q, 1'b1, 1'b0);
          else
            send(MSG_INVACK, rx_addr, '0, 1'b0, 1'b0);
        end
        MSG_INV: begin
          if (state == L1_M && rx_addr == addr_q)
            send(MSG_PUTM, addr_q, data_q, 1'b1, 1'b0);
          else if (rx_other && rx_st == L1_M)
            send(MSG_PUTM, rx_addr, rx_way_data, 1'b1, 1'b0);
          send(MSG_INVACK, rx_addr, '0, 1'b0, 1'b0);
          // The INV also retires a deferred conflict victim: the release has
          // already been sent, so re-issue the miss instead of waiting forever.
          if (evict_pend && rx_addr == vic_addr) begin
            if (state == L1_IM_D) send(MSG_GETM, addr_q, '0, 1'b0, 1'b0);
            else                  send(MSG_GETS, addr_q, '0, 1'b0, 1'b0);
          end
        end
        MSG_PUTACK: begin
          if (evict_pend && rx_addr == vic_addr &&
              (state == L1_IS_D || state == L1_IM_D)) begin
            if (state == L1_IM_D) send(MSG_GETM, addr_q, '0, 1'b0, 1'b0);
            else                  send(MSG_GETS, addr_q, '0, 1'b0, 1'b0);
          end
        end
        default: ;
      endcase
    end else if (core_flush_hs && is_stable(state) && !vic_valid) begin
      want_flush = 1'b1;
      if (ca_hit) begin
        case (ca_st)
          L1_M:       send(MSG_PUTM, ca, flush_dat, 1'b1, 1'b0);
          L1_E, L1_S: send(MSG_PUTS, ca, '0,        1'b0, 1'b0);
          default:    ;
        endcase
      end
    end else if (core_evict_valid && is_stable(state) && !vic_valid) begin
      want_evict = 1'b1;
      case (state)
        L1_M:       send(MSG_PUTM, addr_q, data_q, 1'b1, 1'b0);
        L1_E, L1_S: send(MSG_PUTS, addr_q, '0,     1'b0, 1'b0);
        default: ;
      endcase
    end else if (core_mem_hs) begin
      want_core = 1'b1;
      if (ca_hit) begin
        if ((ca_set == cur_set) && (ca_way == cur_way)) begin
          if (eff_is_write && state == L1_S)
            send(MSG_GETM, addr_q, '0, 1'b0, 1'b0);
        end else begin
          if (eff_is_write && ca_st == L1_S)
            send(MSG_GETM, ca, '0, 1'b0, 1'b0);
        end
      end else begin
        if (!miss_free) begin
          case (vic_st)
            L1_M:    send(MSG_PUTM, vic_ad, vic_dat, 1'b1, 1'b0);
            default: send(MSG_PUTS, vic_ad, '0, 1'b0, 1'b0);
          endcase
        end
        if (!vic_defer) begin
          if (eff_is_write) send(MSG_GETM, ca, '0, 1'b0, 1'b0);
          else              send(MSG_GETS, ca, '0, 1'b0, 1'b0);
        end
      end
    end

    // Commit only if any emitted messages fit in TX queue (inline check avoids UNOPTFLAT loop through tx_push_ok)
    flush_accept = want_flush    && ({1'b0, iss_n} <= tx_free);
    evict_accept = want_evict    && ({1'b0, iss_n} <= tx_free);
    dispatch     = want_dispatch && ({1'b0, iss_n} <= tx_free);
    core_accept  = want_core     && ({1'b0, iss_n} <= tx_free);
    data_install = want_data_install && dispatch;
  end

  // Single-write LUTRAM control signals for way_data_ram
  (* max_fanout = 64 *) logic                       ram_we;
  (* max_fanout = 64 *) logic [L1_SET_W+WAY_W-1:0]  ram_waddr;
  logic [LINE_BITS-1:0] ram_wdata;

  always_comb begin
    ram_we    = 1'b0;
    ram_waddr = {cur_set, cur_way};
    ram_wdata = '0;
    if (dispatch && rx_msg == MSG_DATA && data_install) begin
      ram_we    = 1'b1;
      ram_waddr = {cur_set, cur_way};
      if (state == L1_IS_D)      ram_wdata = rx_line;
      else if (state == L1_IM_D) ram_wdata = rx_excl ? wdata_q : rx_line;
      else                       ram_wdata = rx_excl ? wdata_q : rx_line;
    end else if (dispatch && rx_msg == MSG_INV && rx_addr == addr_q && is_miss(state)) begin
      ram_we    = 1'b1;
      ram_waddr = {cur_set, cur_way};
      ram_wdata = '0;
    end else if (core_accept && ca_hit && eff_is_write) begin
      if ((ca_set == cur_set) && (ca_way == cur_way) && (state != L1_S)) begin
        ram_we    = 1'b1;
        ram_waddr = {cur_set, cur_way};
        ram_wdata = core_req_wdata;
      end else if (!((ca_set == cur_set) && (ca_way == cur_way)) && (ca_st != L1_S)) begin
        ram_we    = 1'b1;
        ram_waddr = {ca_set, ca_way};
        ram_wdata = core_req_wdata;
      end
    end
  end

  // Single-write-port control for txq_data (only iss0 ever carries 512b line payload; iss1 is always 1-flit ctrl)
  wire tx_data_we = tx_push_ok && (msg_to_len(iss0_msg) > 6'd1);

  // Unreset LUTRAM writes & 512-bit datapath registers (eliminates async reset muxes on 1,984 data FFs)
  always_ff @(posedge clk) begin
    if (ram_we)     way_data_ram[ram_waddr] <= ram_wdata;
    if (tx_data_we) txq_data[tx_wr]         <= iss0_data;

    if (rx_beat_accept) begin
      if (!rx_active) begin
        if (noc_rsp_flit[HDR_HEAD] && (noc_rsp_flit[HDR_LEN_HI:HDR_LEN_LO] == 6'd1))
          rx_line <= '0;
      end else begin
        if (rx_flt == 4'd8) begin
          rx_line <= {noc_rsp_flit[63:0], rx_data[447:0]};
        end else begin
          case (rx_flt)
            4'd1: rx_data[ 63:  0] <= noc_rsp_flit[63:0];
            4'd2: rx_data[127: 64] <= noc_rsp_flit[63:0];
            4'd3: rx_data[191:128] <= noc_rsp_flit[63:0];
            4'd4: rx_data[255:192] <= noc_rsp_flit[63:0];
            4'd5: rx_data[319:256] <= noc_rsp_flit[63:0];
            4'd6: rx_data[383:320] <= noc_rsp_flit[63:0];
            4'd7: rx_data[447:384] <= noc_rsp_flit[63:0];
            default: ;
          endcase
        end
      end
    end

    if (dispatch && (rx_msg == MSG_DATA) && data_install) begin
      if (state == L1_IS_D)      core_rsp_rdata <= rx_line;
      else if (state == L1_IM_D) core_rsp_rdata <= rx_excl ? wdata_q : rx_line;
      else                       core_rsp_rdata <= rx_excl ? wdata_q : rx_line;
    end else if (dispatch && (rx_msg == MSG_PUTACK) &&
                 ((state == L1_EI_A || state == L1_MI_A) && rx_addr == addr_q) && flush_pend) begin
      core_rsp_rdata <= '0;
    end else if (core_accept) begin
      if (ca_hit) begin
        if ((ca_set == cur_set) && (ca_way == cur_way)) begin
          if (eff_is_write && state != L1_S) core_rsp_rdata <= core_req_wdata;
          else if (!eff_is_write)            core_rsp_rdata <= data_q;
        end else begin
          if (eff_is_write && ca_st != L1_S) core_rsp_rdata <= core_req_wdata;
          else if (!eff_is_write)            core_rsp_rdata <= ca_way_data;
        end
      end
      if (!ca_hit || eff_is_write)
        wdata_q <= core_req_wdata;
    end else if (flush_accept && (!ca_hit || (ca_st == L1_I) || (ca_st == L1_S))) begin
      core_rsp_rdata <= '0;
    end
  end

  // Sequential control/metadata update
  integer rs, rw;
  always_ff @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      addr_q         <= '0;
      vic_valid      <= 1'b0;
      vic_state      <= L1_I;
      vic_addr       <= '0;
      evict_pend     <= 1'b0;
      flush_pend     <= 1'b0;
      cur_set        <= '0;
      cur_way        <= '0;
      core_rsp_valid <= 1'b0;
      core_rsp_hit   <= 1'b0;
      core_rsp_ack   <= 1'b0;
      abort_o        <= 1'b0;
      tx_wr <= '0; tx_rd <= '0; tx_cnt <= '0;
      tx_busy <= 1'b0; tx_flt <= '0; tx_len <= '0;
      tx_cur_msg <= MSG_RSVD0;
      tx_cur_addr <= '0;
      tx_cur_we <= 1'b0;
      tx_cur_excl <= 1'b0;
      rx_active <= 1'b0; rx_flt <= '0;
      rx_pending <= 1'b0;
      rx_hdr_msg <= MSG_RSVD0; rx_hdr_addr <= '0;
      rx_hdr_excl <= 1'b0;
      rx_msg <= MSG_RSVD0; rx_addr <= '0;
      rx_excl <= 1'b0;
      rx_oflow_o <= 1'b0;
      tx_oflow_o <= 1'b0;
      for (int i = 0; i < TX_DEPTH; i++) begin
        txq_msg[i]  <= MSG_RSVD0;
        txq_addr[i] <= '0;
        txq_we[i]   <= 1'b0;
        txq_excl[i] <= 1'b0;
      end
      for (rs = 0; rs < L1_SETS; rs = rs + 1) begin
        plru[rs] <= '0;
        for (rw = 0; rw < L1_WAYS; rw = rw + 1) begin
          way_valid[rs][rw] <= 1'b0;
          way_tag[rs][rw]   <= '0;
          way_dirty[rs][rw] <= 1'b0;
          way_state[rs][rw] <= L1_I;
        end
      end
    end else begin
      core_rsp_valid <= 1'b0;
      core_rsp_hit   <= 1'b0;
      core_rsp_ack   <= 1'b0;
      abort_o        <= 1'b0;

      // TX queue write + retire
      if (tx_push_ok) begin
        txq_msg[tx_wr]  <= iss0_msg;   txq_addr[tx_wr] <= iss0_addr;
        txq_we[tx_wr]   <= iss0_we;    txq_excl[tx_wr] <= iss0_excl;
        if (iss_n == 2'd2) begin
          txq_msg[tx_wr + 2'd1]  <= iss1_msg;  txq_addr[tx_wr + 2'd1] <= iss1_addr;
          txq_we[tx_wr + 2'd1]   <= iss1_we;   txq_excl[tx_wr + 2'd1] <= iss1_excl;
        end
        tx_wr <= tx_wr + iss_n;
      end
      if (tx_pop) tx_rd <= tx_rd + 2'd1;
      tx_cnt <= tx_cnt + (tx_push_ok ? {1'b0, iss_n} : 3'd0) - (tx_pop ? 3'd1 : 3'd0);

      // TX serializer (honors noc_req_ready)
      if (!tx_busy) begin
        if (tx_cnt > 3'd0) begin
          tx_busy     <= 1'b1;
          tx_flt      <= 4'd0;
          tx_cur_msg  <= txq_msg[tx_rd];
          tx_cur_addr <= txq_addr[tx_rd];
          tx_cur_we   <= txq_we[tx_rd];
          tx_cur_excl <= txq_excl[tx_rd];
          tx_len      <= msg_to_len(txq_msg[tx_rd]);
        end
      end else if (tx_pop) begin
        tx_busy <= 1'b0;
        tx_flt  <= 4'd0;
      end else if (tx_advance) begin
        tx_flt <= tx_flt + 4'd1;
      end

      // RX reassembly
      if (rx_beat_accept) begin
        if (!rx_active) begin
          if (noc_rsp_flit[HDR_HEAD]) begin
            rx_hdr_msg  <= decode_msg(noc_rsp_flit[HDR_MSG_HI:HDR_MSG_LO]);
            rx_hdr_addr <= noc_rsp_flit[HDR_ADDR_HI:HDR_ADDR_LO];
            rx_hdr_excl <= noc_rsp_flit[HDR_EXCL];
            if (noc_rsp_flit[HDR_LEN_HI:HDR_LEN_LO] == 6'd1) begin
              rx_msg  <= decode_msg(noc_rsp_flit[HDR_MSG_HI:HDR_MSG_LO]);
              rx_addr <= noc_rsp_flit[HDR_ADDR_HI:HDR_ADDR_LO];
              rx_excl <= noc_rsp_flit[HDR_EXCL];
            end else begin
              rx_active <= 1'b1;
              rx_flt    <= 4'd1;
            end
          end
        end else begin
          if (rx_flt == 4'd8) begin
            rx_active <= 1'b0;
            rx_msg    <= rx_hdr_msg;
            rx_addr   <= rx_hdr_addr;
            rx_excl   <= rx_hdr_excl;
          end else begin
            rx_flt <= rx_flt + 4'd1;
          end
        end
      end

      if (rx_publish) begin
        rx_pending <= 1'b1;
        if (rx_pending && !dispatch) rx_oflow_o <= 1'b1;
      end else if (dispatch) begin
        rx_pending <= 1'b0;
      end

      // Dispatch side effects
      if (dispatch) begin
        case (rx_msg)
          MSG_DATA: begin
            if (data_install) begin
              way_valid[cur_set][cur_way] <= 1'b1;
              way_tag[cur_set][cur_way]   <= addr_q[ADDR_W-1:L1_SET_HI+1];
              plru[cur_set] <= plru_mru(plru[cur_set], cur_way);
              if (state == L1_IS_D) begin
                way_state[cur_set][cur_way] <= l1_state_t'(rx_excl ? L1_E : L1_S);
                way_dirty[cur_set][cur_way] <= 1'b0;
                core_rsp_valid <= 1'b1;
                core_rsp_hit   <= 1'b0;
                core_rsp_ack   <= 1'b1;
              end else if (state == L1_IM_D) begin
                way_state[cur_set][cur_way] <= l1_state_t'(rx_excl ? L1_M : L1_S);
                way_dirty[cur_set][cur_way] <= rx_excl;
                if (!rx_excl) begin
                  abort_o <= 1'b1;
`ifndef SYNTHESIS
                  $error("[L1_DATA_NO_EXCL] tile %0d addr 0x%0h L1_IM_D received DATA without excl", tile_id, rx_addr);
`endif
                end
                core_rsp_valid <= 1'b1;
                core_rsp_hit   <= 1'b0;
                core_rsp_ack   <= 1'b1;
              end else begin
                if (rx_excl) begin
                  way_state[cur_set][cur_way] <= L1_M;
                  way_dirty[cur_set][cur_way] <= 1'b1;
                end else begin
                  way_state[cur_set][cur_way] <= L1_S;
                  way_dirty[cur_set][cur_way] <= 1'b0;
                  abort_o <= 1'b1;
`ifndef SYNTHESIS
                  $error("[L1_DATA_NO_EXCL] tile %0d addr 0x%0h L1_SM_D received DATA without excl", tile_id, rx_addr);
`endif
                end
                core_rsp_valid <= 1'b1;
                core_rsp_hit   <= 1'b0;
                core_rsp_ack   <= 1'b1;
              end
              vic_valid  <= 1'b0;
              evict_pend <= 1'b0;
            end
          end

          MSG_FWD_GETS: begin
            if ((state == L1_E || state == L1_M) && rx_addr == addr_q)
              way_state[cur_set][cur_way] <= L1_S;
            else if (rx_other && (rx_st == L1_E || rx_st == L1_M))
              way_state[rx_set][rx_way] <= L1_S;
          end

          MSG_FWD_GETM: begin
            if ((state == L1_E || state == L1_M) && rx_addr == addr_q) begin
              way_state[cur_set][cur_way] <= L1_I;
              way_valid[cur_set][cur_way] <= 1'b0;
              way_dirty[cur_set][cur_way] <= 1'b0;
              vic_valid <= 1'b0;
            end else if (rx_other) begin
              way_state[rx_set][rx_way] <= L1_I;
              way_valid[rx_set][rx_way] <= 1'b0;
              way_dirty[rx_set][rx_way] <= 1'b0;
            end
          end

          MSG_INV: begin
            if (rx_addr == addr_q && is_held(state)) begin
              way_state[cur_set][cur_way] <= L1_I;
              way_valid[cur_set][cur_way] <= 1'b0;
              way_dirty[cur_set][cur_way] <= 1'b0;
            end else if (rx_addr == addr_q && state == L1_SM_D) begin
              way_valid[cur_set][cur_way] <= 1'b0;
              way_dirty[cur_set][cur_way] <= 1'b0;
            end else if (rx_other) begin
              way_state[rx_set][rx_way] <= L1_I;
              way_valid[rx_set][rx_way] <= 1'b0;
              way_dirty[rx_set][rx_way] <= 1'b0;
            end
            if (evict_pend && rx_addr == vic_addr) evict_pend <= 1'b0;
          end

          MSG_PUTACK: begin
            if ((state == L1_EI_A || state == L1_MI_A) && rx_addr == addr_q) begin
              way_state[cur_set][cur_way] <= L1_I;
              way_valid[cur_set][cur_way] <= 1'b0;
              way_dirty[cur_set][cur_way] <= 1'b0;
              vic_valid <= 1'b0;
              if (flush_pend) begin
                flush_pend     <= 1'b0;
                core_rsp_valid <= 1'b1;
                core_rsp_hit   <= 1'b0;
                core_rsp_ack   <= 1'b1;
              end
            end else if (evict_pend && rx_addr == vic_addr) begin
              evict_pend <= 1'b0;
              way_dirty[cur_set][cur_way] <= 1'b0;
            end
          end
          default: ;
        endcase
      end

      // Core request side effects
      if (core_accept) begin
        if (ca_hit) begin
          if ((ca_set == cur_set) && (ca_way == cur_way)) begin
            if (eff_is_write) begin
              if (state == L1_S) begin
                way_state[cur_set][cur_way] <= L1_SM_D;
              end else begin
                way_state[cur_set][cur_way] <= L1_M;
                way_dirty[cur_set][cur_way] <= 1'b1;
                core_rsp_valid <= 1'b1;
                core_rsp_hit   <= 1'b1;
                core_rsp_ack   <= 1'b1;
              end
            end else begin
              core_rsp_valid <= 1'b1;
              core_rsp_hit   <= 1'b1;
              core_rsp_ack   <= 1'b1;
            end
          end else begin
            cur_set <= ca_set;
            cur_way <= ca_way;
            addr_q  <= ca;
            if (eff_is_write) begin
              if (ca_st == L1_S) begin
                way_state[ca_set][ca_way] <= L1_SM_D;
              end else begin
                way_state[ca_set][ca_way] <= L1_M;
                way_dirty[ca_set][ca_way] <= 1'b1;
                core_rsp_valid <= 1'b1;
                core_rsp_hit   <= 1'b1;
                core_rsp_ack   <= 1'b1;
              end
            end else begin
              core_rsp_valid <= 1'b1;
              core_rsp_hit   <= 1'b1;
              core_rsp_ack   <= 1'b1;
            end
            plru[ca_set] <= plru_mru(plru[ca_set], ca_way);
          end
        end else begin
          addr_q  <= ca;
          cur_set <= ca_set;
          cur_way <= miss_way;
          if (eff_is_write) way_state[ca_set][miss_way] <= L1_IM_D;
          else              way_state[ca_set][miss_way] <= L1_IS_D;
          if (!miss_free) begin
            vic_valid  <= 1'b1;
            vic_state  <= vic_st;
            vic_addr   <= vic_ad;
            evict_pend <= vic_defer;
            // Clear way_valid & way_dirty immediately so rx_other never matches vic_addr
            way_valid[ca_set][miss_way] <= 1'b0;
            way_dirty[ca_set][miss_way] <= 1'b0;
          end
        end
      end

      // CORE_FLUSH (resolved by core_req_addr via ca_set/ca_way)
      if (flush_accept) begin
        if (!ca_hit || (ca_st == L1_I)) begin
          core_rsp_valid <= 1'b1;
          core_rsp_hit   <= 1'b0;
          core_rsp_ack   <= 1'b1;
        end else if (ca_st == L1_S) begin
          way_state[ca_set][ca_way] <= L1_I;
          way_valid[ca_set][ca_way] <= 1'b0;
          way_dirty[ca_set][ca_way] <= 1'b0;
          core_rsp_valid <= 1'b1;
          core_rsp_hit   <= 1'b0;
          core_rsp_ack   <= 1'b1;
        end else begin
          cur_set <= ca_set;
          cur_way <= ca_way;
          addr_q  <= ca;
          way_state[ca_set][ca_way] <= (ca_st == L1_E) ? L1_EI_A : L1_MI_A;
          flush_pend <= 1'b1;
        end
      end

      // Proactive eviction via core_evict_valid
      if (evict_accept && is_stable(state) && !vic_valid) begin
        if (state == L1_S) begin
          way_state[cur_set][cur_way] <= L1_I;
          way_valid[cur_set][cur_way] <= 1'b0;
          way_dirty[cur_set][cur_way] <= 1'b0;
        end else if (state == L1_E) begin
          way_state[cur_set][cur_way] <= L1_EI_A;
        end else if (state == L1_M) begin
          way_state[cur_set][cur_way] <= L1_MI_A;
        end
      end
    end
  end

  always_comb begin
    state       = way_state[cur_set][cur_way];
    data_q      = cur_way_data;
    tx_cur_data = txq_data[tx_rd];
  end

  always_comb begin
    rx_publish = 1'b0;
    if (rx_beat_accept) begin
      if (!rx_active)
        rx_publish = noc_rsp_flit[HDR_HEAD] &&
                     (noc_rsp_flit[HDR_LEN_HI:HDR_LEN_LO] == 6'd1);
      else
        rx_publish = (rx_flt == 4'd8);
    end
  end

  assign dispatch_o = dispatch;
  assign rx_msg_o   = rx_msg;

  always_comb begin
    noc_req_valid = tx_busy;
    noc_req_flit  = '0;
    if (tx_busy) begin
      if (tx_flt == 4'd0) begin
        noc_req_flit = mk_hdr(tx_cur_msg, tx_cur_addr, tx_cur_we, tx_cur_excl);
      end else begin
        case (tx_flt)
          4'd1: noc_req_flit = tx_cur_data[ 63:  0];
          4'd2: noc_req_flit = tx_cur_data[127: 64];
          4'd3: noc_req_flit = tx_cur_data[191:128];
          4'd4: noc_req_flit = tx_cur_data[255:192];
          4'd5: noc_req_flit = tx_cur_data[319:256];
          4'd6: noc_req_flit = tx_cur_data[383:320];
          4'd7: noc_req_flit = tx_cur_data[447:384];
          4'd8: noc_req_flit = tx_cur_data[511:448];
          default: ;
        endcase
      end
    end
  end

  // Unused R3 bank port tie-off
  assign bank_req_valid    = 1'b0;
  assign bank_req_is_write = 1'b0;
  assign bank_req_addr     = '0;
  assign bank_req_wdata    = '0;
  assign bank_req_wstrb    = '0;
  assign bank_req_source   = SRC_L1;

  wire _unused_ok = &{1'b0, bank_rsp_valid, bank_rsp_rdata, bank_rsp_rstrb,
                      bank_rsp_rlast, ca_dirty, rx_dirty, 1'b0};

  assign mesi_state  = state;
  assign line_addr   = addr_q;
  assign line_data   = data_q;
  assign vic_valid_o = vic_valid;
  assign vic_state_o = vic_state;
  assign vic_addr_o  = vic_addr;
endmodule

`endif
