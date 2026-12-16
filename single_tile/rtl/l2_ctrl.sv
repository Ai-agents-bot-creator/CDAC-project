`timescale 1ns/1ps
// single_tile/rtl/l2_ctrl.sv — L2 bank controller + round-robin 3-source arbiter + DTR
`ifndef L2_CTRL_SV
`define L2_CTRL_SV

module l2_ctrl import tile_pkg::*; #(
  parameter int BANK_LATENCY = 1
) (
  input  logic                        clk,
  input  logic                        rst_n,
  input  logic                        l1_req_valid,
  input  logic [ADDR_W-1:0]           l1_req_addr,
  input  logic                        l1_req_we,
  input  logic                        l1_req_dirty,
  input  logic [LINE_BITS-1:0]        l1_req_wdata,
  output logic                        l1_req_ready,
  output logic                        l1_resp_valid,
  output logic                        l1_resp_hit,
  output logic [LINE_BITS-1:0]        l1_resp_data,
  input  logic                        rem_req_valid,
  input  logic [ADDR_W-1:0]           rem_req_addr,
  input  logic                        rem_req_we,
  input  logic                        rem_req_dirty,
  input  logic [LINE_BITS-1:0]        rem_req_wdata,
  output logic                        rem_req_ready,
  output logic                        rem_resp_valid,
  output logic                        rem_resp_hit,
  output logic [LINE_BITS-1:0]        rem_resp_data,
  output logic                        rem_resp_dirty,
  input  logic                        tap_req_valid,
  input  logic [ADDR_W-1:0]           tap_req_addr,
  input  logic                        tap_req_we,
  input  logic                        tap_req_dirty,
  input  logic [LINE_BITS-1:0]        tap_req_wdata,
  output logic                        tap_req_ready,
  output logic                        dtr_busy,
  output pending_op_t                 dtr_pending_op,
  output logic [ADDR_W-1:0]           dtr_addr,
  input  logic                        dtr_set_valid,
  input  pending_op_t                 dtr_set_op,
  input  logic [ADDR_W-1:0]           dtr_set_addr,
  input  logic                        dtr_clear,
  output logic                        victim_valid,
  output logic                        victim_dirty,
  output logic [L2_ADDR_TAG_W-1:0]    victim_tag,
  output logic [ADDR_W-1:0]           victim_addr,
  output logic [LINE_BITS-1:0]        victim_data
);
  localparam int ARB_DEPTH = 4;
  localparam int ARB_PTR_W = $clog2(ARB_DEPTH);
  localparam int LAT       = (BANK_LATENCY < 1) ? 1 : BANK_LATENCY;

  typedef enum logic [1:0] {
    ARB_L1  = 2'd0,
    ARB_REM = 2'd1,
    ARB_TAP = 2'd2
  } src_t;

  logic [ADDR_W-1:0]    req_q_addr  [3][ARB_DEPTH];
  logic                 req_q_we    [3][ARB_DEPTH];
  logic                 req_q_dirty [3][ARB_DEPTH];
  logic [ARB_PTR_W-1:0] req_q_wr    [3];
  logic [ARB_PTR_W-1:0] req_q_rd    [3];
  logic [ARB_PTR_W:0]   req_q_cnt   [3];

  (* ram_style = "distributed" *)
  logic [LINE_BITS-1:0] q_wdata_l1  [0:ARB_DEPTH-1];
  (* ram_style = "distributed" *)
  logic [LINE_BITS-1:0] q_wdata_rem [0:ARB_DEPTH-1];
  (* ram_style = "distributed" *)
  logic [LINE_BITS-1:0] q_wdata_tap [0:ARB_DEPTH-1];

  logic [1:0] rr_ptr;
  logic [1:0] granted_src;
  logic       grant_valid;

  logic                 bank_req_valid;
  logic [ADDR_W-1:0]    bank_req_addr;
  logic                 bank_req_we;
  logic                 bank_req_dirty;
  logic [LINE_BITS-1:0] bank_req_wdata;
  logic                 bank_req_ready;
  logic                 bank_resp_hit;
  logic [LINE_BITS-1:0] bank_resp_data;
  logic                 bank_resp_dirty;
  logic [L2_ADDR_TAG_W-1:0] bank_resp_tag;

  logic [1:0] rsp_src_d [LAT];
  logic       rsp_v_d   [LAT];

  wire push_l1  = l1_req_valid  && l1_req_ready;
  wire push_rem = rem_req_valid && rem_req_ready;
  wire push_tap = tap_req_valid && tap_req_ready;

  wire bank_accept = bank_req_valid && bank_req_ready;
  wire pop_l1   = bank_accept && (granted_src == ARB_L1);
  wire pop_rem  = bank_accept && (granted_src == ARB_REM);
  wire pop_tap  = bank_accept && (granted_src == ARB_TAP);

  assign l1_req_ready  = (req_q_cnt[ARB_L1]  != (ARB_PTR_W + 1)'(ARB_DEPTH));
  assign rem_req_ready = (req_q_cnt[ARB_REM] != (ARB_PTR_W + 1)'(ARB_DEPTH));
  assign tap_req_ready = (req_q_cnt[ARB_TAP] != (ARB_PTR_W + 1)'(ARB_DEPTH));

  always_ff @(posedge clk) begin
    if (push_l1)  q_wdata_l1[req_q_wr[ARB_L1]]   <= l1_req_wdata;
    if (push_rem) q_wdata_rem[req_q_wr[ARB_REM]] <= rem_req_wdata;
    if (push_tap) q_wdata_tap[req_q_wr[ARB_TAP]] <= tap_req_wdata;
  end

  always_ff @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      for (int s = 0; s < 3; s++) begin
        req_q_wr[s]  <= '0;
        req_q_rd[s]  <= '0;
        req_q_cnt[s] <= '0;
        for (int d = 0; d < ARB_DEPTH; d++) begin
          req_q_addr[s][d]  <= '0;
          req_q_we[s][d]    <= 1'b0;
          req_q_dirty[s][d] <= 1'b0;
        end
      end
    end else begin
      if (push_l1) begin
        req_q_addr[ARB_L1][req_q_wr[ARB_L1]]  <= l1_req_addr;
        req_q_we[ARB_L1][req_q_wr[ARB_L1]]    <= l1_req_we;
        req_q_dirty[ARB_L1][req_q_wr[ARB_L1]] <= l1_req_dirty;
        req_q_wr[ARB_L1] <= req_q_wr[ARB_L1] + 1'b1;
      end
      if (push_rem) begin
        req_q_addr[ARB_REM][req_q_wr[ARB_REM]]  <= rem_req_addr;
        req_q_we[ARB_REM][req_q_wr[ARB_REM]]    <= rem_req_we;
        req_q_dirty[ARB_REM][req_q_wr[ARB_REM]] <= rem_req_dirty;
        req_q_wr[ARB_REM] <= req_q_wr[ARB_REM] + 1'b1;
      end
      if (push_tap) begin
        req_q_addr[ARB_TAP][req_q_wr[ARB_TAP]]  <= tap_req_addr;
        req_q_we[ARB_TAP][req_q_wr[ARB_TAP]]    <= tap_req_we;
        req_q_dirty[ARB_TAP][req_q_wr[ARB_TAP]] <= tap_req_dirty;
        req_q_wr[ARB_TAP] <= req_q_wr[ARB_TAP] + 1'b1;
      end
      if (pop_l1)  req_q_rd[ARB_L1]  <= req_q_rd[ARB_L1]  + 1'b1;
      if (pop_rem) req_q_rd[ARB_REM] <= req_q_rd[ARB_REM] + 1'b1;
      if (pop_tap) req_q_rd[ARB_TAP] <= req_q_rd[ARB_TAP] + 1'b1;

      req_q_cnt[ARB_L1]  <= req_q_cnt[ARB_L1]  + (push_l1  ? 3'd1 : 3'd0) - (pop_l1  ? 3'd1 : 3'd0);
      req_q_cnt[ARB_REM] <= req_q_cnt[ARB_REM] + (push_rem ? 3'd1 : 3'd0) - (pop_rem ? 3'd1 : 3'd0);
      req_q_cnt[ARB_TAP] <= req_q_cnt[ARB_TAP] + (push_tap ? 3'd1 : 3'd0) - (pop_tap ? 3'd1 : 3'd0);
    end
  end

  always_ff @(posedge clk or negedge rst_n) begin
    if (!rst_n) rr_ptr <= 2'd0;
    else if (bank_accept)
      rr_ptr <= (granted_src == ARB_TAP) ? 2'd0 : (granted_src + 2'd1);
  end

  always_comb begin
    grant_valid = 1'b0;
    granted_src = ARB_L1;
    case (rr_ptr)
      2'd0: begin
        if      (req_q_cnt[ARB_L1]  != 0) begin grant_valid = 1'b1; granted_src = ARB_L1;  end
        else if (req_q_cnt[ARB_REM] != 0) begin grant_valid = 1'b1; granted_src = ARB_REM; end
        else if (req_q_cnt[ARB_TAP] != 0) begin grant_valid = 1'b1; granted_src = ARB_TAP; end
      end
      2'd1: begin
        if      (req_q_cnt[ARB_REM] != 0) begin grant_valid = 1'b1; granted_src = ARB_REM; end
        else if (req_q_cnt[ARB_TAP] != 0) begin grant_valid = 1'b1; granted_src = ARB_TAP; end
        else if (req_q_cnt[ARB_L1]  != 0) begin grant_valid = 1'b1; granted_src = ARB_L1;  end
      end
      default: begin
        if      (req_q_cnt[ARB_TAP] != 0) begin grant_valid = 1'b1; granted_src = ARB_TAP; end
        else if (req_q_cnt[ARB_L1]  != 0) begin grant_valid = 1'b1; granted_src = ARB_L1;  end
        else if (req_q_cnt[ARB_REM] != 0) begin grant_valid = 1'b1; granted_src = ARB_REM; end
      end
    endcase
  end

  always_comb begin
    case (granted_src)
      ARB_TAP: begin
        bank_req_valid = grant_valid;
        bank_req_addr  = req_q_addr[ARB_TAP][req_q_rd[ARB_TAP]];
        bank_req_we    = req_q_we[ARB_TAP][req_q_rd[ARB_TAP]];
        bank_req_dirty = req_q_dirty[ARB_TAP][req_q_rd[ARB_TAP]];
        bank_req_wdata = q_wdata_tap[req_q_rd[ARB_TAP]];
      end
      ARB_REM: begin
        bank_req_valid = grant_valid;
        bank_req_addr  = req_q_addr[ARB_REM][req_q_rd[ARB_REM]];
        bank_req_we    = req_q_we[ARB_REM][req_q_rd[ARB_REM]];
        bank_req_dirty = req_q_dirty[ARB_REM][req_q_rd[ARB_REM]];
        bank_req_wdata = q_wdata_rem[req_q_rd[ARB_REM]];
      end
      default: begin
        bank_req_valid = grant_valid;
        bank_req_addr  = req_q_addr[ARB_L1][req_q_rd[ARB_L1]];
        bank_req_we    = req_q_we[ARB_L1][req_q_rd[ARB_L1]];
        bank_req_dirty = req_q_dirty[ARB_L1][req_q_rd[ARB_L1]];
        bank_req_wdata = q_wdata_l1[req_q_rd[ARB_L1]];
      end
    endcase
  end

  l2_bank u_bank (
    .clk          (clk),
    .rst_n        (rst_n),
    .req_valid    (bank_req_valid),
    .req_ready    (bank_req_ready),
    .req_addr     (bank_req_addr),
    .req_we       (bank_req_we),
    .req_dirty    (bank_req_dirty),
    .req_wdata    (bank_req_wdata),
    .resp_hit     (bank_resp_hit),
    .resp_rdata   (bank_resp_data),
    .resp_dirty   (bank_resp_dirty),
    .resp_tag     (bank_resp_tag),
    .victim_data  (victim_data),
    .victim_dirty (victim_dirty),
    .victim_tag   (victim_tag),
    .victim_addr  (victim_addr),
    .victim_valid (victim_valid)
  );

  always_ff @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      for (int i = 0; i < LAT; i++) begin
        rsp_src_d[i] <= ARB_L1;
        rsp_v_d[i]   <= 1'b0;
      end
    end else begin
      for (int i = LAT - 1; i > 0; i--) begin
        rsp_src_d[i] <= rsp_src_d[i-1];
        rsp_v_d[i]   <= rsp_v_d[i-1];
      end
      rsp_src_d[0] <= ARB_L1;
      rsp_v_d[0]   <= 1'b0;
      if (bank_accept) begin
        rsp_src_d[0] <= granted_src;
        rsp_v_d[0]   <= 1'b1;
      end
    end
  end

  assign l1_resp_valid  = rsp_v_d[LAT-1] && (rsp_src_d[LAT-1] == ARB_L1);
  assign l1_resp_hit    = l1_resp_valid && bank_resp_hit;
  assign l1_resp_data   = l1_resp_valid ? bank_resp_data : '0;
  assign rem_resp_valid = rsp_v_d[LAT-1] && (rsp_src_d[LAT-1] == ARB_REM);
  assign rem_resp_hit   = rem_resp_valid && bank_resp_hit;
  assign rem_resp_data  = rem_resp_valid ? bank_resp_data : '0;
  assign rem_resp_dirty = rem_resp_valid ? bank_resp_dirty : 1'b0;

  always_ff @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      dtr_busy       <= 1'b0;
      dtr_pending_op <= POP_NONE;
      dtr_addr       <= '0;
    end else begin
      if (dtr_clear) begin
        dtr_busy       <= 1'b0;
        dtr_pending_op <= POP_NONE;
        dtr_addr       <= '0;
      end else if (dtr_set_valid && !dtr_busy) begin
        dtr_busy       <= 1'b1;
        dtr_pending_op <= dtr_set_op;
        dtr_addr       <= dtr_set_addr;
      end
    end
  end

  logic _unused_ok;
  assign _unused_ok = &{1'b0, bank_resp_tag, 1'b0};
endmodule

`endif
