`timescale 1ns/1ps
// formal_router_top.sv — Top-level formal harness binding router + router_atomicity_props
// Proves both bounded safety (BMC) and unbounded temporal induction (k-induction UNSAT)
// using data-independence projection on unused payload slices and whitebox wormhole invariants.
`ifndef FORMAL_ROUTER_TOP_SV
`define FORMAL_ROUTER_TOP_SV

module formal_router_top import tile_pkg::*; #(
  parameter logic [NUM_PORTS-1:0] PORT_MASK = 5'b01011 // Tile 0 (X=0, Y=0): LOCAL, N, E
) (
  input  logic                      clk,
  input  logic                      rst_n,
  input  logic [NUM_PORTS-1:0]      in_valid,
  input  logic [NUM_PORTS-1:0][1:0] in_vc,
  input  logic [NUM_PORTS-1:0][1:0] in_dest_tile,
  input  logic [NUM_PORTS-1:0]      in_head,
  input  logic [NUM_PORTS-1:0]      in_is_long, // 0 -> len=1, 1 -> len=9 (LINE_PKT_LEN)
  input  logic [NUM_PORTS-1:0]      out_ready
);

  logic [NUM_PORTS-1:0][FLIT_W-1:0]        in_flit;
  logic [NUM_PORTS-1:0]                    in_ready;
  logic [NUM_PORTS-1:0][NUM_VCS-1:0]       in_credit_ret;
  logic [NUM_PORTS-1:0]                    out_valid;
  logic [NUM_PORTS-1:0][FLIT_W-1:0]        out_flit;
  logic [NUM_PORTS-1:0][1:0]               out_vc;
  logic [NUM_PORTS-1:0][NUM_VCS-1:0][CREDIT_W-1:0] out_credit;

`ifdef FORMAL_ROUTER
  logic [NUM_PORTS-1:0]                    wb_link_act;
  logic [NUM_PORTS-1:0][1:0]               wb_link_vc;
  logic [NUM_PORTS-1:0][5:0]               wb_link_rem;
  logic [NUM_PORTS-1:0]                    wb_out_vld_q;
  logic [NUM_PORTS-1:0]                    wb_fifo_inv_ok;
  logic [NUM_PORTS-1:0][NUM_VCS-1:0]       wb_vc_inv_ok;
  logic [NUM_PORTS-1:0]                    wb_link_inv_ok;
  logic [NUM_PORTS-1:0][NUM_VCS-1:0]       wb_in_head_exp;
  logic [NUM_PORTS-1:0]                    pkt_active;
  logic [NUM_PORTS-1:0][1:0]               pkt_vc;
  logic [NUM_PORTS-1:0][5:0]               pkt_rem;
  logic                                    props_past_valid;
`endif

  always_comb begin
    for (int p = 0; p < NUM_PORTS; p++) begin
      in_flit[p] = '0;
      if (PORT_MASK[p] && in_valid[p]) begin
        in_flit[p][HDR_DEST_LO +: 2]      = in_dest_tile[p];
        in_flit[p][HDR_HEAD]              = in_head[p];
        in_flit[p][HDR_LEN_HI:HDR_LEN_LO] = in_is_long[p] ? 6'd9 : 6'd1;
      end
    end
  end

  router #(.PORT_MASK(PORT_MASK)) u_dut (
    .clk            (clk),
    .rst_n          (rst_n),
    .tile_id        (2'd0),
    .in_valid       (in_valid),
    .in_ready       (in_ready),
    .in_vc          (in_vc),
    .in_flit        (in_flit),
    .in_credit_ret  (in_credit_ret),
    .out_valid      (out_valid),
    .out_ready      (out_ready),
    .out_flit       (out_flit),
    .out_vc         (out_vc),
    .out_credit     (out_credit)
`ifdef FORMAL_ROUTER
    ,
    .wb_link_act    (wb_link_act),
    .wb_link_vc     (wb_link_vc),
    .wb_link_rem    (wb_link_rem),
    .wb_out_vld_q   (wb_out_vld_q),
    .wb_fifo_inv_ok (wb_fifo_inv_ok),
    .wb_vc_inv_ok   (wb_vc_inv_ok),
    .wb_link_inv_ok (wb_link_inv_ok),
    .wb_in_head_exp (wb_in_head_exp)
`endif
  );

  router_atomicity_props u_props (
    .clk       (clk),
    .rst_n     (rst_n),
    .out_valid (out_valid),
    .out_ready (out_ready),
    .out_flit  (out_flit),
    .out_vc    (out_vc)
`ifdef FORMAL_ROUTER
    ,
    .pkt_active_o   (pkt_active),
    .pkt_vc_o       (pkt_vc),
    .pkt_rem_o      (pkt_rem),
    .f_past_valid_o (props_past_valid)
