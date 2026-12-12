SIM ?= icarus
TOPLEVEL_LANG ?= verilog
VERILOG_SOURCES = \
  $(PWD)/../rtl/tile_pkg.sv \
  $(PWD)/../rtl/reset_sync.sv \
  $(PWD)/../rtl/core_proc.sv \
  $(PWD)/../rtl/l2_bank.sv \
  $(PWD)/../rtl/l2_ctrl.sv \
  $(PWD)/../rtl/l2_mem_adapter.sv \
  $(PWD)/../rtl/l1_mesi_ctrl.sv \
  $(PWD)/../rtl/dir_ctrl.sv \
  $(PWD)/../rtl/home_decode.sv \
  $(PWD)/../rtl/intra_tile_mux.sv \
  $(PWD)/../rtl/nic.sv \
  $(PWD)/../rtl/router.sv \
  $(PWD)/../rtl/cpu_tile.sv \
  $(PWD)/../rtl/single_tile_sys.sv

TOPLEVEL = single_tile_sys
MODULE = test_single_tile_cocotb
COMPILE_ARGS += -g2012

include $(shell cocotb-config --makefiles)/Makefile.sim
