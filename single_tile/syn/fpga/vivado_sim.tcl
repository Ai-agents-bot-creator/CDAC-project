# single_tile/syn/fpga/vivado_sim.tcl — Vivado XSIM Simulation for 1x1 Standalone Tile
set rtl_files [list \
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
  rtl/single_tile_top.sv \
]

if {[llength [info commands get_filesets]]} {
  catch { set_property top tb_single_tile [get_filesets sim_1] }
}
exec xvlog -sv {*}$rtl_files tb/tb_single_tile.sv
exec xelab -debug typical tb_single_tile -s sim_1x1_sys
exec xsim sim_1x1_sys -runall

if {[llength [info commands get_filesets]]} {
  catch { set_property top tb_single_tile_top [get_filesets sim_1] }
}
exec xvlog -sv {*}$rtl_files tb/tb_single_tile_top.sv
exec xelab -debug typical tb_single_tile_top -s sim_1x1_top
exec xsim sim_1x1_top -runall
