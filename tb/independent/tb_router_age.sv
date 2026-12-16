`timescale 1ns/1ps
// tb_router_age.sv - unit test: age-escape must grant the OLDEST aged VC
// (ruling B1), not merely the highest class priority.
module tb_router_age;
  import tile_pkg::*;

  logic clk = 0;
  always #5 clk = ~clk;
  logic rst_n = 0;

  logic [NUM_PORTS-1:0]              in_valid, in_ready;
  logic [NUM_PORTS-1:0][1:0]         in_vc;
  logic [NUM_PORTS-1:0][FLIT_W-1:0]  in_flit;
  logic [NUM_PORTS-1:0][NUM_VCS-1:0] in_credit_ret;
  logic [NUM_PORTS-1:0]              out_valid, out_ready;
  logic [NUM_PORTS-1:0][FLIT_W-1:0]  out_flit;
  logic [NUM_PORTS-1:0][1:0]         out_vc;
  logic [NUM_PORTS-1:0][NUM_VCS-1:0][CREDIT_W-1:0] out_credit;

  router dut (
    .clk(clk), .rst_n(rst_n), .tile_id(2'd0),
    .in_valid(in_valid), .in_ready(in_ready), .in_vc(in_vc), .in_flit(in_flit),
    .in_credit_ret(in_credit_ret),
    .out_valid(out_valid), .out_ready(out_ready), .out_flit(out_flit),
    .out_vc(out_vc), .out_credit(out_credit)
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

  task automatic push(input logic [1:0] vc, input logic [3:0] msg);
    @(negedge clk);
    in_valid[0] = 1'b1;
    in_vc[0]    = vc;
    in_flit[0]  = hdr(msg, 2'd2, vc); // destination tile 2 -> output EAST (port 3)
    @(posedge clk);
    while (!in_ready[0]) @(posedge clk);
    @(negedge clk);
    in_valid[0] = 1'b0;
  endtask

  initial begin
    int cyc;
    logic [1:0] seen [$];
    in_valid = '0; in_vc = '0; in_flit = '0; in_credit_ret = '0; out_ready = '0;
    repeat (4) @(posedge clk);
    rst_n = 1;
    repeat (2) @(posedge clk);

    // Hold East output stalled and send a dummy VC_FWD packet first to occupy
    // the output staging register (out_vld_q[3]=1), forcing subsequent VCs to wait.
    push(VC_FWD, MSG_FWD_GETS);
    cyc = 0;
    while (!out_valid[3] && cyc < 10) begin @(posedge clk); cyc++; end
    if (!out_valid[3] || out_vc[3] != VC_FWD)
      $fatal(1, "ROUTER_AGE setup failed: blocking VC_FWD never appeared at out[3]");

    // Push VC_REQ first, wait 3 cycles so it ages ahead of VC_RESP, then push VC_RESP.
    push(VC_REQ, MSG_GETS);
    repeat (3) @(posedge clk);
    push(VC_RESP, MSG_INVACK);

    // Wait 5 cycles while out_ready[3]==0: VC_REQ reaches max age (7), VC_RESP reaches >=5 (aged).
    repeat (5) @(posedge clk);

    // Release East output and record the exact arbitration order after the blocking VC_FWD beat.
    @(negedge clk);
    out_ready[3] = 1'b1;
    for (int k = 0; k < 20; k++) begin
      @(posedge clk);
      if (out_valid[3] && out_ready[3]) seen.push_back(out_vc[3]);
    end

    if (seen.size() < 3)
      $fatal(1, "ROUTER_AGE FAIL: expected 3 drained flits on East port, got %0d", seen.size());
    if (seen[0] !== VC_FWD || seen[1] !== VC_REQ || seen[2] !== VC_RESP) begin
      $display("ROUTER_AGE FAIL: order={%0d,%0d,%0d}, expected {FWD=%0d, REQ=%0d, RESP=%0d}",
               seen[0], seen[1], seen[2], VC_FWD, VC_REQ, VC_RESP);
      $fatal(1);
    end
    $display("ROUTER_AGE PASS: oldest aged VC (REQ) granted over younger aged VC (RESP).");
    $finish;
  end
endmodule