`endif
  );

`ifdef FORMAL
  logic f_init_done;
  initial f_init_done = 1'b0;
  always @(posedge clk) f_init_done <= 1'b1;

  always @(*) begin
    assume (rst_n == f_init_done);
  end

  for (genvar gp = 0; gp < NUM_PORTS; gp++) begin : g_assume_port
    always @(*) begin
      if (!PORT_MASK[gp]) begin
        assume (in_valid[gp]     == 1'b0);
        assume (in_vc[gp]        == 2'd0);
        assume (in_dest_tile[gp] == 2'd0);
        assume (in_head[gp]      == 1'b0);
        assume (in_is_long[gp]   == 1'b0);
        assume (out_ready[gp]    == 1'b0);
      end else begin
`ifdef FORMAL_ROUTER
        if (f_init_done && rst_n && in_valid[gp] && in_ready[gp]) begin
          assume (in_head[gp] == wb_in_head_exp[gp][in_vc[gp]]);
        end
`endif
      end
    end
  end

  always @(*) begin
    if (f_init_done && rst_n) begin
`ifdef FORMAL_ROUTER
      ap_past_sync: assert (props_past_valid == 1'b1);
`endif
      // Reachability witness covers
      cp_east_tx:     cover (out_valid[PORT_E] && out_ready[PORT_E]);
      cp_north_tx:    cover (out_valid[PORT_N] && out_ready[PORT_N]);
      cp_wormhole_e:  cover (out_valid[PORT_E] && out_ready[PORT_E] && !out_flit[PORT_E][HDR_HEAD]);
      cp_local_loop:  cover (in_valid[PORT_LOCAL] && in_ready[PORT_LOCAL]);
    end
  end

`ifdef FORMAL_ROUTER
  for (genvar go = 0; go < NUM_PORTS; go++) begin : g_chk_port
    for (genvar gv = 0; gv < NUM_VCS; gv++) begin : g_chk_vc
      always @(*) begin
        if (f_init_done && rst_n) begin
          ap_vc_inv: assert (wb_vc_inv_ok[go][gv] == 1'b1);
        end
      end
    end
    always @(*) begin
      if (f_init_done && rst_n) begin
        ap_link_inv: assert (wb_link_inv_ok[go] == 1'b1);
        if (!PORT_MASK[go]) begin
          ap_mask_off: assert (!pkt_active[go]);
        end else begin
          if (!pkt_active[go]) begin
            if (wb_out_vld_q[go]) begin
              ap_head_hdr:  assert (out_flit[go][HDR_HEAD] == 1'b1);
              ap_head_len:  assert ((out_flit[go][HDR_LEN_HI:HDR_LEN_LO] == 6'd1) ||
                                    (out_flit[go][HDR_LEN_HI:HDR_LEN_LO] == 6'd9));
              ap_head_link: assert (wb_link_act[go] == (out_flit[go][HDR_LEN_HI:HDR_LEN_LO] == 6'd9));
              if (wb_link_act[go]) begin
                ap_head_lvc:  assert (wb_link_vc[go]  == out_vc[go]);
                ap_head_lrem: assert (wb_link_rem[go] == 6'd8);
              end
            end else begin
              ap_idle_nolink: assert (!wb_link_act[go]);
            end
          end else begin
            ap_act_rem_rng: assert ((pkt_rem[go] >= 6'd1) && (pkt_rem[go] <= 6'd8));
            if (wb_out_vld_q[go]) begin
              ap_act_ovc: assert (out_vc[go] == pkt_vc[go]);
            end
            if (pkt_rem[go] == 6'd1) begin
              ap_tail_vld: assert (wb_out_vld_q[go] || (wb_link_act[go] && (wb_link_rem[go] == 6'd1)));
              if (!wb_link_act[go]) ap_tail_ovld: assert (wb_out_vld_q[go]);
            end else begin
              ap_mid_lact: assert (wb_link_act[go]);
            end
            if (wb_link_act[go]) begin
              ap_lact_vc:  assert (wb_link_vc[go]  == pkt_vc[go]);
              ap_lact_rem: assert (pkt_rem[go] == (wb_link_rem[go] + (wb_out_vld_q[go] ? 6'd1 : 6'd0)));
            end
          end
        end
      end
    end
  end
`endif
`endif

`ifdef FORMAL_ROUTER
  wire _unused_ok = &{1'b0, in_credit_ret, out_credit, wb_fifo_inv_ok, 1'b0};
`else
  wire _unused_ok = &{1'b0, in_credit_ret, out_credit, 1'b0};
`endif
endmodule

`endif
