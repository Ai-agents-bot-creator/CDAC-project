`timescale 1ns/1ps
// formal_l1_hs_top.sv — Module-level formal harness for L1 MESI Core<->L1 ready/valid handshake & backpressure
`ifndef FORMAL_L1_HS_TOP_SV
`define FORMAL_L1_HS_TOP_SV

module formal_l1_hs_top import tile_pkg::*; (
  input  logic                  clk,
  input  logic                  rst_n,
  input  logic [TILE_ID_W-1:0]  tile_id,
  input  logic                  core_req_valid,
  input  core_req_e             core_req_type,
  input  logic                  core_req_is_write,
  input  logic [ADDR_W-1:0]     core_req_addr,
  input  logic [LINE_BITS-1:0]  core_req_wdata,
  input  logic                  core_evict_valid,
  input  logic                  noc_req_ready,
  input  logic                  noc_rsp_valid,
  input  logic [FLIT_W-1:0]     noc_rsp_flit
);

  logic                  core_req_ready;
  logic                  core_rsp_valid;
  logic [LINE_BITS-1:0]  core_rsp_rdata;
  logic                  core_rsp_hit;
  logic                  core_rsp_ack;

  logic                  bank_req_valid;
  logic                  bank_req_is_write;
  logic [ADDR_W-1:0]     bank_req_addr;
  logic [LINE_BITS-1:0]  bank_req_wdata;
  logic [LINE_BITS/8-1:0] bank_req_wstrb;
  bank_src_e             bank_req_source;

  logic                  noc_req_valid;
  logic [FLIT_W-1:0]     noc_req_flit;
  logic                  noc_rsp_ready;
  l1_state_t             mesi_state;
  logic [ADDR_W-1:0]     line_addr;
  logic [LINE_BITS-1:0]  line_data;
  logic                  vic_valid_o;
  l1_state_t             vic_state_o;
  logic [ADDR_W-1:0]     vic_addr_o;
  logic                  rx_oflow_o;
  logic                  tx_oflow_o;
  logic                  dispatch_o;
  msg_type_t             rx_msg_o;
  logic                  abort_o;

  l1_mesi_ctrl u_dut (
    .clk               (clk),
    .rst_n             (rst_n),
    .tile_id           (tile_id),
    .core_req_valid    (core_req_valid),
    .core_req_ready    (core_req_ready),
    .core_req_type     (core_req_type),
    .core_req_is_write (core_req_is_write),
    .core_req_addr     (core_req_addr),
    .core_req_wdata    (core_req_wdata),
    .core_evict_valid  (core_evict_valid),
    .core_rsp_valid    (core_rsp_valid),
    .core_rsp_rdata    (core_rsp_rdata),
    .core_rsp_hit      (core_rsp_hit),
    .core_rsp_ack      (core_rsp_ack),
    .bank_req_valid    (bank_req_valid),
    .bank_req_is_write (bank_req_is_write),
    .bank_req_addr     (bank_req_addr),
    .bank_req_wdata    (bank_req_wdata),
    .bank_req_wstrb    (bank_req_wstrb),
    .bank_req_source   (bank_req_source),
    .bank_rsp_valid    (1'b0),
    .bank_rsp_rdata    ('0),
    .bank_rsp_rstrb    ('0),
    .bank_rsp_rlast    (1'b0),
    .noc_req_valid     (noc_req_valid),
    .noc_req_flit      (noc_req_flit),
    .noc_req_ready     (noc_req_ready),
    .noc_rsp_valid     (noc_rsp_valid),
    .noc_rsp_flit      (noc_rsp_flit),
    .noc_rsp_ready     (noc_rsp_ready),
    .mesi_state        (mesi_state),
    .line_addr         (line_addr),
    .line_data         (line_data),
    .vic_valid_o       (vic_valid_o),
    .vic_state_o       (vic_state_o),
    .vic_addr_o        (vic_addr_o),
    .rx_oflow_o        (rx_oflow_o),
    .tx_oflow_o        (tx_oflow_o),
    .dispatch_o        (dispatch_o),
    .rx_msg_o          (rx_msg_o),
    .abort_o           (abort_o)
  );

`ifdef FORMAL
  logic f_init_done;
  initial f_init_done = 1'b0;
  always @(posedge clk) f_init_done <= 1'b1;

  always @(*) begin
    assume (rst_n == f_init_done);
    assume (tile_id == '0);
  end

  logic                 f_req_hold;
  logic [1:0]           f_req_type_q;
  logic                 f_req_is_write_q;
  logic [ADDR_W-1:0]    f_req_addr_q;
  logic [LINE_BITS-1:0] f_req_wdata_q;
  logic                 f_rsp_hold;
  logic [FLIT_W-1:0]    f_rsp_flit_q;

  always_ff @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      f_req_hold       <= 1'b0;
      f_req_type_q     <= 2'(CORE_LOAD);
      f_req_is_write_q <= 1'b0;
      f_req_addr_q     <= '0;
      f_req_wdata_q    <= '0;
      f_rsp_hold       <= 1'b0;
      f_rsp_flit_q     <= '0;
    end else begin
      if (core_req_valid && !core_req_ready) begin
        f_req_hold       <= 1'b1;
        f_req_type_q     <= core_req_type;
        f_req_is_write_q <= core_req_is_write;
        f_req_addr_q     <= core_req_addr;
        f_req_wdata_q    <= core_req_wdata;
      end else begin
        f_req_hold       <= 1'b0;
      end
      if (noc_rsp_valid && !noc_rsp_ready) begin
        f_rsp_hold       <= 1'b1;
        f_rsp_flit_q     <= noc_rsp_flit;
      end else begin
        f_rsp_hold       <= 1'b0;
      end
    end
  end

  always @(*) begin
    assume (core_req_type != CORE_RSVD);
    assume (core_evict_valid == 1'b0);
    if (!core_req_valid) begin
      assume (core_req_type == CORE_LOAD);
      assume (core_req_is_write == 1'b0);
    end else begin
      assume (core_req_is_write == (core_req_type == CORE_STORE));
    end
    if (f_init_done && rst_n && f_req_hold) begin
      assume (core_req_valid    == 1'b1);
      assume (core_req_type     == f_req_type_q);
      assume (core_req_is_write == f_req_is_write_q);
      assume (core_req_addr     == f_req_addr_q);
      assume (core_req_wdata    == f_req_wdata_q);
    end
    if (f_init_done && rst_n && f_rsp_hold) begin
      assume (noc_rsp_valid == 1'b1);
      assume (noc_rsp_flit  == f_rsp_flit_q);
    end

    if (f_init_done && rst_n) begin
      ap_hs_rsp_ack:         assert (!core_rsp_valid || core_rsp_ack);
      ap_hs_hit_valid:       assert (!core_rsp_hit   || core_rsp_valid);
      ap_hs_no_tx_oflow:     assert (!tx_oflow_o);

      cp_hs_stall:           cover (core_req_valid && !core_req_ready);
      cp_hs_stall_then_acc:  cover (f_req_hold && core_req_valid && core_req_ready);
      cp_hs_flush_acc:       cover (core_req_valid && core_req_ready && (core_req_type == CORE_FLUSH));
      cp_hs_noc_bp:          cover (noc_req_valid && !noc_req_ready);
    end
  end
`endif

  wire _unused_ok = &{1'b0, core_rsp_rdata, bank_req_valid, bank_req_is_write, bank_req_addr,
                      bank_req_wdata, bank_req_wstrb, bank_req_source, noc_req_flit, noc_rsp_ready,
                      mesi_state, line_addr, line_data, vic_valid_o, vic_state_o,
                      vic_addr_o, rx_oflow_o, dispatch_o, rx_msg_o, abort_o, 1'b0};
endmodule

`endif
