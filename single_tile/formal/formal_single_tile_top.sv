`timescale 1ns/1ps
// single_tile/formal/formal_single_tile_top.sv — Formal top binding single_tile_sys + fpga_mem + single_tile_props
`ifndef FORMAL_SINGLE_TILE_TOP_SV
`define FORMAL_SINGLE_TILE_TOP_SV

module formal_single_tile_top import tile_pkg::*; (
  input  logic                                  clk,
  input  logic                                  rst_n,
  input  logic [TILE_COUNT-1:0]                 core_req_valid,
  input  logic [TILE_COUNT-1:0][1:0]            core_req_type,
  input  logic [TILE_COUNT-1:0]                 core_req_is_write,
  input  logic [TILE_COUNT-1:0][ADDR_W-1:0]     core_req_addr,
  input  logic [TILE_COUNT-1:0][LINE_BITS-1:0]  core_req_wdata,
  input  logic [TILE_COUNT-1:0]                 core_evict_valid
);

  logic [TILE_COUNT-1:0]                 core_req_ready;
  logic [TILE_COUNT-1:0]                 core_rsp_valid;
  logic [TILE_COUNT-1:0][LINE_BITS-1:0]  core_rsp_rdata;
  logic [TILE_COUNT-1:0]                 core_rsp_hit;
  logic [TILE_COUNT-1:0]                 core_rsp_ack;

  logic [TILE_COUNT-1:0]                 mem_rd;
  logic [TILE_COUNT-1:0]                 mem_wr;
  logic [TILE_COUNT-1:0][ADDR_W-1:0]     mem_addr;
  logic [TILE_COUNT-1:0][LINE_BITS-1:0]  mem_wdata;
  logic [TILE_COUNT-1:0][LINE_BITS-1:0]  mem_rdata;
  logic [TILE_COUNT-1:0]                 mem_ready;

  logic [TILE_COUNT-1:0][NUM_VCS-1:0]    ovf_l1;
  logic [TILE_COUNT-1:0][NUM_VCS-1:0]    ovf_dir;
  logic [TILE_COUNT-1:0][NUM_VCS-1:0]    ovf_nic;
  logic [TILE_COUNT-1:0][NUM_VCS-1:0]    len_mismatch;
  logic [TILE_COUNT-1:0]                 rx_oflow;
  logic [TILE_COUNT-1:0]                 nic_len_mismatch;
  logic [TILE_COUNT-1:0]                 nic_vc_mismatch;
  logic [TILE_COUNT-1:0][3:0]            mesi_state;
  logic [TILE_COUNT-1:0][2:0]            dir_state;
  logic [TILE_COUNT-1:0][TILE_ID_W-1:0]  dir_owner;
  logic [TILE_COUNT-1:0][TILE_COUNT-1:0] dir_sharers;
  logic [TILE_COUNT-1:0]                 dir_valid;

  single_tile_sys #(.DMA_EN(1'b0)) u_dut (
    .clk              (clk),
    .rst_n            (rst_n),
    .core_req_valid   (core_req_valid),
    .core_req_ready   (core_req_ready),
    .core_req_type    (core_req_type),
    .core_req_is_write(core_req_is_write),
    .core_req_addr    (core_req_addr),
    .core_req_wdata   (core_req_wdata),
    .core_evict_valid (core_evict_valid),
    .core_rsp_valid   (core_rsp_valid),
    .core_rsp_rdata   (core_rsp_rdata),
    .core_rsp_hit     (core_rsp_hit),
    .core_rsp_ack     (core_rsp_ack),
    .mem_rd           (mem_rd),
    .mem_wr           (mem_wr),
    .mem_addr         (mem_addr),
    .mem_wdata        (mem_wdata),
    .mem_rdata        (mem_rdata),
    .mem_ready        (mem_ready),
    .ovf_l1           (ovf_l1),
    .ovf_dir          (ovf_dir),
    .ovf_nic          (ovf_nic),
    .len_mismatch     (len_mismatch),
    .rx_oflow         (rx_oflow),
    .nic_len_mismatch (nic_len_mismatch),
    .nic_vc_mismatch  (nic_vc_mismatch),
    .mesi_state       (mesi_state),
    .dir_state        (dir_state),
    .dir_owner        (dir_owner),
    .dir_sharers      (dir_sharers),
    .dir_valid        (dir_valid)
  );

  fpga_mem #(.MEM_LINES(256)) u_mem (
    .clk       (clk),
    .rst_n     (rst_n),
    .mem_rd    (mem_rd[0]),
    .mem_wr    (mem_wr[0]),
    .mem_addr  (mem_addr[0]),
    .mem_wdata (mem_wdata[0]),
    .mem_rdata (mem_rdata[0]),
    .mem_ready (mem_ready[0])
  );

  single_tile_props u_props (
    .clk              (clk),
    .rst_n            (rst_n),
    .core_req_valid   (core_req_valid),
    .core_req_ready   (core_req_ready),
    .core_rsp_valid   (core_rsp_valid),
    .core_rsp_ack     (core_rsp_ack),
    .core_rsp_hit     (core_rsp_hit),
    .mesi_state       (mesi_state),
    .dir_state        (dir_state),
    .dir_valid        (dir_valid),
    .rx_oflow         (rx_oflow),
    .nic_len_mismatch (nic_len_mismatch),
    .nic_vc_mismatch  (nic_vc_mismatch),
    .ovf_l1           (ovf_l1),
    .ovf_dir          (ovf_dir),
    .ovf_nic          (ovf_nic),
    .len_mismatch     (len_mismatch)
  );

`ifdef FORMAL
  logic f_init_done;
  initial f_init_done = 1'b0;
  always @(posedge clk) f_init_done <= 1'b1;

  logic                 f_req_hold;
  logic [1:0]           f_req_type_q;
  logic                 f_req_is_write_q;
  logic [ADDR_W-1:0]    f_req_addr_q;
  logic [LINE_BITS-1:0] f_req_wdata_q;

  always_ff @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      f_req_hold       <= 1'b0;
      f_req_type_q     <= 2'(CORE_LOAD);
      f_req_is_write_q <= 1'b0;
      f_req_addr_q     <= '0;
      f_req_wdata_q    <= '0;
    end else if (core_req_valid[0] && !core_req_ready[0]) begin
      f_req_hold       <= 1'b1;
      f_req_type_q     <= core_req_type[0];
      f_req_is_write_q <= core_req_is_write[0];
      f_req_addr_q     <= core_req_addr[0];
      f_req_wdata_q    <= core_req_wdata[0];
    end else begin
      f_req_hold       <= 1'b0;
    end
  end

  always @(*) begin
    assume (rst_n == f_init_done);
    assume (core_req_type[0] != CORE_RSVD);
    assume (core_evict_valid[0] == 1'b0);
    if (!core_req_valid[0]) begin
      assume (core_req_type[0] == CORE_LOAD);
      assume (core_req_is_write[0] == 1'b0);
    end else begin
      assume (core_req_is_write[0] == (core_req_type[0] == CORE_STORE));
    end
    if (f_init_done && rst_n && f_req_hold) begin
      assume (core_req_valid[0]    == 1'b1);
      assume (core_req_type[0]     == f_req_type_q);
      assume (core_req_is_write[0] == f_req_is_write_q);
      assume (core_req_addr[0]     == f_req_addr_q);
      assume (core_req_wdata[0]    == f_req_wdata_q);
    end
  end
`endif

  wire _unused_ok = &{1'b0, core_rsp_rdata, dir_owner, dir_sharers, 1'b0};
endmodule

`endif
