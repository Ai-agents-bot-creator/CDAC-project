# tb/cocotb/Makefile — Cocotb coroutine verification targets (Icarus / Verilator)
SIM ?= icarus
TOPLEVEL_LANG ?= verilog

PWD := $(shell pwd)
ROOT := $(abspath $(PWD)/../..)

VERILOG_SOURCES := \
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
	$(ROOT)/rtl/mesh/mesh_top.sv \
	$(ROOT)/rtl/mesh/fpga_top.sv

ifeq ($(SIM),icarus)
  COMPILE_ARGS += -g2012 -DIVERILOG
endif

TEST_TARGET ?= mesh

ifeq ($(TEST_TARGET),fpga)
  TOPLEVEL := fpga_top
  MODULE := test_fpga_top
else
  TOPLEVEL := mesh_top
  MODULE := test_mesh_2x2
endif

include $(shell cocotb-config --makefiles)/Makefile.sim

.PHONY: all_targets
all_targets:
	$(MAKE) TEST_TARGET=mesh
	$(MAKE) TEST_TARGET=fpga
