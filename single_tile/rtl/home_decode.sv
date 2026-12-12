`timescale 1ns/1ps
// single_tile/rtl/home_decode.sv — 1x1 Home Node decoder (all memory maps to local Tile 0)
`ifndef HOME_DECODE_SV
`define HOME_DECODE_SV

module home_decode import tile_pkg::*; #(
  parameter bit [TILE_ID_W-1:0] TILE_ID = '0
) (
  input  logic [FLIT_W-1:0] flit,
  output logic              is_local
);
  assign is_local = 1'b1;
  wire _unused = &{1'b0, flit, TILE_ID, 1'b0};
endmodule

`endif
