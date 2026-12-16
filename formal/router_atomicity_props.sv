`timescale 1ns/1ps
// router_atomicity_props.sv — Formal assertion proving whole-packet VC lock in router.sv
`ifndef ROUTER_ATOMICITY_PROPS_SV
`define ROUTER_ATOMICITY_PROPS_SV

module router_atomicity_props import tile_pkg::*; (
  input logic                               clk,
  input logic                               rst_n,
  input logic [NUM_PORTS-1:0]               out_valid,
  input logic [NUM_PORTS-1:0]               out_ready,
  input logic [NUM_PORTS-1:0][FLIT_W-1:0]   out_flit,
  input logic [NUM_PORTS-1:0][1:0]          out_vc
`ifdef FORMAL_ROUTER
  ,
  output logic [NUM_PORTS-1:0]              pkt_active_o,
  output logic [NUM_PORTS-1:0][1:0]         pkt_vc_o,
  output logic [NUM_PORTS-1:0][5:0]         pkt_rem_o,
  output logic                              f_past_valid_o
`endif
);

`ifdef FORMAL
  logic f_past_valid;
  initial f_past_valid = 1'b0;
  always @(posedge clk) f_past_valid <= 1'b1;

  logic [NUM_PORTS-1:0]      pkt_active;
  logic [NUM_PORTS-1:0][1:0] pkt_vc;
  logic [NUM_PORTS-1:0][5:0] pkt_rem;

`ifdef FORMAL_ROUTER
  assign pkt_active_o   = pkt_active;
  assign pkt_vc_o       = pkt_vc;
  assign pkt_rem_o      = pkt_rem;
  assign f_past_valid_o = f_past_valid;
`endif

  always_ff @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      pkt_active <= '0;
      pkt_vc     <= '0;
      pkt_rem    <= '0;
    end else begin
      for (int o = 0; o < NUM_PORTS; o++) begin
        if (out_valid[o] && out_ready[o]) begin
          if (!pkt_active[o]) begin
            if (out_flit[o][HDR_LEN_HI:HDR_LEN_LO] > 6'd1) begin
              pkt_active[o] <= 1'b1;
              pkt_vc[o]     <= out_vc[o];
              pkt_rem[o]    <= out_flit[o][HDR_LEN_HI:HDR_LEN_LO] - 6'd1;
            end
          end else begin
            if (pkt_rem[o] <= 6'd1) pkt_active[o] <= 1'b0;
            else                    pkt_rem[o]    <= pkt_rem[o] - 6'd1;
          end
        end
      end
    end
  end

  logic [NUM_PORTS-1:0] hs;
  logic [NUM_PORTS-1:0] bad_head;
  logic [NUM_PORTS-1:0] bad_vc;
  always_comb begin
    for (int o = 0; o < NUM_PORTS; o++) begin
      hs[o]       = out_valid[o] && out_ready[o];
      bad_head[o] = hs[o] && !pkt_active[o] && !out_flit[o][HDR_HEAD];
      bad_vc[o]   = hs[o] &&  pkt_active[o] && (out_vc[o] != pkt_vc[o]);
    end
  end

  always @(*) begin
    if (f_past_valid && rst_n) begin
      ap_head_set:  assert (bad_head == '0);
      ap_vc_locked: assert (bad_vc   == '0);
    end
  end
`endif

endmodule

`endif
