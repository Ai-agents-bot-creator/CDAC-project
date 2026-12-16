# tb/independent/Makefile - independent 2x2 coherence testbench
# Usage:
#   make            # one run, SEED=1, 600 random ops, all phases
#   make SEED=7 OPS=2000
#   make seeds N=100
#   make MODE=1     # bitmask of phases (1 basic, 2 false sharing, 4 one line,
#                   #   8 random, 16 reset-in-traffic, 32 memory-busy)
# Requires Verilator (the repo RTL does not elaborate on Icarus 13).
SHELL    := /bin/bash
ROOT     := $(abspath ../..)
BUILD    := $(ROOT)/tb/independent/sim_build
SEED     ?= 1
OPS      ?= 600
MODE     ?= 255
EXTRA    ?=
N        ?= 100
VL_JOBS  ?= 0
VL_CFLAGS ?=

RTL := \
	$(ROOT)/rtl/pkg/tile_pkg.sv \
	$(ROOT)/rtl/prim/reset_sync.sv \
	$(ROOT)/rtl/core/core_proc.sv \
	$(ROOT)/rtl/l2/l2_bank.sv \
	$(ROOT)/rtl/l2/l2_ctrl.sv \
	$(ROOT)/rtl/l2/l2_mem_adapter.sv \
	$(ROOT)/rtl/l1/l1_mesi_ctrl.sv \
	$(ROOT)/rtl/directory/dir_ctrl.sv \
	$(ROOT)/rtl/tile/home_decode.sv \
	$(ROOT)/rtl/tile/intra_tile_mux.sv \
	$(ROOT)/rtl/nic/nic.sv \
	$(ROOT)/rtl/router/router.sv \
	$(ROOT)/rtl/tile/cpu_tile.sv \
	$(ROOT)/rtl/mesh/fpga_mem.sv \
	$(ROOT)/rtl/mesh/mesh_top.sv

VL := verilator --binary --timing -j $(VL_JOBS) $(if $(VL_CFLAGS),--CFLAGS "$(VL_CFLAGS)",) -DIVERILOG -Wno-fatal --public-flat-rw

.PHONY: all run build seeds router_age mux_prio dir_unit l1_victim wb_guard nic_hol reset_leds clean

all: run

build: $(RTL) tb_independent.sv
	$(VL) --top-module tb_independent -Mdir $(BUILD) -o sim_independent $(RTL) tb_independent.sv

router_age:
	$(VL) --top-module tb_router_age -Mdir $(BUILD)_ra -o sim_ra $(ROOT)/rtl/pkg/tile_pkg.sv $(ROOT)/rtl/router/router.sv tb_router_age.sv
	$(BUILD)_ra/sim_ra

mux_prio:
	$(VL) --top-module tb_mux_prio -Mdir $(BUILD)_mp -o sim_mp $(ROOT)/rtl/pkg/tile_pkg.sv $(ROOT)/rtl/tile/home_decode.sv $(ROOT)/rtl/tile/intra_tile_mux.sv tb_mux_prio.sv
	$(BUILD)_mp/sim_mp

run: build
	$(BUILD)/sim_independent +SEED=$(SEED) +OPS=$(OPS) +MODE=$(MODE) $(EXTRA)

seeds: build
	@fail=0; pass=0; \
	for s in $$(seq 1 $(N)); do \
	  if $(BUILD)/sim_independent +SEED=$$s +OPS=$(OPS) +MODE=$(MODE) $(EXTRA) > /tmp/indep_$$s.log 2>&1; then \
	    pass=$$((pass+1)); \
	  else \
	    fail=$$((fail+1)); echo "SEED $$s FAILED"; grep -E "MISMATCH|timeout|violated|DROPPED|health" /tmp/indep_$$s.log | head -2; \
	  fi; \
	done; \
	echo "SEEDS: pass=$$pass fail=$$fail of $(N)"; exit $$fail

dir_unit:
	$(VL) --top-module tb_dir_unit -Mdir $(BUILD)_du -o sim_du $(ROOT)/rtl/pkg/tile_pkg.sv $(ROOT)/rtl/directory/dir_ctrl.sv tb_dir_unit.sv
	$(BUILD)_du/sim_du

l1_victim:
	$(VL) --top-module tb_l1_victim -Mdir $(BUILD)_lv -o sim_lv $(ROOT)/rtl/pkg/tile_pkg.sv $(ROOT)/rtl/l1/l1_mesi_ctrl.sv tb_l1_victim.sv
	$(BUILD)_lv/sim_lv

wb_guard:
	$(VL) --top-module tb_wb_guard -Mdir $(BUILD)_wg -o sim_wg $(ROOT)/rtl/pkg/tile_pkg.sv $(ROOT)/rtl/l2/l2_mem_adapter.sv tb_wb_guard.sv
	$(BUILD)_wg/sim_wg

reset_leds:
	$(VL) --top-module tb_reset_leds -Mdir $(BUILD)_rl -o sim_rl $(RTL) $(ROOT)/rtl/mesh/fpga_top.sv tb_reset_leds.sv
	$(BUILD)_rl/sim_rl

nic_hol:
	$(VL) --top-module tb_nic_hol -Mdir $(BUILD)_nh -o sim_nh $(ROOT)/rtl/pkg/tile_pkg.sv $(ROOT)/rtl/nic/nic.sv tb_nic_hol.sv
	$(BUILD)_nh/sim_nh

clean:
	rm -rf $(BUILD) $(BUILD)_ra $(BUILD)_mp $(BUILD)_du $(BUILD)_lv $(BUILD)_wg $(BUILD)_nh $(BUILD)_rl
