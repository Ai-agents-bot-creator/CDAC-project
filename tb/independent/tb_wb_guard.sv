`timescale 1ns/1ps
// tb_wb_guard.sv - unit testbench for l2_mem_adapter.
// Memory is held busy while dirty read responses keep pushing write-back
// entries.  The write-back queue must never overflow and no dirty line may be
// dropped: the adapter stalls its bank request instead.
module tb_wb_guard;
  import tile_pkg::*;

  logic clk = 0;
  always #5 clk = ~clk;
  logic rst_n = 0;

  logic                    dir_req_valid, dir_req_is_write, dir_req_dirty;
  logic [ADDR_W-1:0]      dir_req_addr;
  logic [LINE_BITS-1:0]   dir_req_wdata;
  logic [LINE_BITS/8-1:0] dir_req_wstrb;
  logic                    dir_rsp_valid, dir_rsp_ready, dir_rsp_is_write;
  logic [LINE_BITS-1:0]   dir_rsp_rdata;
  logic [LINE_BITS/8-1:0] dir_rsp_rstrb;
  logic                    dir_rsp_rlast;
  logic                    rem_req_valid, rem_req_we, rem_req_dirty, rem_req_ready;
  logic [ADDR_W-1:0]      rem_req_addr;
  logic [LINE_BITS-1:0]   rem_req_wdata;
  logic                    rem_resp_valid, rem_resp_hit, rem_resp_dirty;
  logic [LINE_BITS-1:0]   rem_resp_data;
  logic                    tap_req_valid, tap_req_we, tap_req_dirty, tap_req_ready;
  logic [ADDR_W-1:0]      tap_req_addr;
  logic [LINE_BITS-1:0]   tap_req_wdata;
  logic                    victim_valid, victim_dirty;
  logic [L2_ADDR_TAG_W-1:0] victim_tag;
  logic [ADDR_W-1:0]      victim_addr;
  logic [LINE_BITS-1:0]   victim_data;
  logic                    mem_rd, mem_wr, mem_ready;
  logic [ADDR_W-1:0]      mem_addr;
  logic [LINE_BITS-1:0]   mem_wdata, mem_rdata;
  logic                    ovf;

  l2_mem_adapter dut (
    .clk(clk), .rst_n(rst_n),
    .dir_req_valid(dir_req_valid), .dir_req_is_write(dir_req_is_write),
    .dir_req_dirty(dir_req_dirty), .dir_req_addr(dir_req_addr),
    .dir_req_wdata(dir_req_wdata), .dir_req_wstrb(dir_req_wstrb),
    .dir_rsp_valid(dir_rsp_valid), .dir_rsp_ready(dir_rsp_ready),
    .dir_rsp_is_write(dir_rsp_is_write), .dir_rsp_rdata(dir_rsp_rdata),
    .dir_rsp_rstrb(dir_rsp_rstrb), .dir_rsp_rlast(dir_rsp_rlast),
    .rem_req_valid(rem_req_valid), .rem_req_addr(rem_req_addr),
    .rem_req_we(rem_req_we), .rem_req_dirty(rem_req_dirty),
    .rem_req_wdata(rem_req_wdata), .rem_req_ready(rem_req_ready),
    .rem_resp_valid(rem_resp_valid), .rem_resp_hit(rem_resp_hit),
    .rem_resp_data(rem_resp_data), .rem_resp_dirty(rem_resp_dirty),
    .tap_req_valid(tap_req_valid), .tap_req_addr(tap_req_addr),
    .tap_req_we(tap_req_we), .tap_req_dirty(tap_req_dirty),
    .tap_req_wdata(tap_req_wdata), .tap_req_ready(tap_req_ready),
    .victim_valid(victim_valid), .victim_dirty(victim_dirty),
    .victim_tag(victim_tag), .victim_addr(victim_addr), .victim_data(victim_data),
    .mem_rd(mem_rd), .mem_wr(mem_wr), .mem_addr(mem_addr),
    .mem_wdata(mem_wdata), .mem_rdata(mem_rdata), .mem_ready(mem_ready),
    .ovf(ovf)
  );

  assign mem_ready  = 1'b0;      // memory held busy
  assign mem_rdata  = '0;
  assign dir_rsp_ready = 1'b1;
  assign tap_req_ready = 1'b0;
  assign rem_req_ready = 1'b1;
  assign victim_valid  = 1'b0;
  assign victim_dirty  = 1'b0;
  assign victim_tag    = '0;
  assign victim_addr   = '0;
  assign victim_data   = '0;

  // Fake L2 bank: every accepted request returns a dirty read hit one cycle later.
  logic resp_q;
  always_ff @(posedge clk) begin
    if (!rst_n) resp_q <= 1'b0;
    else        resp_q <= rem_req_valid && rem_req_ready;
  end
  assign rem_resp_valid = resp_q;
  assign rem_resp_hit   = 1'b1;
  assign rem_resp_dirty = 1'b1;
  assign rem_resp_data  = 512'hD1D1_D1D1_D1D1_D1D1;

  int pushes = 0;
  always @(posedge clk) begin
    if (dir_req_valid) pushes++;
  end

  initial begin
    dir_req_valid = 0; dir_req_is_write = 0; dir_req_dirty = 0;
    dir_req_addr = '0; dir_req_wdata = '0; dir_req_wstrb = '0;
    repeat (3) @(posedge clk);
    rst_n = 1;

    // 8 read requests, all hitting dirty lines in the bank
    for (int i = 0; i < 8; i++) begin
      @(negedge clk);
      dir_req_valid    = 1'b1;
      dir_req_is_write = 1'b0;
      dir_req_addr     = 32'(i * 64);
      dir_req_wdata    = '0;
    end
    @(negedge clk);
    dir_req_valid = 1'b0;

    repeat (200) @(negedge clk);
    if (ovf) begin
      $display("[FAIL] write-back queue overflowed: a dirty line was dropped");
      $fatal(1);
    end
    $display("[PASS] no write-back overflow with memory busy (accepted dir requests: %0d)", pushes);
    $display("WB_GUARD PASSED");
    $finish;
  end
endmodule
