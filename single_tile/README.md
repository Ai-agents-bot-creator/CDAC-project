# Standalone 1x1 Single-Tile Cache-Coherent System (ZedBoard XC7Z020-CLG484-1)

Self-contained single-tile (`N = 1`, `TILE_COUNT = 1`) slice of the Cache-Coherent NoC architecture. Designed as an independent physical hardware build target so full synthesis, bitstream generation, simulation, and formal verification complete comfortably inside Avnet/AMD ZedBoard (`xc7z020clg484-1`) slice LUT (`53,200`) and Block RAM (`140 RAMB36E1`) budgets (`~30 RAMB36E1 = 21.4% BRAM`, `< 25% of 4-tile logic`).

## Directory Structure
- `rtl/` — Complete standalone RTL (`tile_pkg.sv` through `single_tile_top.sv`, no external relative includes)
- `tb/` — `tb_single_tile.sv` (directed + 3-seed LFSR random + 2 fault-injection tests), `tb_single_tile_top.sv` (ZedBoard BTNC reset + LED self-test), and `test_single_tile_cocotb.py`
- `formal/` — SymbiYosys BMC + reachability cover properties (`single_tile.sby`, `single_tile_props.sv`)
- `syn/fpga/` — ZedBoard (`Y9`, `P16 BTNC`, `T22/T21/U22/U21 LD0..LD3`) pinout & timing XDCs, Vivado synthesis/simulation Tcl, and Yosys XC7 flow

## Quick Commands (run inside `single_tile/`)
- Vivado Implementation & Bitstream: `vivado -mode batch -source syn/fpga/vivado_synth.tcl`
- Vivado XSIM Simulation: `vivado -mode batch -source syn/fpga/vivado_sim.tcl`
- Verilator Simulation & Lint: `make lint && make sim_verilator && make sim_top_verilator`
- Icarus Verilog (requires SV-2012 array/package support; Icarus 11.0 does not elaborate): `make sim && make sim_top`
- Cocotb: `make cocotb`
- Formal: `make formal`
