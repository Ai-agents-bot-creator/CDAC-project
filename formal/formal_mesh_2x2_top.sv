`timescale 1ns/1ps
// formal_mesh_2x2_top.sv — Top-level formal harness binding mesh_top + 4x fpga_mem + l1_dir_2x2_props
`ifndef FORMAL_MESH_2X2_TOP_SV
`define FORMAL_MESH_2X2_TOP_SV

module formal_mesh_2x2_top import tile_pkg::*; (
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
  logic [TILE_COUNT-1:0][NUM_VCS-1:0][CREDIT_W-1:0] nic_credit;
  logic [TILE_COUNT-1:0][NUM_PORTS-1:0][NUM_VCS-1:0][CREDIT_W-1:0] router_credit;
  logic [TILE_COUNT-1:0][3:0]            mesi_state;
  logic [TILE_COUNT-1:0][2:0]            dir_state;
  logic [TILE_COUNT-1:0][TILE_ID_W-1:0]  dir_owner;
  logic [TILE_COUNT-1:0][TILE_COUNT-1:0] dir_sharers;
  logic [TILE_COUNT-1:0]                 dir_valid;
  logic [TILE_COUNT-1:0][3:0][NUM_VCS-1:0] mesh_in_credit_ret;

  mesh_top #(.DMA_EN(1'b0)) u_dut (
    .clk                (clk),
    .rst_n              (rst_n),
    .core_req_valid     (core_req_valid),
    .core_req_ready     (core_req_ready),
    .core_req_type      (core_req_type),
    .core_req_is_write  (core_req_is_write),
    .core_req_addr      (core_req_addr),
    .core_req_wdata     (core_req_wdata),
    .core_evict_valid   (core_evict_valid),
    .core_rsp_valid     (core_rsp_valid),
    .core_rsp_rdata     (core_rsp_rdata),
    .core_rsp_hit       (core_rsp_hit),
    .core_rsp_ack       (core_rsp_ack),
    .mem_rd             (mem_rd),
    .mem_wr             (mem_wr),
    .mem_addr           (mem_addr),
    .mem_wdata          (mem_wdata),
    .mem_rdata          (mem_rdata),
    .mem_ready          (mem_ready),
    .ovf_l1             (ovf_l1),
    .ovf_dir            (ovf_dir),
    .ovf_nic            (ovf_nic),
    .len_mismatch       (len_mismatch),
    .rx_oflow           (rx_oflow),
    .nic_len_mismatch   (nic_len_mismatch),
    .nic_vc_mismatch    (nic_vc_mismatch),
    .nic_credit         (nic_credit),
    .router_credit      (router_credit),
    .mesi_state         (mesi_state),
    .dir_state          (dir_state),
    .dir_owner          (dir_owner),
    .dir_sharers        (dir_sharers),
    .dir_valid          (dir_valid),
    .mesh_in_credit_ret (mesh_in_credit_ret)
  );

  for (genvar gt = 0; gt < TILE_COUNT; gt++) begin : g_mem
    fpga_mem #(.MEM_LINES(256)) u_mem (
      .clk       (clk),
      .rst_n     (rst_n),
      .mem_rd    (mem_rd[gt]),
      .mem_wr    (mem_wr[gt]),
      .mem_addr  (mem_addr[gt]),
      .mem_wdata (mem_wdata[gt]),
      .mem_rdata (mem_rdata[gt]),
      .mem_ready (mem_ready[gt])
    );
  end

  l1_dir_2x2_props u_props (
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

  always @(*) begin
    assume (rst_n == f_init_done);
  end

  for (genvar t = 0; t < TILE_COUNT; t++) begin : g_assume_tile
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
      end else if (core_req_valid[t] && !core_req_ready[t]) begin
        f_req_hold       <= 1'b1;
        f_req_type_q     <= core_req_type[t];
        f_req_is_write_q <= core_req_is_write[t];
        f_req_addr_q     <= core_req_addr[t];
        f_req_wdata_q    <= core_req_wdata[t];
      end else begin
        f_req_hold       <= 1'b0;
      end
    end

    always @(*) begin
      assume (core_req_type[t] != CORE_RSVD);
      assume (core_evict_valid[t] == 1'b0);
      if (!core_req_valid[t]) begin
        assume (core_req_type[t] == CORE_LOAD);
        assume (core_req_is_write[t] == 1'b0);
      end else begin
        assume (core_req_is_write[t] == (core_req_type[t] == CORE_STORE));
      end
      if (f_init_done && rst_n && f_req_hold) begin
        assume (core_req_valid[t]    == 1'b1);
        assume (core_req_type[t]     == f_req_type_q);
        assume (core_req_is_write[t] == f_req_is_write_q);
        assume (core_req_addr[t]     == f_req_addr_q);
        assume (core_req_wdata[t]    == f_req_wdata_q);
      end
    end
  end
`endif

  wire _unused_ok = &{1'b0, core_rsp_rdata, nic_credit, router_credit,
                      dir_owner, dir_sharers, mesh_in_credit_ret, 1'b0};
endmodule

`endif
