`timescale 1ns/1ps
// single_tile/rtl/single_tile_top.sv — Standalone ZedBoard XC7Z020 Hardware Top for 1x1 Tile
// Fits comfortably inside XC7Z020 slice/BRAM budget (~18-24k LUTs, 30 RAMB36E1 = 21.4% BRAM)
// while exercising full CORE -> L1 MESI -> IntraTileMux -> Directory -> L2 -> fpga_mem flow.
`ifndef SINGLE_TILE_TOP_SV
`define SINGLE_TILE_TOP_SV

module single_tile_top import tile_pkg::*; #(
  parameter int   MEM_LINES = 256,
  parameter logic DMA_EN    = 1'b0
) (
  input  logic       clk_100mhz,
  input  logic       reset_btn, // ZedBoard BTNC (P16), active-HIGH
  output logic [3:0] led        // {CFG_OK, FAULT, SELF_TEST_PASS, HEARTBEAT}
);

  logic rst_n;

  reset_sync #(.ACTIVE_HIGH(1'b1)) u_rst_sync (
    .clk     (clk_100mhz),
    .rst_ext (reset_btn),
    .rst_n   (rst_n)
  );

  wire dma_config_error = DMA_EN;

  logic [TILE_COUNT-1:0]                core_req_valid;
  logic [TILE_COUNT-1:0]                core_req_ready;
  logic [TILE_COUNT-1:0][1:0]           core_req_type;
  logic [TILE_COUNT-1:0]                core_req_is_write;
  logic [TILE_COUNT-1:0][ADDR_W-1:0]    core_req_addr;
  logic [TILE_COUNT-1:0][LINE_BITS-1:0] core_req_wdata;
  logic [TILE_COUNT-1:0]                core_evict_valid;
  logic [TILE_COUNT-1:0]                core_rsp_valid;
  logic [TILE_COUNT-1:0][LINE_BITS-1:0] core_rsp_rdata;
  logic [TILE_COUNT-1:0]                core_rsp_hit;
  logic [TILE_COUNT-1:0]                core_rsp_ack;

  logic [TILE_COUNT-1:0]                mem_rd;
  logic [TILE_COUNT-1:0]                mem_wr;
  logic [TILE_COUNT-1:0][ADDR_W-1:0]    mem_addr;
  logic [TILE_COUNT-1:0][LINE_BITS-1:0] mem_wdata;
  logic [TILE_COUNT-1:0][LINE_BITS-1:0] mem_rdata;
  logic [TILE_COUNT-1:0]                mem_ready;

  logic [TILE_COUNT-1:0][NUM_VCS-1:0]   ovf_l1, ovf_dir, ovf_nic, len_mismatch;
  logic [TILE_COUNT-1:0]                rx_oflow, nic_len_mismatch, nic_vc_mismatch;
  logic [TILE_COUNT-1:0][3:0]           mesi_state;
  logic [TILE_COUNT-1:0][2:0]           dir_state;
  logic [TILE_COUNT-1:0][TILE_ID_W-1:0] dir_owner;
  logic [TILE_COUNT-1:0][TILE_COUNT-1:0] dir_sharers;
  logic [TILE_COUNT-1:0]                dir_valid;

  logic [2:0]  demo_state;
  logic        demo_done, demo_fail, chk_data, chk_miss;
  core_req_e   c_req_type;
  logic [63:0] core_req_wword;

  core_proc #(
    .TILE_ID        (1'b0),
    .SELF_TEST      (1'b1),
    .TIMEOUT_CYCLES (512)
  ) u_core (
    .clk             (clk_100mhz),
    .rst_n           (rst_n),
    .ext_req_valid   (1'b0),
    .ext_req_type    (CORE_LOAD),
    .ext_req_addr    ('0),
    .ext_req_wdata   ('0),
    .ext_req_wline   ('0),
    .ext_evict_valid (1'b0),
    .req_valid       (core_req_valid[0]),
    .req_ready       (core_req_ready[0]),
    .req_type        (c_req_type),
    .req_is_write    (core_req_is_write[0]),
    .req_addr        (core_req_addr[0]),
    .req_wdata       (core_req_wword),
    .req_wline       (core_req_wdata[0]),
    .evict_valid     (core_evict_valid[0]),
    .rsp_valid       (core_rsp_valid[0]),
    .rsp_rdata       (core_rsp_rdata[0][63:0]),
    .rsp_line        (core_rsp_rdata[0]),
    .rsp_hit         (core_rsp_hit[0]),
    .rsp_ack         (core_rsp_ack[0]),
    .demo_state_o    (demo_state),
    .demo_done       (demo_done),
    .demo_fail       (demo_fail),
    .chk_data        (chk_data),
    .chk_miss        (chk_miss)
  );
  assign core_req_type[0] = c_req_type;

  single_tile_sys #(.DMA_EN(DMA_EN)) u_sys (
    .clk               (clk_100mhz),
    .rst_n             (rst_n),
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
    .mem_rd            (mem_rd),
    .mem_wr            (mem_wr),
    .mem_addr          (mem_addr),
    .mem_wdata         (mem_wdata),
    .mem_rdata         (mem_rdata),
    .mem_ready         (mem_ready),
    .ovf_l1            (ovf_l1),
    .ovf_dir           (ovf_dir),
    .ovf_nic           (ovf_nic),
    .len_mismatch      (len_mismatch),
    .rx_oflow          (rx_oflow),
    .nic_len_mismatch  (nic_len_mismatch),
    .nic_vc_mismatch   (nic_vc_mismatch),
    .mesi_state        (mesi_state),
    .dir_state         (dir_state),
    .dir_owner         (dir_owner),
    .dir_sharers       (dir_sharers),
    .dir_valid         (dir_valid)
  );

  fpga_mem #(.MEM_LINES(MEM_LINES)) u_mem (
    .clk       (clk_100mhz),
    .rst_n     (rst_n),
    .mem_rd    (mem_rd[0]),
    .mem_wr    (mem_wr[0]),
    .mem_addr  (mem_addr[0]),
    .mem_wdata (mem_wdata[0]),
    .mem_rdata (mem_rdata[0]),
    .mem_ready (mem_ready[0])
  );

  logic [25:0] hb_cnt;
  logic        sys_healthy;

  always_ff @(posedge clk_100mhz or negedge rst_n) begin
    if (!rst_n) hb_cnt <= '0;
    else        hb_cnt <= hb_cnt + 26'd1;
  end

  assign sys_healthy = ~(|{ovf_l1, ovf_dir, ovf_nic, len_mismatch, rx_oflow,
                           nic_len_mismatch, nic_vc_mismatch});

  assign led = {~dma_config_error,
                demo_fail | ~sys_healthy,
                demo_done & chk_data & chk_miss & ~demo_fail,
                hb_cnt[25]};

  wire _unused_ok = &{1'b0, demo_state, core_req_wword, mesi_state, dir_state, dir_owner,
                      dir_sharers, dir_valid, 1'b0};
endmodule

`endif
