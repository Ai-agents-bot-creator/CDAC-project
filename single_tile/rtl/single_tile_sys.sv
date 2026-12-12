`timescale 1ns/1ps
// single_tile/rtl/single_tile_sys.sv — Standalone 1x1 Single-Tile System Wrapper
// Ties external N/S/E/W router mesh links inactive while exposing exact Core-L1 & fpga_mem interfaces.
`ifndef SINGLE_TILE_SYS_SV
`define SINGLE_TILE_SYS_SV

module single_tile_sys import tile_pkg::*; #(
  parameter logic DMA_EN = 1'b0
) (
  input  logic                                    clk,
  input  logic                                    rst_n,
  input  logic [TILE_COUNT-1:0]                   core_req_valid,
  output logic [TILE_COUNT-1:0]                   core_req_ready,
  input  logic [TILE_COUNT-1:0][1:0]              core_req_type,
  input  logic [TILE_COUNT-1:0]                   core_req_is_write,
  input  logic [TILE_COUNT-1:0][ADDR_W-1:0]      core_req_addr,
  input  logic [TILE_COUNT-1:0][LINE_BITS-1:0]   core_req_wdata,
  input  logic [TILE_COUNT-1:0]                   core_evict_valid,
  output logic [TILE_COUNT-1:0]                   core_rsp_valid,
  output logic [TILE_COUNT-1:0][LINE_BITS-1:0]   core_rsp_rdata,
  output logic [TILE_COUNT-1:0]                   core_rsp_hit,
  output logic [TILE_COUNT-1:0]                   core_rsp_ack,
  output logic [TILE_COUNT-1:0]                   mem_rd,
  output logic [TILE_COUNT-1:0]                   mem_wr,
  output logic [TILE_COUNT-1:0][ADDR_W-1:0]      mem_addr,
  output logic [TILE_COUNT-1:0][LINE_BITS-1:0]   mem_wdata,
  input  logic [TILE_COUNT-1:0][LINE_BITS-1:0]   mem_rdata,
  input  logic [TILE_COUNT-1:0]                   mem_ready,
  output logic [TILE_COUNT-1:0][NUM_VCS-1:0]      ovf_l1,
  output logic [TILE_COUNT-1:0][NUM_VCS-1:0]      ovf_dir,
  output logic [TILE_COUNT-1:0][NUM_VCS-1:0]      ovf_nic,
  output logic [TILE_COUNT-1:0][NUM_VCS-1:0]      len_mismatch,
  output logic [TILE_COUNT-1:0]                   rx_oflow,
  output logic [TILE_COUNT-1:0]                   nic_len_mismatch,
  output logic [TILE_COUNT-1:0]                   nic_vc_mismatch,
  output logic [TILE_COUNT-1:0][3:0]              mesi_state,
  output logic [TILE_COUNT-1:0][2:0]              dir_state,
  output logic [TILE_COUNT-1:0][TILE_ID_W-1:0]    dir_owner,
  output logic [TILE_COUNT-1:0][TILE_COUNT-1:0]   dir_sharers,
  output logic [TILE_COUNT-1:0]                   dir_valid
);

  logic [3:0]                                    unused_mesh_in_ready;
  logic [3:0]                                    unused_mesh_out_valid;
  logic [3:0][FLIT_W-1:0]                        unused_mesh_out_flit;
  logic [3:0][1:0]                               unused_mesh_out_vc;
  logic [3:0][NUM_VCS-1:0]                       unused_credit_ret;
  logic [NUM_VCS-1:0][CREDIT_W-1:0]              unused_nic_credit;
  logic [NUM_PORTS-1:0][NUM_VCS-1:0][CREDIT_W-1:0] unused_router_credit;

  cpu_tile #(.TILE_ID(1'b0)) u_cpu_tile (
    .clk                (clk),
    .rst_n              (rst_n),
    .core_req_valid     (core_req_valid[0]),
    .core_req_ready     (core_req_ready[0]),
    .core_req_type      (decode_core_req(core_req_type[0])),
    .core_req_is_write  (core_req_is_write[0]),
    .core_req_addr      (core_req_addr[0]),
    .core_req_wdata     (core_req_wdata[0]),
    .core_evict_valid   (core_evict_valid[0]),
    .core_rsp_valid     (core_rsp_valid[0]),
    .core_rsp_rdata     (core_rsp_rdata[0]),
    .core_rsp_hit       (core_rsp_hit[0]),
    .core_rsp_ack       (core_rsp_ack[0]),
    .mesh_in_valid      (4'b0000),
    .mesh_in_ready      (unused_mesh_in_ready),
    .mesh_in_vc         ('0),
    .mesh_in_flit       ('0),
    .mesh_in_credit_ret (unused_credit_ret),
    .mesh_out_valid     (unused_mesh_out_valid),
    .mesh_out_ready     (4'b1111),
    .mesh_out_flit      (unused_mesh_out_flit),
    .mesh_out_vc        (unused_mesh_out_vc),
    .mem_rd             (mem_rd[0]),
    .mem_wr             (mem_wr[0]),
    .mem_addr           (mem_addr[0]),
    .mem_wdata          (mem_wdata[0]),
    .mem_rdata          (mem_rdata[0]),
    .mem_ready          (mem_ready[0]),
    .ovf_l1             (ovf_l1[0]),
    .ovf_dir            (ovf_dir[0]),
    .ovf_nic            (ovf_nic[0]),
    .len_mismatch       (len_mismatch[0]),
    .rx_oflow           (rx_oflow[0]),
    .nic_len_mismatch   (nic_len_mismatch[0]),
    .nic_vc_mismatch    (nic_vc_mismatch[0]),
    .nic_credit         (unused_nic_credit),
    .router_credit      (unused_router_credit),
    .mesi_state         (mesi_state[0]),
    .dir_state          (dir_state[0]),
    .dir_owner          (dir_owner[0]),
    .dir_sharers        (dir_sharers[0]),
    .dir_valid          (dir_valid[0])
  );

  wire _unused_ok = &{1'b0, DMA_EN, unused_mesh_in_ready, unused_mesh_out_valid,
                      unused_mesh_out_flit, unused_mesh_out_vc, unused_credit_ret,
                      unused_nic_credit, unused_router_credit, 1'b0};
endmodule

`endif
