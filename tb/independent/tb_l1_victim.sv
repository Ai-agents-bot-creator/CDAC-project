`timescale 1ns/1ps
// tb_l1_victim.sv - unit testbench for l1_mesi_ctrl.
// Fills one L1 set with four M lines, then starts a fifth miss whose PLRU
// victim is dirty (deferred eviction).  An INV for that victim must make the
// L1 re-issue the deferred miss instead of waiting forever for a PUTACK.
module tb_l1_victim;
  import tile_pkg::*;

  logic clk = 0;
  always #5 clk = ~clk;
  logic rst_n = 0;

  logic                  core_req_valid, core_req_ready;
  core_req_e             core_req_type;
  logic                  core_req_is_write;
  logic [ADDR_W-1:0]     core_req_addr;
  logic [LINE_BITS-1:0]  core_req_wdata;
  logic                  core_evict_valid;
  logic                  core_rsp_valid;
  logic [LINE_BITS-1:0]  core_rsp_rdata;
  logic                  core_rsp_hit, core_rsp_ack;
  logic                  bank_req_valid, bank_req_is_write;
  logic [ADDR_W-1:0]     bank_req_addr;
  logic [LINE_BITS-1:0]  bank_req_wdata;
  logic [LINE_BITS/8-1:0] bank_req_wstrb;
  bank_src_e             bank_req_source;
  logic                  noc_req_valid, noc_req_ready;
  logic [FLIT_W-1:0]     noc_req_flit;
  logic                  noc_rsp_valid, noc_rsp_ready;
  logic [FLIT_W-1:0]     noc_rsp_flit;
  logic                  rx_oflow_o, abort_o;

  l1_mesi_ctrl dut (
    .clk(clk), .rst_n(rst_n), .tile_id(2'd0),
    .core_req_valid(core_req_valid), .core_req_ready(core_req_ready),
    .core_req_type(core_req_type), .core_req_is_write(core_req_is_write),
    .core_req_addr(core_req_addr), .core_req_wdata(core_req_wdata),
    .core_evict_valid(core_evict_valid),
    .core_rsp_valid(core_rsp_valid), .core_rsp_rdata(core_rsp_rdata),
    .core_rsp_hit(core_rsp_hit), .core_rsp_ack(core_rsp_ack),
    .bank_req_valid(), .bank_req_is_write(), .bank_req_addr(), .bank_req_wdata(),
    .bank_req_wstrb(), .bank_req_source(),
    .bank_rsp_valid(1'b0), .bank_rsp_rdata('0), .bank_rsp_rstrb('0), .bank_rsp_rlast(1'b0),
    .noc_req_valid(noc_req_valid), .noc_req_flit(noc_req_flit), .noc_req_ready(noc_req_ready),
    .noc_rsp_valid(noc_rsp_valid), .noc_rsp_flit(noc_rsp_flit), .noc_rsp_ready(noc_rsp_ready),
    .mesi_state(), .line_addr(), .line_data(), .vic_valid_o(), .vic_state_o(),
    .vic_addr_o(), .rx_oflow_o(rx_oflow_o), .tx_oflow_o(), .dispatch_o(), .rx_msg_o(), .abort_o(abort_o)
  );

  assign noc_req_ready = 1'b1;

  // ---------------- message capture on the L1 request port ----------------
  typedef struct { msg_type_t m; logic [31:0] addr; } sent_t;
  sent_t sentq [$];
  always @(posedge clk) begin
    if (noc_req_valid && noc_req_flit[HDR_HEAD]) begin
      sent_t item;
      item.m    = decode_msg(noc_req_flit[HDR_MSG_HI:HDR_MSG_LO]);
      item.addr = noc_req_flit[HDR_ADDR_HI:HDR_ADDR_LO];
      sentq.push_back(item);
    end
  end

  // ---------------- inject a DATA packet into the L1 response port ----------------
  task automatic inject_data(input logic [31:0] a, input logic excl);
    @(negedge clk);
    noc_rsp_valid = 1'b1;
    noc_rsp_flit  = '0;
    noc_rsp_flit[HDR_DEST_HI:HDR_DEST_LO] = 8'd0;
    noc_rsp_flit[HDR_MSG_HI:HDR_MSG_LO]   = MSG_DATA;
    noc_rsp_flit[HDR_VC_HI:HDR_VC_LO]     = VC_RESP;
    noc_rsp_flit[HDR_HEAD]               = 1'b1;
    noc_rsp_flit[HDR_WE]                 = 1'b0;
    noc_rsp_flit[HDR_EXCL]               = excl;
    noc_rsp_flit[HDR_LEN_HI:HDR_LEN_LO]  = 6'd9;
    noc_rsp_flit[HDR_ADDR_HI:HDR_ADDR_LO] = a;
    while (!noc_rsp_ready) @(negedge clk);
    @(negedge clk);
    for (int i = 0; i < 8; i++) begin
      noc_rsp_flit = 64'h1111_0000_0000_0000 | 64'(i);
      while (!noc_rsp_ready) @(negedge clk);
      @(negedge clk);
    end
    noc_rsp_valid = 1'b0;
    noc_rsp_flit  = '0;
  endtask

  // ---------------- inject a control packet (INV / PUTACK / ...) ----------------
  task automatic inject_ctrl(input msg_type_t m, input logic [31:0] a);
    @(negedge clk);
    noc_rsp_valid = 1'b1;
    noc_rsp_flit  = '0;
    noc_rsp_flit[HDR_DEST_HI:HDR_DEST_LO] = 8'd0;
    noc_rsp_flit[HDR_MSG_HI:HDR_MSG_LO]   = m;
    noc_rsp_flit[HDR_VC_HI:HDR_VC_LO]     = msg_to_vc(m);
    noc_rsp_flit[HDR_HEAD]               = 1'b1;
    noc_rsp_flit[HDR_TAIL]               = 1'b1;
    noc_rsp_flit[HDR_LEN_HI:HDR_LEN_LO]  = 6'd1;
    noc_rsp_flit[HDR_ADDR_HI:HDR_ADDR_LO] = a;
    while (!noc_rsp_ready) @(negedge clk);
    @(negedge clk);
    noc_rsp_valid = 1'b0;
    noc_rsp_flit  = '0;
  endtask

  // ---------------- one core store, completed from the L1 side ----------------
  task automatic store_fill(input logic [31:0] a);
    int g;
    // issue the store
    @(negedge clk);
    core_req_valid    = 1'b1;
    core_req_type     = CORE_STORE;
    core_req_is_write = 1'b1;
    core_req_addr     = a;
    core_req_wdata    = {8{64'hCAFE_0000_0000_0000}};
    @(negedge clk);
    core_req_valid = 1'b0;
    // wait for GETM on the NoC request port
    g = 0;
    while (sentq.size() == 0 && g < 200) begin @(negedge clk); g++; end
    if (sentq.size() == 0 || sentq[0].m != MSG_GETM) $fatal(1, "no GETM for %08h", a);
    sentq.pop_front();
    // deliver DATA (exclusive) and consume the UNBLOCK that follows
    inject_data(a, 1'b1);
    g = 0;
    while ((sentq.size() == 0 || sentq[0].m != MSG_UNBLOCK) && g < 200) begin @(negedge clk); g++; end
    if (sentq.size() > 0 && sentq[0].m == MSG_UNBLOCK) sentq.pop_front();
    repeat (2) @(negedge clk);
  endtask

  int fails = 0;
  task automatic check(input string name, input bit ok);
    if (!ok) begin fails++; $display("[FAIL] %s", name); end
    else $display("[PASS] %s", name);
  endtask

  initial begin
    core_req_valid = 0; core_req_type = CORE_LOAD; core_req_is_write = 0;
    core_req_addr = '0; core_req_wdata = '0; core_evict_valid = 0;
    noc_rsp_valid = 0; noc_rsp_flit = '0;
    repeat (3) @(posedge clk);
    rst_n = 1;

    // four M lines in L1 set 0
    store_fill(32'h0000_0000);
    store_fill(32'h0000_0100);
    store_fill(32'h0000_0200);
    store_fill(32'h0000_0300);

    // fifth miss: the PLRU victim (way 0, addr 0) is dirty -> deferred
    @(negedge clk);
    core_req_valid    = 1'b1;
    core_req_type     = CORE_LOAD;
    core_req_is_write = 1'b0;
    core_req_addr     = 32'h0000_0400;
    @(negedge clk);
    core_req_valid = 1'b0;
    begin
      int g;
      g = 0;
      while ((sentq.size() == 0 || sentq[0].m != MSG_PUTM) && g < 200) begin @(negedge clk); g++; end
      check("conflict victim released with PUTM", sentq.size() > 0 && sentq[0].m == MSG_PUTM);
      if (sentq.size() > 0) sentq.pop_front();
    end

    // INV for the victim: the deferred GETS must be re-issued
    inject_ctrl(MSG_INV, 32'h0000_0000);
    begin
      int g;
      bit got;
      got = 0;
      g = 0;
      while (!got && g < 300) begin
        @(negedge clk); g++;
        foreach (sentq[i]) if (sentq[i].m == MSG_GETS && sentq[i].addr == 32'h0000_0400) got = 1;
      end
      check("deferred miss re-issued after INV on the victim", got);
    end

    // Deliver DATA to finish the fifth miss cleanly
    inject_data(32'h0000_0400, 1'b0);
    repeat (8) @(negedge clk);

    // T2: RX backpressure (noc_rsp_ready) must drop low when rx_pending is stalled
    // and never set rx_oflow_o if a new packet is presented while stalled.
    force dut.tx_cnt  = 3'd4;
    force dut.tx_busy = 1'b0;
    inject_ctrl(MSG_INV, 32'h0000_0100); // sends PUTM+INVACK -> stalls on tx_cnt==4
    @(negedge clk);
    check("noc_rsp_ready deasserts while rx_pending awaits dispatch", noc_rsp_ready == 1'b0);

    // T3: CORE_FLUSH presented while rx_pending == 1 (core_req_ready == 0) must NOT
    // execute prematurely or starve rx_pending; must complete only after ready returns.
    core_req_valid    = 1'b1;
    core_req_type     = CORE_FLUSH;
    core_req_is_write = 1'b0;
    core_req_addr     = 32'h0000_0400;
    repeat (3) begin
      @(posedge clk);
      if (core_rsp_valid) begin fails++; $display("[FAIL] CORE_FLUSH responded while core_req_ready==0"); end
    end
    check("CORE_FLUSH stalled cleanly while core_req_ready==0", (core_req_ready == 1'b0) && (dut.rx_pending == 1'b1));
    release dut.tx_cnt;
    release dut.tx_busy;
    begin
      int g;
      g = 0;
      while (!core_rsp_valid && g < 200) begin @(negedge clk); g++; end
      check("rx_pending dispatched and CORE_FLUSH completed cleanly with no rx_oflow",
            core_rsp_valid && !rx_oflow_o);
      @(negedge clk);
      core_req_valid = 1'b0;
    end

    // T4: Core hit/miss must not execute when tx_free < 2 (core_req_ready == 0)
    force dut.tx_cnt  = 3'd3; // tx_free == 1 -> core_req_ready == 0
    force dut.tx_busy = 1'b0;
    @(negedge clk);
    core_req_valid    = 1'b1;
    core_req_type     = CORE_LOAD;
    core_req_is_write = 1'b0;
    core_req_addr     = 32'h0000_0200; // hit in L1_M!
    repeat (3) @(posedge clk);
    check("Core hit held off when tx_free==1 (core_req_ready==0)",
          (core_req_ready == 1'b0) && (core_rsp_valid == 1'b0));
    release dut.tx_cnt;
    release dut.tx_busy;
    begin
      int g;
      g = 0;
      while (!core_rsp_valid && g < 200) begin @(negedge clk); g++; end
      check("Core hit completed once core_req_ready restored", core_rsp_valid && core_rsp_hit);
      @(negedge clk);
      core_req_valid = 1'b0;
    end
    begin
      int drain_g;
      drain_g = 0;
      while ((dut.tx_cnt != 0 || dut.tx_busy) && drain_g < 100) begin @(negedge clk); drain_g++; end
    end

    // T5: CORE_FLUSH on an uncached address must immediately ack as a no-op
    // with ZERO NoC messages and without touching resident dirty ways.
    sentq.delete();
    repeat (3) @(negedge clk);
    core_req_valid    = 1'b1;
    core_req_type     = CORE_FLUSH;
    core_req_is_write = 1'b0;
    core_req_addr     = 32'h0000_9000; // uncached
    begin
      int g;
      g = 0;
      while (!core_rsp_valid && g < 50) begin @(negedge clk); g++; end
      check("T5 CORE_FLUSH uncached acks immediately without NoC traffic",
            core_rsp_valid && core_rsp_ack && !core_rsp_hit && (sentq.size() == 0));
      if (!(core_rsp_valid && core_rsp_ack && !core_rsp_hit && (sentq.size() == 0)))
        $display("  T5 diag: rsp_v=%b rsp_ack=%b rsp_hit=%b sentq=%0d first_m=%0d first_a=%08h cur_st=%0d ready=%b",
                 core_rsp_valid, core_rsp_ack, core_rsp_hit, sentq.size(),
                 sentq.size() > 0 ? sentq[0].m : MSG_RSVD0,
                 sentq.size() > 0 ? sentq[0].addr : 32'h0,
                 dut.state, core_req_ready);
      @(negedge clk);
      core_req_valid = 1'b0;
    end

    // T6: CORE_FLUSH targeting a DIFFERENT dirty way (0x0300) than the most
    // recently hit active way (0x0200) must flush 0x0300, wait for PUTACK,
    // and leave 0x0200 cached & hit-ready.
    sentq.delete();
    repeat (3) @(negedge clk);
    core_req_valid    = 1'b1;
    core_req_type     = CORE_FLUSH;
    core_req_is_write = 1'b0;
    core_req_addr     = 32'h0000_0300;
    begin
      int g;
      bit got_putm;
      @(negedge clk);
      core_req_valid = 1'b0;
      g = 0; got_putm = 0;
      while (!got_putm && g < 100) begin
        @(negedge clk); g++;
        foreach (sentq[i]) if (sentq[i].m == MSG_PUTM && sentq[i].addr == 32'h0000_0300) got_putm = 1;
      end
      check("T6a CORE_FLUSH emits PUTM for exact target way (0x0300)", got_putm);
      inject_ctrl(MSG_PUTACK, 32'h0000_0300);
      g = 0;
      while (!core_rsp_valid && g < 100) begin @(negedge clk); g++; end
      check("T6b CORE_FLUSH acks on PUTACK", core_rsp_valid && core_rsp_ack);
      // Verify 0x0200 is still resident and hits immediately
      @(negedge clk);
      core_req_valid    = 1'b1;
      core_req_type     = CORE_LOAD;
      core_req_is_write = 1'b0;
      core_req_addr     = 32'h0000_0200;
      g = 0;
      while (!core_rsp_valid && g < 50) begin @(negedge clk); g++; end
      check("T6c Inactive dirty way (0x0200) remained cached after flushing 0x0300",
            core_rsp_valid && core_rsp_hit && core_rsp_ack);
      @(negedge clk);
      core_req_valid = 1'b0;
    end

    // T7: L1_SM_D upgrade + concurrent MSG_INV race must NOT trigger abort_o;
    // L1 drops to S->I while waiting and completes upgrade cleanly on DATA(excl=1).
    sentq.delete();
    repeat (3) @(negedge clk);
    // Step 1: get 0x0500 in L1_S via LOAD
    core_req_valid    = 1'b1;
    core_req_type     = CORE_LOAD;
    core_req_is_write = 1'b0;
    core_req_addr     = 32'h0000_0500;
    @(negedge clk);
    core_req_valid = 1'b0;
    begin
      int g;
      g = 0;
      while ((sentq.size() == 0 || sentq[0].m != MSG_GETS) && g < 100) begin @(negedge clk); g++; end
      if (sentq.size() > 0) sentq.pop_front();
      inject_data(32'h0000_0500, 1'b0); // shared
      g = 0;
      while ((sentq.size() == 0 || sentq[0].m != MSG_UNBLOCK) && g < 100) begin @(negedge clk); g++; end
      if (sentq.size() > 0) sentq.pop_front();
    end
    repeat (3) @(negedge clk);
    // Step 2: start STORE -> L1_SM_D
    core_req_valid    = 1'b1;
    core_req_type     = CORE_STORE;
    core_req_is_write = 1'b1;
    core_req_addr     = 32'h0000_0500;
    core_req_wdata    = {8{64'hFACE_B00C_1234_5678}};
    @(negedge clk);
    core_req_valid = 1'b0;
    begin
      int g;
      g = 0;
      while ((sentq.size() == 0 || sentq[0].m != MSG_GETM) && g < 100) begin @(negedge clk); g++; end
      if (sentq.size() > 0) sentq.pop_front();
      // Step 3: race INV while L1 is in L1_SM_D
      inject_ctrl(MSG_INV, 32'h0000_0500);
      repeat (6) @(negedge clk);
      check("T7a L1_SM_D + INV race sends INVACK with abort_o==0",
            !abort_o && (sentq.size() > 0) && (sentq[0].m == MSG_INVACK));
      if (sentq.size() > 0) sentq.pop_front();
      // Step 4: deliver DATA(excl=1) and finish store
      inject_data(32'h0000_0500, 1'b1);
      g = 0;
      while (!core_rsp_valid && g < 100) begin @(negedge clk); g++; end
      check("T7b L1_SM_D completes store cleanly after INV race", core_rsp_valid && core_rsp_ack && !abort_o);
    end

    // T8: FWD_GETM targeting a deferred dirty victim (evict_pend==1, vic_state==L1_M)
    // must reply with DATAFWD(we=1) and keep waiting for PUTACK before re-issuing miss.
    rst_n = 0;
    core_req_valid = 0; noc_rsp_valid = 0; noc_rsp_flit = '0;
    repeat (4) @(negedge clk);
    rst_n = 1;
    repeat (3) @(negedge clk);
    sentq.delete();
    store_fill(32'h0000_1000);
    store_fill(32'h0000_1100);
    store_fill(32'h0000_1200);
    store_fill(32'h0000_1300);
    // Fifth miss triggers deferred dirty eviction of way 0 (0x0000_1000)
    @(negedge clk);
    core_req_valid    = 1'b1;
    core_req_type     = CORE_LOAD;
    core_req_is_write = 1'b0;
    core_req_addr     = 32'h0000_1400;
    @(negedge clk);
    core_req_valid = 1'b0;
    begin
      int g;
      bit got_putm, got_dfw, got_gets_early, got_gets_after;
      g = 0; got_putm = 0;
      while (!got_putm && g < 200) begin
        @(negedge clk); g++;
        foreach (sentq[i]) if (sentq[i].m == MSG_PUTM && sentq[i].addr == 32'h0000_1000) got_putm = 1;
      end
      sentq.delete();
      inject_ctrl(MSG_FWD_GETM, 32'h0000_1000);
      g = 0; got_dfw = 0; got_gets_early = 0;
      while (!got_dfw && g < 100) begin
        @(negedge clk); g++;
        foreach (sentq[i]) begin
          if (sentq[i].m == MSG_DATAFWD && sentq[i].addr == 32'h0000_1000) got_dfw = 1;
          if (sentq[i].m == MSG_GETS    && sentq[i].addr == 32'h0000_1400) got_gets_early = 1;
        end
      end
      repeat (6) @(negedge clk);
      foreach (sentq[i]) if (sentq[i].m == MSG_GETS && sentq[i].addr == 32'h0000_1400) got_gets_after = 1;
      check("T8a FWD_GETM during deferred L1_M victim sends DATAFWD and still awaits PUTACK",
            got_putm && got_dfw && !got_gets_early && !got_gets_after && !abort_o);
      inject_ctrl(MSG_PUTACK, 32'h0000_1000);
      g = 0; got_gets_after = 0;
      while (!got_gets_after && g < 100) begin
        @(negedge clk); g++;
        foreach (sentq[i]) if (sentq[i].m == MSG_GETS && sentq[i].addr == 32'h0000_1400) got_gets_after = 1;
      end
      check("T8b Deferred GETS re-issues cleanly once PUTACK arrives", got_gets_after && !abort_o);
      inject_data(32'h0000_1400, 1'b0);
      repeat (8) @(negedge clk);
    end

    $display("L1_VICTIM %s (%0d failures)", fails == 0 ? "PASSED" : "FAILED", fails);
    if (fails != 0) $fatal(1);
    $finish;
  end
endmodule
