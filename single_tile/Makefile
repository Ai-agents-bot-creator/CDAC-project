# single_tile/Makefile — Standalone 1x1 Single-Tile FPGA Project (ZedBoard XC7Z020 @ 100 MHz)
SHELL := /bin/bash

RTL_SRCS := \
	rtl/tile_pkg.sv \
	rtl/reset_sync.sv \
	rtl/core_proc.sv \
	rtl/l2_bank.sv \
	rtl/l2_ctrl.sv \
	rtl/l2_mem_adapter.sv \
	rtl/l1_mesi_ctrl.sv \
	rtl/dir_ctrl.sv \
	rtl/home_decode.sv \
	rtl/intra_tile_mux.sv \
	rtl/nic.sv \
	rtl/router.sv \
	rtl/cpu_tile.sv \
	rtl/fpga_mem.sv \
	rtl/single_tile_sys.sv \
	rtl/single_tile_top.sv

VL_SIM ?= verilator --binary --timing -j 0 -Wno-fatal --public-flat-rw

.PHONY: all lint sim sim_top sim_verilator sim_top_verilator vivado_sim cocotb formal synth synth_vivado clean

all: sim_verilator sim_top_verilator

lint:
	verilator --lint-only -Wall --top-module single_tile_top $(RTL_SRCS)

sim:
	iverilog -g2012 -DIVERILOG -Wall -o sim_1x1_sys.vvp $(RTL_SRCS) tb/tb_single_tile.sv
	vvp sim_1x1_sys.vvp

sim_top:
	iverilog -g2012 -DIVERILOG -Wall -o sim_1x1_top.vvp $(RTL_SRCS) tb/tb_single_tile_top.sv
	vvp sim_1x1_top.vvp

sim_verilator:
	$(VL_SIM) --top-module tb_single_tile --Mdir sim_build_verilator_sys -o sim_1x1_sys $(filter-out rtl/single_tile_top.sv,$(RTL_SRCS)) tb/tb_single_tile.sv
	./sim_build_verilator_sys/sim_1x1_sys

sim_top_verilator:
	$(VL_SIM) --top-module tb_single_tile_top --Mdir sim_build_verilator_top -o sim_1x1_top $(RTL_SRCS) tb/tb_single_tile_top.sv
	./sim_build_verilator_top/sim_1x1_top

vivado_sim:
	vivado -mode batch -source syn/fpga/vivado_sim.tcl

cocotb:
	$(MAKE) -C tb

formal:
	sby -f formal/single_tile.sby

synth:
	yosys -s syn/fpga/yosys_synth.ys

synth_vivado:
	vivado -mode batch -source syn/fpga/vivado_synth.tcl

clean:
	rm -rf sim_1x1_*.vvp sim_build_verilator_* matrix_*.txt *.log *.jou formal/single_tile_bmc* formal/single_tile_cover* formal/single_tile_prove* formal/single_tile build_zedboard_1x1 tb/sim_build tb/results.xml
