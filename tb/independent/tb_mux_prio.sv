`timescale 1ns/1ps
// tb_mux_prio.sv - unit test: intra-tile VC arbitration must honour the
// documented class priority RESP > INV > FWD > REQ when contending for the
// directory port.
module tb_mux_prio;
  import tile_pkg::*;

  logic clk = 0;
  always #5 clk = ~clk;
  logic rst_n = 0;

  logic              l1_req_valid, l1_req_ready;
  logic [FLIT_W-1:0] l1_req_flit;
  logic              l1_rsp_valid, l1_rsp_ready;
  logic [FLIT_W-1:0] l1_rsp_flit;
  logic              dir_req_valid, dir_req_ready;
  logic [FLIT_W-1:0] dir_req_flit;
  logic              dir_rsp_valid, dir_rsp_ready;
  logic [FLIT_W-1:0] dir_rsp_flit;
  logic [NUM_VCS-1:0][7:0] dir_rx_vc_occ;
  logic              dir_rx_oflow;
  logic              nic_req_valid, nic_req_ready;
  logic [FLIT_W-1:0] nic_req_flit;
  logic              nic_rsp_valid, nic_rsp_ready;
  logic [FLIT_W-1:0] nic_rsp_flit;
  logic [NUM_VCS-1:0] ovf_l1, ovf_dir, ovf_nic, len_mismatch;
  logic              rx_oflow;

  intra_tile_mux #(.TILE_ID(2'd0)) dut (
    .clk(clk), .rst_n(rst_n),
    .l1_req_valid(l1_req_valid), .l1_req_flit(l1_req_flit), .l1_req_ready(l1_req_ready),
    .l1_rsp_valid(l1_rsp_valid), .l1_rsp_flit(l1_rsp_flit), .l1_rsp_ready(l1_rsp_ready),
    .dir_req_valid(dir_req_valid), .dir_req_flit(dir_req_flit), .dir_req_ready(dir_req_ready),
    .dir_rsp_valid(dir_rsp_valid), .dir_rsp_flit(dir_rsp_flit), .dir_rsp_ready(dir_rsp_ready),
    .dir_rx_vc_occ(dir_rx_vc_occ), .dir_rx_oflow(dir_rx_oflow),
    .nic_req_valid(nic_req_valid), .nic_req_flit(nic_req_flit), .nic_req_ready(nic_req_ready),
    .nic_rsp_valid(nic_rsp_valid), .nic_rsp_flit(nic_rsp_flit), .nic_rsp_ready(nic_rsp_ready),
    .ovf_l1(ovf_l1), .ovf_dir(ovf_dir), .ovf_nic(ovf_nic),
    .len_mismatch(len_mismatch), .rx_oflow(rx_oflow)
  );

  function automatic logic [FLIT_W-1:0] hdr(input logic [3:0] msg, input logic [1:0] dst, input logic [1:0] vc);
    hdr = '0;
    hdr[HDR_DEST_HI:HDR_DEST_LO] = {{(8-TILE_ID_W){1'b0}}, dst};
    hdr[HDR_MSG_HI:HDR_MSG_LO]   = msg;
    hdr[HDR_VC_HI:HDR_VC_LO]     = vc;
    hdr[HDR_HEAD]               = 1'b1;
    hdr[HDR_TAIL]               = 1'b1;
    hdr[HDR_LEN_HI:HDR_LEN_LO]   = 6'd1;
  endfunction

  task automatic push(input logic [3:0] msg, input logic [1:0] vc);
    @(negedge clk);
    l1_req_valid = 1'b1;
    l1_req_flit  = hdr(msg, 2'd0, vc); // local destination -> directory port
    @(posedge clk);
    while (!l1_req_ready) @(posedge clk);
    @(negedge clk);
    l1_req_valid = 1'b0;
  endtask

  initial begin
    l1_req_valid = 0; l1_req_flit = '0; dir_req_ready = 1; l1_rsp_ready = 1;
    dir_rsp_valid = 0; dir_rsp_flit = '0; nic_req_ready = 1; nic_rsp_valid = 0;
    nic_rsp_flit = '0; dir_rx_vc_occ = {NUM_VCS{8'd4}}; // block dir credit while both flits queue

    repeat (4) @(posedge clk);
    rst_n = 1;
    repeat (2) @(posedge clk);

    // REQ (VC0) enqueued first, then RESP (VC2). RESP must be served first.
    push(MSG_GETS,   VC_REQ);
    push(MSG_UNBLOCK, VC_RESP);
    @(negedge clk);
    dir_rx_vc_occ = '0; // release: both are queued, priority decides

    while (!dir_req_valid) @(negedge clk);
    if (dir_req_flit[HDR_MSG_HI:HDR_MSG_LO] !== MSG_UNBLOCK) begin
      $display("MUX_PRIO FAIL: dir served msg %0d first, expected RESP (UNBLOCK=%0d)",
               dir_req_flit[HDR_MSG_HI:HDR_MSG_LO], MSG_UNBLOCK);
      $fatal(1);
    end
    $display("MUX_PRIO PASS: RESP granted before REQ.");

    // ---------------------------------------------------------------
    // Additional coverage:
    //   1) len_mismatch on dir_rsp (line 337) and nic_rsp (line 339)
    //   2) ovf_l1 (331), ovf_dir (332), ovf_nic (333) when full (QDEPTH=32)
    // ---------------------------------------------------------------
    repeat (6) @(posedge clk); // drain MSG_GETS from test 1

    // 1a) Bad-length 1-flit MSG_INV (hdr_len=3) on dir_rsp + 8 body flits
    @(negedge clk);
    dir_rsp_valid = 1'b1;
    dir_rsp_flit  = hdr(MSG_INV, 2'd0, VC_INV);
    dir_rsp_flit[HDR_LEN_HI:HDR_LEN_LO] = 6'd3;
    dir_rsp_flit[HDR_TAIL]              = 1'b0;
    @(posedge clk);
    for (int i = 0; i < 8; i++) begin
      @(negedge clk);
      dir_rsp_flit = 64'hD000_0000_0000_0000 + 64'(i);
      @(posedge clk);
    end
    @(negedge clk);
    dir_rsp_valid = 1'b0;
    dir_rsp_flit  = '0;
    @(posedge clk);
    if (!len_mismatch[VC_INV]) begin
      $display("MUX_PRIO FAIL: expected len_mismatch[VC_INV] on bad dir_rsp len");
      $fatal(1);
    end

    // 1b) Bad-length 1-flit MSG_FWD_GETS (hdr_len=3) on nic_rsp + 8 body flits
    @(negedge clk);
    nic_rsp_valid = 1'b1;
    nic_rsp_flit  = hdr(MSG_FWD_GETS, 2'd0, VC_FWD);
    nic_rsp_flit[HDR_LEN_HI:HDR_LEN_LO] = 6'd3;
    nic_rsp_flit[HDR_TAIL]              = 1'b0;
    @(posedge clk);
    for (int i = 0; i < 8; i++) begin
      @(negedge clk);
      nic_rsp_flit = 64'hE000_0000_0000_0000 + 64'(i);
      @(posedge clk);
    end
    @(negedge clk);
    nic_rsp_valid = 1'b0;
    nic_rsp_flit  = '0;
    @(posedge clk);
    if (!len_mismatch[VC_FWD]) begin
      $display("MUX_PRIO FAIL: expected len_mismatch[VC_FWD] on bad nic_rsp len");
      $fatal(1);
    end

    repeat (20) @(posedge clk); // drain all queued flits

    // 2a) Fill MSRC_L1/VC_REQ (32) with dir blocked, then push 1 more while !l1_req_ready -> ovf_l1
    @(negedge clk);
    dir_rx_vc_occ = {NUM_VCS{8'd4}};
    dir_req_ready = 1'b0;
    l1_req_valid  = 1'b1;
    l1_req_flit   = hdr(MSG_GETS, 2'd0, VC_REQ);
    repeat (33) @(posedge clk);
    @(negedge clk);
    l1_req_valid = 1'b0;
    @(posedge clk);
    if (!ovf_l1[VC_REQ]) begin
      $display("MUX_PRIO FAIL: expected ovf_l1[VC_REQ]");
      $fatal(1);
    end

    // 2b) Fill MSRC_DIR/VC_INV (32) with l1_rsp_ready=0, then push 1 more while !dir_rsp_ready -> ovf_dir
    @(negedge clk);
    l1_rsp_ready  = 1'b0;
    dir_rsp_valid = 1'b1;
    dir_rsp_flit  = hdr(MSG_INV, 2'd0, VC_INV);
    repeat (33) @(posedge clk);
    @(negedge clk);
    dir_rsp_valid = 1'b0;
    @(posedge clk);
    if (!ovf_dir[VC_INV]) begin
      $display("MUX_PRIO FAIL: expected ovf_dir[VC_INV]");
      $fatal(1);
    end

    // 2c) Fill MSRC_NIC/VC_REQ (32) with dir blocked, then push 1 more while !nic_rsp_ready -> ovf_nic
    @(negedge clk);
    nic_rsp_valid = 1'b1;
    nic_rsp_flit  = hdr(MSG_GETS, 2'd0, VC_REQ);
    repeat (33) @(posedge clk);
    @(negedge clk);
    nic_rsp_valid = 1'b0;
    @(posedge clk);
    if (!ovf_nic[VC_REQ]) begin
      $display("MUX_PRIO FAIL: expected ovf_nic[VC_REQ]");
      $fatal(1);
    end

    $display("MUX_PRIO EXTRA PASS: dir/nic len_mismatch and ovf_l1/ovf_dir/ovf_nic verified.");
    $finish;
  end
endmodule
