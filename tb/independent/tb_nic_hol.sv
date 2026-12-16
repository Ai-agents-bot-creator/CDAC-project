`timescale 1ns/1ps
// tb_nic_hol.sv - unit testbench verifying NIC TX skips credit-exhausted higher-priority VCs
// without Head-of-Line blocking lower-priority VCs that still have credits.
module tb_nic_hol;
  import tile_pkg::*;

  logic clk = 0;
  always #5 clk = ~clk;
  logic rst_n = 0;

  logic                             in_valid, in_ready;
  logic [3:0]                       in_msg;
  logic [TILE_ID_W-1:0]             in_dst;
  logic [ADDR_W-1:0]                in_addr;
  logic [LINE_BITS-1:0]             in_data;
  logic                             in_we, in_excl;

  logic                             tx_valid, tx_ready;
  logic [FLIT_W-1:0]                tx_flit;
  logic [1:0]                       tx_vc;
  logic [NUM_VCS-1:0]               credit_ret;

  logic [NUM_VCS-1:0][CREDIT_W-1:0] credit_o;
  logic                             len_mismatch_o, vc_mismatch_o;

  nic dut (
    .clk(clk), .rst_n(rst_n), .tile_id(2'd0),
    .in_valid(in_valid), .in_ready(in_ready),
    .in_msg(in_msg), .in_dst(in_dst), .in_addr(in_addr), .in_data(in_data),
    .in_we(in_we), .in_excl(in_excl),
    .tx_valid(tx_valid), .tx_ready(tx_ready), .tx_flit(tx_flit), .tx_vc(tx_vc),
    .credit_ret(credit_ret),
    .rx_valid(1'b0), .rx_ready(), .rx_flit('0), .rx_vc('0),
    .msg_valid(), .msg_msg(), .msg_src(), .msg_addr(), .msg_data(), .msg_we(), .msg_excl(),
    .credit_o(credit_o), .len_mismatch_o(len_mismatch_o), .vc_mismatch_o(vc_mismatch_o)
  );

  task automatic send_msg(input msg_type_t m, input logic [31:0] a);
    @(negedge clk);
    while (!in_ready) @(negedge clk);
    in_valid = 1'b1;
    in_msg   = m;
    in_dst   = 2'd1;
    in_addr  = a;
    in_data  = {8{64'hABCD_0000_0000_0000 | 64'(a)}};
    in_we    = 1'b0;
    in_excl  = 1'b0;
    @(negedge clk);
    in_valid = 1'b0;
  endtask

  int fails = 0;
  task automatic check(input string name, input bit ok);
    if (!ok) begin fails++; $display("[FAIL] %s", name); end
    else $display("[PASS] %s", name);
  endtask

  initial begin
    int g;
    int req_beats, resp_beats;
    in_valid = 0; in_msg = '0; in_dst = '0; in_addr = '0; in_data = '0;
    in_we = 0; in_excl = 0;
    tx_ready = 1'b1;
    credit_ret = '0;
    repeat (3) @(posedge clk);
    rst_n = 1;
    repeat (2) @(posedge clk);

    // 1. Exhaust all VC_DEPTH (4) credits on VC_RESP by sending 4 1-flit INVACKs without returning credits.
    for (int k = 0; k < VC_DEPTH; k++) begin
      send_msg(MSG_INVACK, 32'h0000_0100 + 32'(k * 64));
      g = 0;
      while (!(tx_valid && tx_vc == VC_RESP) && g < 30) begin @(posedge clk); g++; end
      @(negedge clk);
    end
    repeat (4) @(negedge clk);
    check("VC_RESP credits exhausted to 0", credit_o[VC_RESP] == CREDIT_W'(0));

    // 2. Enqueue another VC_RESP message (must stall on zero credits), then enqueue VC_REQ (has 4 credits).
    send_msg(MSG_INVACK, 32'h0000_0200);
    repeat (3) @(negedge clk);
    check("VC_RESP packet stalls when credit==0", !tx_valid);

    send_msg(MSG_GETS, 32'h0000_0300);
    req_beats = 0;
    for (int k = 0; k < 20; k++) begin
      @(posedge clk);
      if (tx_valid && tx_ready) begin
        if (tx_vc == VC_REQ) req_beats++;
        else begin fails++; $display("[FAIL] unexpected VC%0d transmit while VC_RESP has 0 credits", tx_vc); end
      end
    end
    check("VC_REQ transmits immediately without HoL block behind credit-starved VC_RESP",
          req_beats == 1);

    // 3. Return one credit for VC_RESP and confirm the queued INVACK drains immediately.
    @(negedge clk);
    credit_ret[VC_RESP] = 1'b1;
    @(negedge clk);
    credit_ret[VC_RESP] = 1'b0;
    resp_beats = 0;
    for (int k = 0; k < 15; k++) begin
      @(posedge clk);
      if (tx_valid && tx_ready && tx_vc == VC_RESP) resp_beats++;
    end
    check("Queued VC_RESP drains once credit_ret arrives",
          (resp_beats == 1) && !len_mismatch_o && !vc_mismatch_o);

    $display("NIC_HOL %s (%0d failures)", fails == 0 ? "PASSED" : "FAILED", fails);
    if (fails != 0) $fatal(1);
    $finish;
  end
endmodule
