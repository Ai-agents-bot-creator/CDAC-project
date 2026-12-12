`timescale 1ns/1ps
// single_tile/rtl/router.sv — 5-port x 4-VC wormhole router adapted for 1x1 standalone tile
`ifndef ROUTER_SV
`define ROUTER_SV

module router import tile_pkg::*; (
  input  logic                                    clk,
  input  logic                                    rst_n,
  input  logic [TILE_ID_W-1:0]                    tile_id,
  input  logic [NUM_PORTS-1:0]                    in_valid,
  output logic [NUM_PORTS-1:0]                    in_ready,
  input  logic [NUM_PORTS-1:0][1:0]               in_vc,
  input  logic [NUM_PORTS-1:0][FLIT_W-1:0]        in_flit,
  output logic [NUM_PORTS-1:0][NUM_VCS-1:0]       in_credit_ret,
  output logic [NUM_PORTS-1:0]                    out_valid,
  input  logic [NUM_PORTS-1:0]                    out_ready,
  output logic [NUM_PORTS-1:0][FLIT_W-1:0]        out_flit,
  output logic [NUM_PORTS-1:0][1:0]               out_vc,
  output logic [NUM_PORTS-1:0][NUM_VCS-1:0][CREDIT_W-1:0] out_credit
);

  localparam int PTR_W   = $clog2(VC_DEPTH);
  localparam int CNT_W   = $clog2(VC_DEPTH + 1);
  localparam int ROUTE_W = 3;
  localparam int LEN_W   = 6;
  localparam int VC_W    = $clog2(NUM_VCS);

  logic [PTR_W-1:0]   in_wr    [NUM_PORTS][NUM_VCS];
  logic [PTR_W-1:0]   in_rd    [NUM_PORTS][NUM_VCS];
  logic [CNT_W-1:0]   in_cnt   [NUM_PORTS][NUM_VCS];
  logic [FLIT_W-1:0]  in_head  [NUM_PORTS][NUM_VCS];
  logic [AGE_W-1:0]   age      [NUM_PORTS][NUM_VCS];
  logic [ROUTE_W-1:0] route    [NUM_PORTS][NUM_VCS];
  logic               pkt_vld  [NUM_PORTS][NUM_VCS];
  logic [LEN_W-1:0]   rem      [NUM_PORTS][NUM_VCS];

  logic               s1_vld   [NUM_PORTS][NUM_VCS];
  logic               s1_hdr   [NUM_PORTS][NUM_VCS];
  logic [FLIT_W-1:0]  s1_flit  [NUM_PORTS][NUM_VCS];
  logic [ROUTE_W-1:0] s1_route [NUM_PORTS][NUM_VCS];
  logic               s2_vld   [NUM_PORTS][NUM_VCS];
  logic               s2_hdr   [NUM_PORTS][NUM_VCS];
  logic [FLIT_W-1:0]  s2_flit  [NUM_PORTS][NUM_VCS];
  logic [ROUTE_W-1:0] s2_route [NUM_PORTS][NUM_VCS];
  logic               s3_vld   [NUM_PORTS][NUM_VCS];
  logic [FLIT_W-1:0]  s3_flit  [NUM_PORTS][NUM_VCS];
  logic [ROUTE_W-1:0] s3_route [NUM_PORTS][NUM_VCS];

  logic [PTR_W-1:0]    out_wr   [NUM_PORTS][NUM_VCS];
  logic [PTR_W-1:0]    out_rd   [NUM_PORTS][NUM_VCS];
  logic [CNT_W-1:0]    out_cnt  [NUM_PORTS][NUM_VCS];
  logic [FLIT_W-1:0]   out_head [NUM_PORTS][NUM_VCS];
  logic [CREDIT_W-1:0] credit   [NUM_PORTS][NUM_VCS];
  logic                res_vld  [NUM_PORTS][NUM_VCS];
  logic [ROUTE_W-1:0]  res_p    [NUM_PORTS][NUM_VCS];
  logic [LEN_W-1:0]    res_rem  [NUM_PORTS][NUM_VCS];
  logic [VC_W-1:0]     link_vc  [NUM_PORTS];
  logic                link_act [NUM_PORTS];
  logic [LEN_W-1:0]    link_rem [NUM_PORTS];
  logic [ROUTE_W-1:0]  sa_rr_p  [NUM_PORTS];
  logic [VC_W-1:0]     link_rr  [NUM_PORTS];

  logic                in_push   [NUM_PORTS][NUM_VCS];
  logic                capture   [NUM_PORTS][NUM_VCS];
  logic [ROUTE_W-1:0]  cap_route [NUM_PORTS][NUM_VCS];
  logic                s1_move   [NUM_PORTS][NUM_VCS];
  logic                s2_move   [NUM_PORTS][NUM_VCS];
  logic                s3_move   [NUM_PORTS][NUM_VCS];
  logic                cap_ok    [NUM_PORTS][NUM_VCS];
  logic                sa_elig   [NUM_PORTS][NUM_PORTS][NUM_VCS];
  logic                sa_hit    [NUM_PORTS];
  logic [ROUTE_W-1:0]  sa_p      [NUM_PORTS];
  logic [VC_W-1:0]     sa_v      [NUM_PORTS];
  logic                sa_grant  [NUM_PORTS][NUM_VCS];
  logic                st_push   [NUM_PORTS][NUM_VCS];
  logic [ROUTE_W-1:0]  st_p      [NUM_PORTS][NUM_VCS];
  logic                out_pop   [NUM_PORTS][NUM_VCS];
  logic                link_pick [NUM_PORTS];
  logic [VC_W-1:0]     link_pick_vc [NUM_PORTS];
  logic [LEN_W-1:0]    link_pick_len [NUM_PORTS];
  logic [VC_W-1:0]     link_served   [NUM_PORTS];
  logic [NUM_PORTS-1:0][NUM_VCS-1:0] cr_next;

  for (genvar gp = 0; gp < NUM_PORTS; gp++) begin : g_in_ram
    for (genvar gv = 0; gv < NUM_VCS; gv++) begin : g_in_vc
      (* ram_style = "distributed" *)
      logic [FLIT_W-1:0] mem [0:VC_DEPTH-1];
      always_ff @(posedge clk) begin
        if (in_push[gp][gv])
          mem[in_wr[gp][gv]] <= in_flit[gp];
      end
      assign in_head[gp][gv] = mem[in_rd[gp][gv]];
    end
  end

  for (genvar go = 0; go < NUM_PORTS; go++) begin : g_out_ram
    for (genvar gv = 0; gv < NUM_VCS; gv++) begin : g_out_vc
      (* ram_style = "distributed" *)
      logic [FLIT_W-1:0] mem [0:VC_DEPTH-1];
      always_ff @(posedge clk) begin
        if (st_push[go][gv])
          mem[out_wr[go][gv]] <= s3_flit[st_p[go][gv]][gv];
      end
      assign out_head[go][gv] = mem[out_rd[go][gv]];
    end
  end

  for (genvar gp = 0; gp < NUM_PORTS; gp++) begin : g_credit
    for (genvar gv = 0; gv < NUM_VCS; gv++) begin : g_credit_vc
      assign out_credit[gp][gv] = credit[gp][gv];
      assign cr_next[gp][gv]    = capture[gp][gv];
    end
  end

  function automatic logic [ROUTE_W-1:0] xy_route(input logic [FLIT_W-1:0] f);
    logic _unused_f;
    _unused_f = |f;
    xy_route = PORT_LOCAL;
  endfunction

  localparam logic [7:0] VC_PRIO_ORD = {2'd0, 2'd1, 2'd3, 2'd2};

  always_comb begin : comb_in
    int p, v, k, best;
    logic found, qual;

    for (p = 0; p < NUM_PORTS; p++) begin
      in_ready[p] = 1'b0;
      for (v = 0; v < NUM_VCS; v++) begin
        in_push[p][v]   = 1'b0;
        capture[p][v]   = 1'b0;
        cap_route[p][v] = '0;
        if (in_vc[p] == v[VC_W-1:0]) in_ready[p] = (in_cnt[p][v] != CNT_W'(VC_DEPTH));
      end
      for (v = 0; v < NUM_VCS; v++)
        in_push[p][v] = in_valid[p] && in_ready[p] && (in_vc[p] == v[VC_W-1:0]);

      qual = 1'b0;
      for (v = 0; v < NUM_VCS; v++)
        if ((in_cnt[p][v] != '0) && cap_ok[p][v] &&
            (age[p][v] >= AGE_W'(AGE_THRESH))) qual = 1'b1;

      found = 1'b0;
      best  = 0;
      for (k = 0; k < NUM_VCS; k++) begin
        v = int'(VC_PRIO_ORD[2*k +: 2]);
        if (!found && (in_cnt[p][v] != '0) && cap_ok[p][v] &&
            (!qual || (age[p][v] >= AGE_W'(AGE_THRESH)))) begin
          found = 1'b1;
          best  = v;
        end
      end
      for (v = 0; v < NUM_VCS; v++) capture[p][v] = found && (best == v);

      for (v = 0; v < NUM_VCS; v++)
        if (capture[p][v]) begin
          if (pkt_vld[p][v]) cap_route[p][v] = route[p][v];
          else               cap_route[p][v] = xy_route(in_head[p][v]);
        end
    end
  end

  always_comb begin : comb_sa
    int o, k, j, pp, v, best;
    logic port_found, vc_found, qual;

    for (o = 0; o < NUM_PORTS; o++)
      for (int p = 0; p < NUM_PORTS; p++)
        for (v = 0; v < NUM_VCS; v++)
          sa_elig[o][p][v] = s2_vld[p][v] && (!s3_vld[p][v] || s3_move[p][v]) &&
                             (s2_route[p][v] == o[ROUTE_W-1:0]) &&
                             (s2_hdr[p][v] ? !res_vld[o][v]
                                           : (res_vld[o][v] && (res_p[o][v] == p[ROUTE_W-1:0])));

    for (o = 0; o < NUM_PORTS; o++) begin
      sa_hit[o] = 1'b0;
      sa_p[o]   = '0;
      sa_v[o]   = '0;
      port_found = 1'b0;
      for (k = 0; k < NUM_PORTS; k++) begin
        pp = int'(sa_rr_p[o]) + k;
        if (pp >= NUM_PORTS) pp = pp - NUM_PORTS;
        qual = 1'b0;
        for (v = 0; v < NUM_VCS; v++)
          if (sa_elig[o][pp][v] && (age[pp][v] >= AGE_W'(AGE_THRESH))) qual = 1'b1;
        vc_found = 1'b0;
        best     = 0;
        for (j = 0; j < NUM_VCS; j++) begin
          v = int'(VC_PRIO_ORD[2*j +: 2]);
          if (!vc_found && sa_elig[o][pp][v] && (!qual || (age[pp][v] >= AGE_W'(AGE_THRESH)))) begin
            vc_found = 1'b1;
            best     = v;
          end
        end
        if (!port_found && vc_found) begin
          port_found = 1'b1;
          sa_hit[o]  = 1'b1;
          sa_p[o]    = pp[ROUTE_W-1:0];
          sa_v[o]    = best[VC_W-1:0];
        end
      end
    end

    for (int p = 0; p < NUM_PORTS; p++)
      for (v = 0; v < NUM_VCS; v++)
        sa_grant[p][v] = s2_vld[p][v] && sa_hit[s2_route[p][v]] &&
                         (sa_p[s2_route[p][v]] == p[ROUTE_W-1:0]) &&
                         (sa_v[s2_route[p][v]] == v[VC_W-1:0]);
  end

  always_comb begin : comb_st
    int o, v, p, best;
    logic found;

    for (int q = 0; q < NUM_PORTS; q++)
      for (int w = 0; w < NUM_VCS; w++) s3_move[q][w] = 1'b0;

    for (o = 0; o < NUM_PORTS; o++)
      for (v = 0; v < NUM_VCS; v++) begin
        found = 1'b0;
        best  = 0;
        for (p = 0; p < NUM_PORTS; p++)
          if (!found && s3_vld[p][v] && (s3_route[p][v] == o[ROUTE_W-1:0]) &&
              (res_vld[o][v] ? (res_p[o][v] == p[ROUTE_W-1:0]) : 1'b1)) begin
            found = 1'b1;
            best  = p;
          end
        st_p[o][v]    = best[ROUTE_W-1:0];
        st_push[o][v] = found && (credit[o][v] != '0) && (out_cnt[o][v] != CNT_W'(VC_DEPTH));
      end

    for (o = 0; o < NUM_PORTS; o++)
      for (v = 0; v < NUM_VCS; v++)
        if (st_push[o][v]) s3_move[st_p[o][v]][v] = 1'b1;
  end

  always_comb begin : comb_link
    int o, v, best;
    logic found;
    logic [VC_W-1:0] dmod, best_dmod;

    for (o = 0; o < NUM_PORTS; o++) begin
      found     = 1'b0;
      best      = 0;
      best_dmod = '0;
      for (v = 0; v < NUM_VCS; v++) begin
        dmod = v[VC_W-1:0] - link_rr[o];
        if ((out_cnt[o][v] != '0) && (!found || (dmod < best_dmod))) begin
          found     = 1'b1;
          best      = v;
          best_dmod = dmod;
        end
      end
      link_pick[o]     = found;
      link_pick_vc[o]  = found ? best[VC_W-1:0] : '0;
      link_pick_len[o] = (out_head[o][link_pick_vc[o]][HDR_LEN_HI:HDR_LEN_LO] <= LEN_W'(1))
                       ? LEN_W'(1)
                       : out_head[o][link_pick_vc[o]][HDR_LEN_HI:HDR_LEN_LO];

      link_served[o] = link_act[o] ? link_vc[o] : link_pick_vc[o];
      out_valid[o]   = link_act[o] ? (out_cnt[o][link_vc[o]] != '0) : link_pick[o];
      out_vc[o]      = link_served[o];
      out_flit[o]    = out_valid[o] ? out_head[o][link_served[o]] : '0;
    end
  end

  always_comb begin : comb_pop
    for (int o = 0; o < NUM_PORTS; o++)
      for (int v = 0; v < NUM_VCS; v++)
        out_pop[o][v] = (link_served[o] == v[VC_W-1:0]) && out_ready[o] && out_valid[o];
  end

  always_comb begin : comb_pipe
    for (int p = 0; p < NUM_PORTS; p++)
      for (int v = 0; v < NUM_VCS; v++) begin
        s2_move[p][v] = s1_vld[p][v] && (!s2_vld[p][v] || sa_grant[p][v]);
        s1_move[p][v] = s1_vld[p][v] && (!s2_vld[p][v] || s2_move[p][v]);
        cap_ok[p][v]  = !s1_vld[p][v] || s1_move[p][v];
      end
  end

  always_ff @(posedge clk) begin
    for (int p = 0; p < NUM_PORTS; p++) begin
      for (int v = 0; v < NUM_VCS; v++) begin
        if (sa_grant[p][v])
          s3_flit[p][v] <= s2_flit[p][v];
        if (s2_move[p][v])
          s2_flit[p][v] <= s1_flit[p][v];
        if (capture[p][v])
          s1_flit[p][v] <= in_head[p][v];
      end
    end
  end

  always_ff @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      in_credit_ret <= '0;
      for (int p = 0; p < NUM_PORTS; p++) begin
        sa_rr_p[p]  <= '0;
        link_rr[p]  <= '0;
        link_vc[p]  <= '0;
        link_act[p] <= 1'b0;
        link_rem[p] <= '0;
        for (int v = 0; v < NUM_VCS; v++) begin
          in_wr[p][v]    <= '0;
          in_rd[p][v]    <= '0;
          in_cnt[p][v]   <= '0;
          age[p][v]      <= '0;
          route[p][v]    <= '0;
          pkt_vld[p][v]  <= 1'b0;
          rem[p][v]      <= '0;
          s1_vld[p][v]   <= 1'b0;
          s1_hdr[p][v]   <= 1'b0;
          s1_route[p][v] <= '0;
          s2_vld[p][v]   <= 1'b0;
          s2_hdr[p][v]   <= 1'b0;
          s2_route[p][v] <= '0;
          s3_vld[p][v]   <= 1'b0;
          s3_route[p][v] <= '0;
          out_wr[p][v]   <= '0;
          out_rd[p][v]   <= '0;
          out_cnt[p][v]  <= '0;
          credit[p][v]   <= CREDIT_W'(VC_DEPTH);
          res_vld[p][v]  <= 1'b0;
          res_p[p][v]    <= '0;
          res_rem[p][v]  <= '0;
        end
      end
    end else begin
      for (int p = 0; p < NUM_PORTS; p++) begin
        for (int v = 0; v < NUM_VCS; v++) begin
          if (in_push[p][v]) in_wr[p][v] <= in_wr[p][v] + 2'd1;
          if (capture[p][v]) begin
            in_rd[p][v] <= in_rd[p][v] + 2'd1;
            if (pkt_vld[p][v]) begin
              rem[p][v] <= rem[p][v] - LEN_W'(1);
              if (rem[p][v] == LEN_W'(1)) pkt_vld[p][v] <= 1'b0;
            end else begin
              rem[p][v]     <= in_head[p][v][HDR_LEN_HI:HDR_LEN_LO] - LEN_W'(1);
              pkt_vld[p][v] <= (in_head[p][v][HDR_LEN_HI:HDR_LEN_LO] > LEN_W'(1));
              route[p][v]   <= cap_route[p][v];
            end
          end
          in_cnt[p][v] <= in_cnt[p][v]
                        + (in_push[p][v] ? CNT_W'(1) : CNT_W'(0))
                        - (capture[p][v] ? CNT_W'(1) : CNT_W'(0));

          if (capture[p][v] || sa_grant[p][v]) begin
            age[p][v] <= '0;
          end else if ((in_cnt[p][v] != '0) || in_push[p][v] ||
                       s1_vld[p][v] || s2_vld[p][v] || s3_vld[p][v]) begin
            age[p][v] <= (age[p][v] == AGE_W'(7)) ? age[p][v] : (age[p][v] + 3'd1);
          end else begin
            age[p][v] <= '0;
          end

          if (s3_move[p][v]) s3_vld[p][v] <= 1'b0;
          if (sa_grant[p][v]) begin
            s3_vld[p][v]   <= 1'b1;
            s3_route[p][v] <= s2_route[p][v];
            s2_vld[p][v]   <= 1'b0;
          end
          if (s2_move[p][v]) begin
            s2_vld[p][v]   <= 1'b1;
            s2_hdr[p][v]   <= s1_hdr[p][v];
            s2_route[p][v] <= s1_route[p][v];
          end
          if (s1_move[p][v]) s1_vld[p][v] <= 1'b0;
          if (capture[p][v]) begin
            s1_vld[p][v]   <= 1'b1;
            s1_hdr[p][v]   <= !pkt_vld[p][v];
            s1_route[p][v] <= cap_route[p][v];
          end

          if (s3_move[p][v])
            out_wr[s3_route[p][v]][v] <= out_wr[s3_route[p][v]][v] + 2'd1;

          if (sa_grant[p][v] && s2_hdr[p][v]) begin
            res_vld[s2_route[p][v]][v] <= 1'b1;
            res_p[s2_route[p][v]][v]   <= p[ROUTE_W-1:0];
            res_rem[s2_route[p][v]][v] <= (s2_flit[p][v][HDR_LEN_HI:HDR_LEN_LO] == LEN_W'(0))
                                        ? LEN_W'(1)
                                        : s2_flit[p][v][HDR_LEN_HI:HDR_LEN_LO];
          end
        end
      end

      for (int o = 0; o < NUM_PORTS; o++) begin
        for (int v = 0; v < NUM_VCS; v++) begin
          if (out_pop[o][v]) begin
            out_rd[o][v] <= out_rd[o][v] + 2'd1;
            if (res_rem[o][v] <= LEN_W'(1)) begin
              res_vld[o][v] <= 1'b0;
              res_rem[o][v] <= '0;
            end else begin
              res_rem[o][v] <= res_rem[o][v] - LEN_W'(1);
            end
          end
          out_cnt[o][v] <= out_cnt[o][v]
                         + (st_push[o][v] ? CNT_W'(1) : CNT_W'(0))
                         - (out_pop[o][v] ? CNT_W'(1) : CNT_W'(0));
          credit[o][v]  <= credit[o][v]
                         + (out_pop[o][v] ? CREDIT_W'(1) : CREDIT_W'(0))
                         - (st_push[o][v] ? CREDIT_W'(1) : CREDIT_W'(0));
        end
      end

      for (int o = 0; o < NUM_PORTS; o++) begin
        if (sa_hit[o])
          sa_rr_p[o] <= (sa_p[o] == ROUTE_W'(NUM_PORTS-1)) ? '0 : (sa_p[o] + 3'd1);

        if (link_act[o]) begin
          if (out_pop[o][link_vc[o]]) begin
            if (link_rem[o] <= LEN_W'(1)) begin
              link_act[o] <= 1'b0;
              link_rem[o] <= '0;
            end else begin
              link_rem[o] <= link_rem[o] - LEN_W'(1);
            end
          end
        end else if (link_pick[o]) begin
          link_rr[o] <= (link_pick_vc[o] == VC_W'(NUM_VCS-1)) ? '0 : (link_pick_vc[o] + 2'd1);
          if (out_pop[o][link_pick_vc[o]]) begin
            if (link_pick_len[o] <= LEN_W'(1)) begin
              link_act[o] <= 1'b0;
              link_rem[o] <= '0;
            end else begin
              link_act[o] <= 1'b1;
              link_vc[o]  <= link_pick_vc[o];
              link_rem[o] <= link_pick_len[o] - LEN_W'(1);
            end
          end else begin
            link_act[o] <= 1'b1;
            link_vc[o]  <= link_pick_vc[o];
            link_rem[o] <= link_pick_len[o];
          end
        end
      end

      in_credit_ret <= cr_next;
    end
  end

  wire _unused_tile = |tile_id;
endmodule

`endif
