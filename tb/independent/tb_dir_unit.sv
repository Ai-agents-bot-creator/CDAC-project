`timescale 1ns/1ps
// tb_dir_unit.sv - unit testbench for dir_ctrl only.
// Injects NoC messages directly and checks the internal FSM / bank behaviour.
// Tests:
//   T1  DIR_M + GETS from owner          (must forward to the owner, not serve stale bank)
//   T2  PUTM in DIR_INV_WAIT             (dirty data must be written into the bank)
//   T3  TX queue full + bank response    (the response must be held, nothing lost)
//   T4  duplicate INVACK after PUTS      (must not count for a later INV transaction)
//   T5  EVICT_INV_SHARERS + PUTM         (writes dirty bank + v_dirty=1 + PUTACK)
//   T6  PUTM in DIR_INV_WAIT sends PUTACK
//   T7  stale INVACK ahead of UNBLOCK in DIR_MEM_WAIT drains cleanly
//   T8  late PUTM in DIR_S writes bank + PUTACK; non-owner late PUTM in DIR_M sends PUTACK
//   T9  DIR_INV_WAIT simultaneous INV send (inv_mask) + PUTS preserves new inv_sent_mask bit
//   T10 DIR_MEM_WAIT drains stale DATAFWD ahead of UNBLOCK on VC_RESP
//   T11 DIR_FWD_WAIT defers PUTACK on PUTM while fwd_pend_cnt!=0 and emits it after DATAFWD
module tb_dir_unit;
  import tile_pkg::*;

  logic clk = 0;
  always #5 clk = ~clk;
  logic rst_n = 0;

  logic                        bank_req_valid, bank_req_is_write, bank_req_dirty;
  logic [ADDR_W-1:0]           bank_req_addr;
  logic [LINE_BITS-1:0]        bank_req_wdata;
  logic [LINE_BITS/8-1:0]      bank_req_wstrb;
  bank_src_e                   bank_req_source;
  logic                        bank_rsp_valid, bank_rsp_is_write, bank_rsp_ready;
  logic [LINE_BITS-1:0]        bank_rsp_rdata;
  logic [LINE_BITS/8-1:0]      bank_rsp_rstrb;
  logic                        bank_rsp_rlast;

  logic                        noc_req_valid;
  logic [FLIT_W-1:0]           noc_req_flit;
  logic                        noc_rsp_valid;
  logic [FLIT_W-1:0]           noc_rsp_flit;

  dir_state_t                  dir_state_o;
  logic [TILE_ID_W-1:0]        owner_o;
  logic [TILE_COUNT-1:0]       sharers_o;
  logic [ADDR_W-1:0]           dline_o;
  pending_op_t                 pending_op_o;
  logic [TILE_ID_W-1:0]        req_tile_o;
  logic                        rxq_empty_o;
  logic [NUM_VCS-1:0][7:0]     rx_vc_occ_o;
  msg_type_t                   rx_msg_o;
  logic [TILE_ID_W-1:0]        rx_src_o;
  logic                        rx_oflow_o, tx_oflow_o, dtr_busy, valid_o;

  dir_ctrl dut (
    .clk(clk), .rst_n(rst_n), .tile_id(2'd0),
    .bank_req_valid(bank_req_valid), .bank_req_is_write(bank_req_is_write),
    .bank_req_dirty(bank_req_dirty), .bank_req_addr(bank_req_addr),
    .bank_req_wdata(bank_req_wdata), .bank_req_wstrb(bank_req_wstrb),
    .bank_req_source(bank_req_source),
    .bank_rsp_valid(bank_rsp_valid), .bank_rsp_is_write(bank_rsp_is_write),
    .bank_rsp_ready(bank_rsp_ready), .bank_rsp_rdata(bank_rsp_rdata),
    .bank_rsp_rstrb(bank_rsp_rstrb), .bank_rsp_rlast(bank_rsp_rlast),
    .noc_req_valid(noc_req_valid), .noc_req_flit(noc_req_flit),
    .noc_rsp_valid(noc_rsp_valid), .noc_rsp_flit(noc_rsp_flit),
    .dir_state_o(dir_state_o), .owner_o(owner_o), .sharers_o(sharers_o),
    .dline_o(dline_o), .pending_op_o(pending_op_o), .req_tile_o(req_tile_o),
    .rxq_empty_o(rxq_empty_o), .rx_vc_occ_o(rx_vc_occ_o), .rx_msg_o(rx_msg_o),
    .rx_src_o(rx_src_o), .rx_oflow_o(rx_oflow_o), .tx_oflow_o(tx_oflow_o),
    .dtr_busy(dtr_busy), .valid_o(valid_o),
    .dir_probe_idx(5'd0), .dir_probe_word(), .dir_probe_tag()
  );

  // Module-scope observers avoid Verilator 5.006 initial-block __VforceRd stale read
  wire [TILE_COUNT-1:0] obs_inv_sent_mask = dut.inv_sent_mask;
  wire [TILE_COUNT-1:0] obs_dup_mask      = dut.dup_mask;

  // ---------------- fake bank: in-order responses, held until ready ----------------
  logic [LINE_BITS-1:0] bank [0:255];
  int                   bank_writes = 0;
  logic [LINE_BITS-1:0] last_write_data;
  logic [ADDR_W-1:0]    last_write_addr;
  logic                 rsp_pend;
  logic [LINE_BITS-1:0] rsp_data;
  logic                 rsp_is_wr;

  always_ff @(posedge clk) begin
    if (bank_req_valid && bank_req_is_write) begin
      bank[bank_req_addr[13:6]] <= bank_req_wdata;
      bank_writes <= bank_writes + 1;
      last_write_data <= bank_req_wdata;
      last_write_addr <= bank_req_addr;
    end
    if (bank_req_valid && !rsp_pend) begin
      rsp_pend  <= 1'b1;
      rsp_data  <= bank_req_is_write ? '0 : bank[bank_req_addr[13:6]];
      rsp_is_wr <= bank_req_is_write;
    end
    if (rsp_pend && bank_rsp_ready) rsp_pend <= 1'b0;
  end
  assign bank_rsp_valid   = rsp_pend;
  assign bank_rsp_is_write = rsp_is_wr;
  assign bank_rsp_rdata   = rsp_data;
  assign bank_rsp_rstrb   = '1;
  assign bank_rsp_rlast   = 1'b1;

  // ---------------- TX monitor ----------------
  typedef struct { msg_type_t m; logic [TILE_ID_W-1:0] dst; logic [ADDR_W-1:0] addr; logic we; logic excl; } tx_t;
  tx_t txq [$];
  always @(posedge clk) begin
    if (noc_rsp_valid) begin
      if (noc_rsp_flit[HDR_HEAD]) begin
        tx_t item;
        item.m    = decode_msg(noc_rsp_flit[HDR_MSG_HI:HDR_MSG_LO]);
        item.dst  = noc_rsp_flit[HDR_DEST_LO +: TILE_ID_W];
        item.addr = noc_rsp_flit[HDR_ADDR_HI:HDR_ADDR_LO];
        item.we   = noc_rsp_flit[HDR_WE];
        item.excl = noc_rsp_flit[HDR_EXCL];
        txq.push_back(item);
      end
    end
  end

  // ---------------- stimulus helpers ----------------
  function automatic logic [FLIT_W-1:0] hdr(input msg_type_t m, input logic [1:0] src,
                                           input logic [31:0] a, input logic we, input logic excl);
    hdr = '0;
    hdr[HDR_DEST_HI:HDR_DEST_LO] = {{(8-TILE_ID_W){1'b0}}, 2'd0};
    hdr[HDR_SRC_HI:HDR_SRC_LO]   = {{(8-TILE_ID_W){1'b0}}, src};
    hdr[HDR_MSG_HI:HDR_MSG_LO]   = m;
    hdr[HDR_VC_HI:HDR_VC_LO]     = msg_to_vc(m);
    hdr[HDR_HEAD]               = 1'b1;
    hdr[HDR_TAIL]               = (msg_to_len(m) == 6'd1);
    hdr[HDR_WE]                 = we;
    hdr[HDR_EXCL]               = excl;
    hdr[HDR_LEN_HI:HDR_LEN_LO]   = msg_to_len(m);
    hdr[HDR_ADDR_HI:HDR_ADDR_LO] = a;
  endfunction

  task automatic inject(input msg_type_t m, input logic [1:0] src, input logic [31:0] a,
                        input logic we, input logic excl, input logic [511:0] data);
    @(negedge clk);
    noc_req_valid = 1'b1;
    noc_req_flit  = hdr(m, src, a, we, excl);
    @(negedge clk);
    if (msg_to_len(m) > 6'd1) begin
      for (int i = 0; i < 8; i++) begin
        noc_req_flit = data[i*64 +: 64];
        @(negedge clk);
      end
    end
    noc_req_valid = 1'b0;
    noc_req_flit  = '0;
  endtask

  task automatic wait_idle();
    int g;
    g = 0;
    while ((dir_state_o != DIR_I || !rxq_empty_o) && g < 400) begin
      @(negedge clk); g++;
    end
  endtask

  logic [TILE_COUNT-1:0] last_invack_sharers_d;
  logic                  seen_invack_pop = 1'b0;
  logic                  seen_wb_rd_0200 = 1'b0;
  always @(posedge clk) begin
    if (dut.pop && dut.h_msg == MSG_INVACK) begin
      last_invack_sharers_d <= dut.sharers_d;
      seen_invack_pop       <= 1'b1;
    end
    if (bank_req_valid && !bank_req_is_write && bank_req_addr == 32'h0000_0200)
      seen_wb_rd_0200 <= 1'b1;
  end

  int fails = 0;
  task automatic check(input string name, input bit ok);
    if (!ok) begin fails++; $display("[FAIL] %s", name); end
    else $display("[PASS] %s", name);
  endtask

  initial begin
    noc_req_valid = 0; noc_req_flit = '0;
    for (int i = 0; i < 256; i++) bank[i] = '0;
    repeat (3) @(posedge clk);
    rst_n = 1;
    repeat (3) @(posedge clk);

    // ---------------------------------------------------------------
    // T1: DIR_M + GETS from owner -> FWD_GETS to owner
    // ---------------------------------------------------------------
    force dut.state     = DIR_M;
    force dut.dline     = 32'h0000_0040;
    force dut.owner     = 2'd3;
    force dut.sharers   = 4'b1000;
    force dut.valid     = 1'b1;
    force dut.pending_op= POP_NONE;
    force dut.req_tile  = 2'd0;
    force dut.phase     = 2'd0;
    force dut.data_sent = 1'b0;
    force dut.inv_mask  = '0;
    @(negedge clk);
    inject(MSG_GETS, 2'd3, 32'h0000_0040, 1'b0, 1'b0, '0);
    repeat (20) @(negedge clk);
    begin
      bit found;
      found = 0;
      foreach (txq[i]) if (txq[i].m == MSG_FWD_GETS && txq[i].dst == 2'd3) found = 1;
      check("T1 DIR_M + GETS(owner) forwards FWD_GETS to owner", found);
    end
    release dut.state; release dut.dline; release dut.owner; release dut.sharers;
    release dut.valid; release dut.pending_op; release dut.req_tile; release dut.phase;
    release dut.data_sent; release dut.inv_mask;
    // Complete T1 cleanly so fwd_pend_cnt[3] returns to 0
    inject(MSG_DATAFWD, 2'd3, 32'h0000_0040, 1'b1, 1'b0, 512'h0);
    repeat (6) @(negedge clk);
    inject(MSG_UNBLOCK, 2'd3, 32'h0000_0040, 1'b0, 1'b0, '0);
    repeat (6) @(negedge clk);
    // put the directory back to idle for the next test
    force dut.state = DIR_I; force dut.valid = 1'b0; force dut.sharers = '0; force dut.owner = '0;
    @(negedge clk);
    release dut.state; release dut.valid; release dut.sharers; release dut.owner;
    txq.delete();
    repeat (5) @(negedge clk);

    // ---------------------------------------------------------------
    // T2: PUTM in DIR_INV_WAIT -> dirty data written into the bank
    // ---------------------------------------------------------------
    bank_writes = 0;
    force dut.state      = DIR_INV_WAIT;
    force dut.dline      = 32'h0000_0080;
    force dut.req_tile   = 2'd1;
    force dut.pending_op = POP_GETM;
    force dut.sharers    = 4'b0100;
    force dut.inv_mask   = '0;
    force dut.inv_sent_mask = 4'b0100;
    force dut.data_sent  = 1'b0;
    force dut.phase      = 2'd0;
    @(negedge clk);
    inject(MSG_PUTM, 2'd2, 32'h0000_0080, 1'b1, 1'b0, 512'hA5A5_5A5A_0123_4567);
    repeat (30) @(negedge clk);
    check("T2 PUTM in INV_WAIT writes the dirty data into the bank",
          (bank_writes > 0) && (last_write_data == 512'hA5A5_5A5A_0123_4567) &&
          (last_write_addr == 32'h0000_0080));
    release dut.state; release dut.dline; release dut.req_tile; release dut.pending_op;
    release dut.sharers; release dut.inv_mask; release dut.inv_sent_mask;
    release dut.data_sent; release dut.phase;
    force dut.state = DIR_I; force dut.valid = 1'b0; force dut.sharers = '0; force dut.owner = '0;
    @(negedge clk);
    release dut.state; release dut.valid; release dut.sharers; release dut.owner;
    txq.delete();
    repeat (5) @(negedge clk);

    // ---------------------------------------------------------------
    // T3: TX queue full while a bank response must be sent
    // ---------------------------------------------------------------
    // A DIR_I read miss: MEM_WAIT reads the bank then sends DATA.  Hold the TX
    // queue full by forcing the internal counters, then release.
    force dut.tx_cnt  = 3'd4;
    force dut.tx_busy = 1'b0;
    @(negedge clk);
    inject(MSG_GETS, 2'd2, 32'h0000_00C0, 1'b0, 1'b0, '0);
    repeat (40) @(negedge clk);
    release dut.tx_cnt;
    release dut.tx_busy;
    repeat (80) @(negedge clk);
    begin
      bit got;
      got = 0;
      foreach (txq[i]) if (txq[i].m == MSG_DATA && txq[i].addr == 32'h0000_00C0) got = 1;
      check("T3 no DATA is lost while the TX queue is full", got);
    end
    txq.delete();
    wait_idle();
    repeat (5) @(negedge clk);

    // ---------------------------------------------------------------
    // T4: duplicate INVACK after a PUTS release must not count for a
    //     later INV transaction on the same line
    // ---------------------------------------------------------------
    // Transaction A: tile 2 is a sharer, gets an INV, releases with PUTS
    // (so a duplicate INVACK may follow).
    force dut.state      = DIR_INV_WAIT;
    force dut.dline      = 32'h0000_0100;
    force dut.req_tile   = 2'd1;
    force dut.pending_op = POP_GETM;
    force dut.sharers    = 4'b0100;
    force dut.inv_mask   = 4'b0100;
    force dut.inv_sent_mask = '0;
    force dut.data_sent  = 1'b0;
    force dut.phase      = 2'd0;
    @(negedge clk);
    repeat (6) @(negedge clk);                 // INV goes out to tile 2
    inject(MSG_PUTS, 2'd2, 32'h0000_0100, 1'b0, 1'b0, '0);
    repeat (10) @(negedge clk);                // A completes
    txq.delete();
    // Transaction B on the same line: tile 2 is a sharer again and an INV was
    // sent to it, but the stale duplicate INVACK from A is still in flight.
    force dut.state         = DIR_INV_WAIT;
    force dut.sharers       = 4'b0100;
    force dut.inv_mask      = '0;
    force dut.inv_sent_mask = 4'b0100;
    force dut.data_sent     = 1'b0;
    force dut.phase         = 2'd0;
    @(negedge clk);
    seen_invack_pop = 1'b0;
    inject(MSG_INVACK, 2'd2, 32'h0000_0100, 1'b0, 1'b0, '0);
    repeat (20) @(negedge clk);
    check("T4 old INVACK never cleared the new transaction's sharer bit",
          seen_invack_pop && (last_invack_sharers_d == 4'b0100));
    release dut.state; release dut.dline; release dut.req_tile; release dut.pending_op;
    release dut.sharers; release dut.inv_mask; release dut.inv_sent_mask;
    release dut.data_sent; release dut.phase;
    force dut.state = DIR_I; force dut.valid = 1'b0; force dut.sharers = '0; force dut.owner = '0;
    @(negedge clk);
    release dut.state; release dut.valid; release dut.sharers; release dut.owner;
    txq.delete();
    repeat (5) @(negedge clk);

    // ---------------------------------------------------------------
    // T5: DIR_EVICT / EVICT_INV_SHARERS + PUTM -> writes dirty data
    //     to bank, sets v_dirty=1 (triggering EVICT_WRITE_BACK read), and sends PUTACK
    // ---------------------------------------------------------------
    bank_writes = 0;
    seen_wb_rd_0200 = 1'b0;
    force dut.state     = DIR_EVICT;
    force dut.evict_sub = EVICT_INV_SHARERS;
    force dut.v_addr    = 32'h0000_0200;
    force dut.v_sharers = 4'b0010; // tile 1
    force dut.inv_mask  = '0;
    force dut.v_dirty   = 1'b0;
    force dut.dline     = 32'h0000_0300;
    force dut.req_tile  = 2'd0;
    @(posedge clk); @(negedge clk);
    release dut.state; release dut.evict_sub; release dut.v_addr; release dut.v_sharers;
    release dut.inv_mask; release dut.v_dirty; release dut.dline; release dut.req_tile;
    inject(MSG_PUTM, 2'd1, 32'h0000_0200, 1'b1, 1'b0, 512'hDEAD_BEEF_CAFE_BABE);
    repeat (30) @(negedge clk);
    begin
      bit got_ack, got_data;
      got_ack = 0; got_data = 0;
      foreach (txq[i]) begin
        if (txq[i].m == MSG_PUTACK && txq[i].dst == 2'd1 && txq[i].addr == 32'h0000_0200) got_ack = 1;
        if (txq[i].m == MSG_DATA   && txq[i].dst == 2'd0 && txq[i].addr == 32'h0000_0300) got_data = 1;
      end
      check("T5 EVICT_INV_SHARERS + PUTM writes dirty data, sets v_dirty (wb read), sends PUTACK",
            (bank_writes > 0) && (last_write_data == 512'hDEAD_BEEF_CAFE_BABE) &&
            (last_write_addr == 32'h0000_0200) && got_ack && seen_wb_rd_0200 && got_data);
    end
    force dut.state = DIR_I; force dut.valid = 1'b0; force dut.sharers = '0; force dut.owner = '0;
    @(negedge clk);
    release dut.state; release dut.valid; release dut.sharers; release dut.owner;
    txq.delete();
    repeat (5) @(negedge clk);

    // ---------------------------------------------------------------
    // T6: PUTM in DIR_INV_WAIT must also send PUTACK to releasing tile
    // ---------------------------------------------------------------
    force dut.state      = DIR_INV_WAIT;
    force dut.dline      = 32'h0000_0280;
    force dut.req_tile   = 2'd0;
    force dut.pending_op = POP_GETM;
    force dut.sharers    = 4'b1000;
    force dut.inv_mask   = '0;
    force dut.inv_sent_mask = 4'b1000;
    force dut.data_sent  = 1'b0;
    force dut.phase      = 2'd0;
    @(negedge clk);
    inject(MSG_PUTM, 2'd3, 32'h0000_0280, 1'b1, 1'b0, 512'h1122_3344_5566_7788);
    repeat (30) @(negedge clk);
    begin
      bit got_ack;
      got_ack = 0;
      foreach (txq[i]) if (txq[i].m == MSG_PUTACK && txq[i].dst == 2'd3 && txq[i].addr == 32'h0000_0280) got_ack = 1;
      check("T6 DIR_INV_WAIT + PUTM sends PUTACK", got_ack);
    end
    release dut.state; release dut.dline; release dut.req_tile; release dut.pending_op;
    release dut.sharers; release dut.inv_mask; release dut.inv_sent_mask;
    release dut.data_sent; release dut.phase;
    force dut.state = DIR_I; force dut.valid = 1'b0; force dut.sharers = '0; force dut.owner = '0;
    @(negedge clk);
    release dut.state; release dut.valid; release dut.sharers; release dut.owner;
    txq.delete();
    repeat (5) @(negedge clk);

    // ---------------------------------------------------------------
    // T7: Stale INVACK ahead of UNBLOCK in VC_RESP during DIR_MEM_WAIT
    //     must be drained rather than deadlocking VC_RESP
    // ---------------------------------------------------------------
    force dut.state      = DIR_MEM_WAIT;
    force dut.dline      = 32'h0000_0400;
    force dut.req_tile   = 2'd2;
    force dut.pending_op = POP_GETS;
    force dut.phase      = 2'd2;
    force dut.valid      = 1'b1;
    @(posedge clk); @(negedge clk);
    release dut.state; release dut.dline; release dut.req_tile; release dut.pending_op;
    release dut.phase; release dut.valid;
    inject(MSG_INVACK, 2'd1, 32'h0000_0200, 1'b0, 1'b0, '0); // stale INVACK on VC_RESP
    inject(MSG_UNBLOCK, 2'd2, 32'h0000_0400, 1'b0, 1'b0, '0); // waiting UNBLOCK behind it
    repeat (25) @(negedge clk);
    check("T7 DIR_MEM_WAIT drains stale INVACK and accepts UNBLOCK behind it",
          (dir_state_o == DIR_E) && rxq_empty_o);

    // Reset dir to DIR_I cleanly before T8
    force dut.state = DIR_I; force dut.valid = 1'b0; force dut.sharers = '0; force dut.owner = '0;
    @(negedge clk);
    release dut.state; release dut.valid; release dut.sharers; release dut.owner;
    txq.delete();
    repeat (5) @(negedge clk);

    // ---------------------------------------------------------------
    // T8a: DIR_S + late PUTM writes dirty bank, sends PUTACK, and drops to DIR_I
    // ---------------------------------------------------------------
    bank_writes = 0;
    force dut.state   = DIR_S;
    force dut.dline   = 32'h0000_0440;
    force dut.sharers = 4'b0010;
    force dut.valid   = 1'b1;
    @(posedge clk); @(negedge clk);
    release dut.state; release dut.dline; release dut.sharers; release dut.valid;
    inject(MSG_PUTM, 2'd1, 32'h0000_0440, 1'b1, 1'b0, 512'hCAFE_BABE_1234_5678);
    repeat (30) @(negedge clk);
    begin
      bit got_ack;
      got_ack = 0;
      foreach (txq[i]) if (txq[i].m == MSG_PUTACK && txq[i].dst == 2'd1 && txq[i].addr == 32'h0000_0440) got_ack = 1;
      check("T8a DIR_S + late PUTM writes bank, sends PUTACK, returns to DIR_I",
            (bank_writes > 0) && (last_write_data == 512'hCAFE_BABE_1234_5678) &&
            (last_write_addr == 32'h0000_0440) && got_ack && (dir_state_o == DIR_I));
    end
    txq.delete();
    repeat (5) @(negedge clk);

    // ---------------------------------------------------------------
    // T8b: DIR_M + non-owner late PUTM sends PUTACK without overwriting owner/bank
    // ---------------------------------------------------------------
    bank_writes = 0;
    force dut.state   = DIR_M;
    force dut.dline   = 32'h0000_0480;
    force dut.owner   = 2'd3;
    force dut.sharers = 4'b1000;
    force dut.valid   = 1'b1;
    @(posedge clk); @(negedge clk);
    release dut.state; release dut.dline; release dut.owner; release dut.sharers; release dut.valid;
    inject(MSG_PUTM, 2'd1, 32'h0000_0480, 1'b1, 1'b0, 512'hBAD0_DEAD_BEEF_0001);
    repeat (25) @(negedge clk);
    begin
      bit got_ack;
      got_ack = 0;
      foreach (txq[i]) if (txq[i].m == MSG_PUTACK && txq[i].dst == 2'd1 && txq[i].addr == 32'h0000_0480) got_ack = 1;
      check("T8b DIR_M + non-owner late PUTM sends PUTACK without corrupting owner/bank",
            got_ack && (bank_writes == 0) && (dir_state_o == DIR_M) && (owner_o == 2'd3));
    end

    // Reset dir cleanly before T9
    force dut.state = DIR_I; force dut.valid = 1'b0; force dut.sharers = '0; force dut.owner = '0;
    @(negedge clk);
    release dut.state; release dut.valid; release dut.sharers; release dut.owner;
    txq.delete();
    repeat (5) @(negedge clk);

    // ---------------------------------------------------------------
    // T9 (seed=4 regression): DIR_INV_WAIT simultaneous INV send (inv_mask)
    //     and PUTS from tile 2 must preserve inv_sent_mask[3] for INVACK
    // ---------------------------------------------------------------
    // Clean hardware reset so no prior force/dup_cnt state leaks into T9
    rst_n = 1'b0;
    repeat (3) @(posedge clk);
    @(negedge clk);
    rst_n = 1'b1;
    repeat (3) @(posedge clk);
    txq.delete();

    // Reach DIR_S(0x280) with sharers=4'b1100 naturally (no force):
    //   tile 2 GETS -> DIR_E -> tile 3 GETS -> FWD_GETS(2)+DATAFWD(2)+UNBLOCK(3) -> DIR_S
    inject(MSG_GETS, 2'd2, 32'h0000_0280, 1'b0, 1'b0, '0);
    repeat (10) @(negedge clk);
    inject(MSG_UNBLOCK, 2'd2, 32'h0000_0280, 1'b0, 1'b0, '0);
    repeat (10) @(negedge clk);
    inject(MSG_GETS, 2'd3, 32'h0000_0280, 1'b0, 1'b0, '0);
    repeat (10) @(negedge clk);
    inject(MSG_DATAFWD, 2'd2, 32'h0000_0280, 1'b0, 1'b0, 512'h0);
    repeat (10) @(negedge clk);
    inject(MSG_UNBLOCK, 2'd3, 32'h0000_0280, 1'b0, 1'b0, '0);
    repeat (10) @(negedge clk);
    txq.delete();

    // Inject GETM(0) -> enters DIR_INV_WAIT at posedge C (inv_mask=4'b1100)
    @(negedge clk);
    noc_req_valid = 1'b1;
    noc_req_flit  = hdr(MSG_GETM, 2'd0, 32'h0000_0280, 1'b0, 1'b0);
    @(posedge clk); @(negedge clk); // P0: puts GETM in rxq
    noc_req_valid = 1'b0;
    noc_req_flit  = '0;
    @(posedge clk); @(negedge clk); // P1: DIR_S pops GETM -> DIR_INV_WAIT (inv_mask=1100)
    // Present PUTS(2) at P2 (same cycle INV(2) sends) ->
    // at P3, DIR_INV_WAIT simultaneously sends INV(3) & pops PUTS(2)
    noc_req_valid = 1'b1;
    noc_req_flit  = hdr(MSG_PUTS, 2'd2, 32'h0000_0280, 1'b0, 1'b0);
    @(posedge clk); @(negedge clk); // P2
    noc_req_valid = 1'b0;
    noc_req_flit  = '0;
    repeat (4) @(negedge clk);
    begin
      bit t9_ok, got_inv3, got_putack2, got_data0;
      t9_ok = (dir_state_o == DIR_INV_WAIT) && (obs_inv_sent_mask == 4'b1000) && (obs_dup_mask == 4'b0100);
      inject(MSG_INVACK, 2'd3, 32'h0000_0280, 1'b0, 1'b0, '0);
      repeat (20) @(negedge clk);
      got_inv3 = 0; got_putack2 = 0; got_data0 = 0;
      foreach (txq[i]) begin
        if (txq[i].m == MSG_INV    && txq[i].dst == 2'd3) got_inv3 = 1;
        if (txq[i].m == MSG_PUTACK && txq[i].dst == 2'd2) got_putack2 = 1;
        if (txq[i].m == MSG_DATA   && txq[i].dst == 2'd0) got_data0 = 1;
      end
      check("T9 DIR_INV_WAIT simultaneous inv_mask + PUTS preserves inv_sent_mask[3]",
            t9_ok && got_inv3 && got_putack2 && got_data0 &&
            (sharers_o == 4'b0000) && (obs_inv_sent_mask == 4'b0000));
    end
    // Consume the in-flight duplicate INVACK(2) and UNBLOCK(0) cleanly
    inject(MSG_INVACK, 2'd2, 32'h0000_0280, 1'b0, 1'b0, '0);
    repeat (10) @(negedge clk);
    inject(MSG_UNBLOCK, 2'd0, 32'h0000_0280, 1'b0, 1'b0, '0);
    repeat (10) @(negedge clk);
    force dut.state = DIR_I; force dut.valid = 1'b0; force dut.sharers = '0; force dut.owner = '0;
    @(negedge clk);
    release dut.state; release dut.valid; release dut.sharers; release dut.owner;
    txq.delete();
    repeat (5) @(negedge clk);

    // ---------------------------------------------------------------
    // T10 (seed=2 regression): Stale DATAFWD ahead of UNBLOCK in VC_RESP
    //     during DIR_MEM_WAIT must drain cleanly rather than HoL-blocking
    // ---------------------------------------------------------------
    force dut.state      = DIR_MEM_WAIT;
    force dut.dline      = 32'h0000_0500;
    force dut.req_tile   = 2'd2;
    force dut.pending_op = POP_GETS;
    force dut.phase      = 2'd2;
    force dut.valid      = 1'b1;
    @(posedge clk); @(negedge clk);
    release dut.state; release dut.dline; release dut.req_tile; release dut.pending_op;
    release dut.phase; release dut.valid;
    inject(MSG_DATAFWD, 2'd1, 32'h0000_0100, 1'b1, 1'b0, 512'h0101_0202_0303_0404);
    inject(MSG_UNBLOCK, 2'd2, 32'h0000_0500, 1'b0, 1'b0, '0);
    repeat (30) @(negedge clk);
    check("T10 DIR_MEM_WAIT drains stale DATAFWD and accepts UNBLOCK behind it",
          (dir_state_o == DIR_E) && rxq_empty_o);
    force dut.state = DIR_I; force dut.valid = 1'b0; force dut.sharers = '0; force dut.owner = '0;
    @(negedge clk);
    release dut.state; release dut.valid; release dut.sharers; release dut.owner;
    txq.delete();
    repeat (5) @(negedge clk);

    // ---------------------------------------------------------------
    // T11: DIR_FWD_WAIT defers PUTACK on PUTM while fwd_pend_cnt!=0
    //      and emits PUTACK only after DATAFWD arrives
    // ---------------------------------------------------------------
    force dut.state   = DIR_M;
    force dut.dline   = 32'h0000_0540;
    force dut.owner   = 2'd3;
    force dut.sharers = 4'b1000;
    force dut.valid   = 1'b1;
    @(posedge clk); @(negedge clk);
    release dut.state; release dut.dline; release dut.owner; release dut.sharers; release dut.valid;
    inject(MSG_GETS, 2'd1, 32'h0000_0540, 1'b0, 1'b0, '0);
    repeat (10) @(negedge clk);
    txq.delete();
    inject(MSG_PUTM, 2'd3, 32'h0000_0540, 1'b1, 1'b0, 512'h9988_7766_5544_3322);
    repeat (15) @(negedge clk);
    begin
      bit early_ack, late_ack;
      early_ack = 0; late_ack = 0;
      foreach (txq[i]) if (txq[i].m == MSG_PUTACK && txq[i].dst == 2'd3) early_ack = 1;
      inject(MSG_DATAFWD, 2'd3, 32'h0000_0540, 1'b1, 1'b0, 512'h9988_7766_5544_3322);
      repeat (20) @(negedge clk);
      foreach (txq[i]) if (txq[i].m == MSG_PUTACK && txq[i].dst == 2'd3) late_ack = 1;
      check("T11 DIR_FWD_WAIT defers PUTACK until DATAFWD arrives", !early_ack && late_ack);
    end

    $display("DIR_UNIT %s (%0d failures)", fails == 0 ? "PASSED" : "FAILED", fails);
    if (fails != 0) $fatal(1);
    $finish;
  end
endmodule
