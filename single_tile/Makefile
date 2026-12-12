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

.PHONY: all sim sim_top vivado_sim cocotb formal synth synth_vivado clean

all: sim sim_top

sim:
	iverilog -g2012 -DIVERILOG -Wall -o sim_1x1_sys.vvp $(RTL_SRCS) tb/tb_single_tile.sv
	vvp sim_1x1_sys.vvp

sim_top:
	iverilog -g2012 -DIVERILOG -Wall -o sim_1x1_top.vvp $(RTL_SRCS) tb/tb_single_tile_top.sv
	vvp sim_1x1_top.vvp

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
	rm -rf sim_1x1_*.vvp matrix_*.txt *.log *.jou formal/single_tile_* build_zedboard_1x1 tb/sim_build tb/results.xml
