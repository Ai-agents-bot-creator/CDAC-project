`timescale 1ns/1ps
// single_tile/tb/tb_single_tile_top.sv — ZedBoard Hardware Top bench for 1x1 single_tile_top
module tb_single_tile_top;
  logic       clk_100mhz = 1'b0;
  logic       reset_btn  = 1'b1;
  logic [3:0] led;

  always #5 clk_100mhz = ~clk_100mhz;

  single_tile_top dut (
    .clk_100mhz (clk_100mhz),
    .reset_btn  (reset_btn),
    .led        (led)
  );

  integer fd_top = 0;
  bit pass_seen = 1'b0;

  initial begin
    fd_top = $fopen("matrix_single_tile_top.txt", "w");
    if (fd_top != 0)
      $fwrite(fd_top, "TIME_NS | PHASE | BTNC | LED3_CFG LED2_ERR LED1_PASS LED0_HB\n");

    repeat (6) @(posedge clk_100mhz);
    reset_btn = 1'b0;

    for (int cyc = 0; cyc < 350; cyc++) begin
      @(posedge clk_100mhz);
      if (fd_top != 0)
        $fwrite(fd_top, "%7t | PASS  |   %b  |    %b        %b         %b         %b\n",
                $time, reset_btn, led[3], led[2], led[1], led[0]);
      if (led[1] === 1'b1) begin
        if (led[2] !== 1'b0 || led[3] !== 1'b1)
          $fatal(1, "Unexpected LED error state: led=%04b", led);
        pass_seen = 1'b1;
        break;
      end
    end
    if (!pass_seen) $fatal(1, "Timeout waiting for 1x1 LED1 PASS");
    $display("[PASS] 1x1 ZedBoard Top: Active-HIGH BTNC reset + self-test passed (led=%04b).", led);

    // Negative #1: Wrong reset polarity check
    reset_btn = 1'b1;
    repeat (20) @(posedge clk_100mhz);
    if (led[1] !== 1'b0) $fatal(1, "1x1 Negative Reset Polarity Check failed");
    $display("[FAULT-CAUGHT] 1x1 Negative Reset Polarity: stuck BTNC=1 holds LED1=0.");

    // Negative #2: Runtime fault injection -> LED2 ERR=1
    reset_btn = 1'b0;
    pass_seen = 1'b0;
    for (int cyc = 0; cyc < 350; cyc++) begin
      @(posedge clk_100mhz);
      if (led[1] === 1'b1) begin pass_seen = 1'b1; break; end
    end
    if (!pass_seen) $fatal(1, "1x1 re-boot failed");

    force dut.u_core.chk_data = 1'b0;
    force dut.u_sys.u_cpu_tile.u_mux.len_mismatch_q = 4'b0001;
    @(posedge clk_100mhz);
    #1;
    if (led[2] !== 1'b1 || led[1] !== 1'b0)
      $fatal(1, "1x1 Fault LED check failed (led=%04b)", led);
    $display("[FAULT-CAUGHT] 1x1 Fault Injection triggered LED2=1, LED1=0 (led=%04b).", led);
    release dut.u_core.chk_data;
    release dut.u_sys.u_cpu_tile.u_mux.len_mismatch_q;

    if (fd_top != 0) begin $fclose(fd_top); fd_top = 0; end
    $display("TB_SINGLE_TILE_TOP PASSED.");
    $finish;
  end
endmodule
