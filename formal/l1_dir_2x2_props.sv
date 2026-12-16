`timescale 1ns/1ps
// l1_dir_2x2_props.sv — Formal SVA & reachability cover properties for 2x2 MESI coherence
`ifndef L1_DIR_2X2_PROPS_SV
`define L1_DIR_2X2_PROPS_SV

module l1_dir_2x2_props import tile_pkg::*; (
  input logic                               clk,
  input logic                               rst_n,
  input logic [TILE_COUNT-1:0]              core_req_valid,
  input logic [TILE_COUNT-1:0]              core_req_ready,
  input logic [TILE_COUNT-1:0]              core_rsp_valid,
  input logic [TILE_COUNT-1:0]              core_rsp_ack,
  input logic [TILE_COUNT-1:0]              core_rsp_hit,
  input logic [TILE_COUNT-1:0][3:0]         mesi_state,
  input logic [TILE_COUNT-1:0][2:0]         dir_state,
  input logic [TILE_COUNT-1:0]              dir_valid,
  input logic [TILE_COUNT-1:0]              rx_oflow,
  input logic [TILE_COUNT-1:0]              nic_len_mismatch,
  input logic [TILE_COUNT-1:0]              nic_vc_mismatch,
  input logic [TILE_COUNT-1:0][NUM_VCS-1:0] ovf_l1,
  input logic [TILE_COUNT-1:0][NUM_VCS-1:0] ovf_dir,
  input logic [TILE_COUNT-1:0][NUM_VCS-1:0] ovf_nic,
  input logic [TILE_COUNT-1:0][NUM_VCS-1:0] len_mismatch
);

`ifdef FORMAL
  logic f_past_valid;
  initial f_past_valid = 1'b0;
  always @(posedge clk) f_past_valid <= 1'b1;

  always @(*) begin
    if (f_past_valid && rst_n) begin
      // 1. Zero protocol drops or FIFO overflows under legal traffic
      ap_no_rx_oflow:   assert (rx_oflow         == '0);
      ap_no_len_bad:    assert (nic_len_mismatch == '0);
      ap_no_vc_bad:     assert (nic_vc_mismatch  == '0);
      ap_no_ovf_l1:     assert (ovf_l1           == '0);
      ap_no_ovf_dir:     assert (ovf_dir          == '0);
      ap_no_ovf_nic:     assert (ovf_nic          == '0);
      ap_no_flit_len_mm: assert (len_mismatch     == '0);
      // 2. Core-L1 response discipline
      ap_rsp_ack:       assert ((core_rsp_valid & ~core_rsp_ack) == '0);
      ap_hit_implies_v: assert ((core_rsp_hit   & ~core_rsp_valid) == '0);

      // 3. Reachability covers: Stalled backpressure, Modified, Shared, DIR_FWD_WAIT, Core hit & miss acks
      cp_req_stall:   cover (core_req_valid[0] && !core_req_ready[0]);
      cp_tile0_m:     cover (mesi_state[0] == L1_M);
      cp_tile1_s:     cover (mesi_state[1] == L1_S);
      cp_dir_fwd:     cover (dir_state[0] == DIR_FWD_WAIT);
      cp_dir_valid:   cover (dir_valid[0] == 1'b1);
      cp_core_hit:    cover (core_rsp_valid[0] && core_rsp_hit[0]);
      cp_core_miss:   cover (core_rsp_valid[0] && !core_rsp_hit[0] && core_rsp_ack[0]);
    end
  end
`endif

endmodule

`endif
