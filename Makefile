# Makefile — 2x2 Cache-Coherent Tiled Mesh NoC (ZedBoard XC7Z020)
SHELL := /bin/bash

RTL_SRCS := \
	rtl/pkg/tile_pkg.sv \
	rtl/prim/reset_sync.sv \
	rtl/core/core_proc.sv \
	rtl/l2/l2_bank.sv \
	rtl/l2/l2_ctrl.sv \
	rtl/l2/l2_mem_adapter.sv \
	rtl/l1/l1_mesi_ctrl.sv \
	rtl/directory/dir_ctrl.sv \
	rtl/tile/home_decode.sv \
	rtl/tile/intra_tile_mux.sv \
	rtl/nic/nic.sv \
	rtl/router/router.sv \
	rtl/tile/cpu_tile.sv \
	rtl/mesh/fpga_mem.sv \
	rtl/mesh/mesh_top.sv \
	rtl/mesh/fpga_top.sv

FORMAL_SRCS := \
	formal/l1_dir_2x2_props.sv \
	formal/router_atomicity_props.sv

.PHONY: all audit sim sim_fpga vivado_sim cocotb independent independent_seeds formal formal_portfolio formal_z3 synth synth_vivado test clean

all: audit test

audit:
	python3 scripts/sv_audit.py

test: audit
	./node_modules/.bin/tsx --test src/simulation/noc2x2.test.ts

sim:
	iverilog -g2012 -DIVERILOG -Wall -o sim_mesh_2x2.vvp $(RTL_SRCS) tb/sv/tb_mesh_2x2.sv
	vvp sim_mesh_2x2.vvp

sim_fpga:
	iverilog -g2012 -DIVERILOG -Wall -o sim_fpga_top.vvp $(RTL_SRCS) tb/sv/tb_fpga_top.sv
	vvp sim_fpga_top.vvp

vivado_sim:
	vivado -mode batch -source syn/fpga/vivado_sim.tcl

cocotb:
	$(MAKE) -C tb/cocotb

independent:
	$(MAKE) -C tb/independent run

independent_seeds:
	$(MAKE) -C tb/independent seeds N=$(N)

formal:
	sby -f formal/mesh_2x2.sby

formal_portfolio:
	sby -f formal/mesh_2x2.sby bmc_2x2 prove_router cover_2x2

formal_z3:
	sby -f formal/mesh_2x2.sby prove_router

synth:
	yosys -s syn/fpga/yosys_synth.ys

synth_vivado:
	vivado -mode batch -source syn/fpga/vivado_synth.tcl

clean:
	rm -rf sim_mesh_2x2.vvp sim_fpga_top.vvp matrix_*.txt *.log *.jou formal/mesh_2x2_* build_zedboard tb/cocotb/sim_build tb/cocotb/results.xml
