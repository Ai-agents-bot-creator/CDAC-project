# vivado_synth.tcl — Space-in-path-safe non-project Vivado flow for ZedBoard XC7Z020-CLG484-1
# Usage: vivado -mode batch -source syn/fpga/vivado_synth.tcl
#
# NOTE if using Vivado Project Mode GUI instead of this batch script:
#   1. Always quote `$f` with `[list $f]` when setting SystemVerilog type in folders with spaces:
#        foreach f [get_files -of_objects [get_filesets sources_1]] {
#          if {[string match *.sv $f]} { set_property file_type SystemVerilog [get_files [list $f]] }
#        }
#   2. Do NOT stop at `launch_runs synth_1`! `synth_1` is pre-`opt_design` unoptimized RTL LUTs.
#      If using GUI, set Impl Strategy to `Performance_ExplorePostRoutePhysOpt` and run
#      `launch_runs impl_1 -to_step write_bitstream` (or run this batch script).

set script_dir [file dirname [file normalize [info script]]]
set root_dir   [file normalize [file join $script_dir .. ..]]

# Do not truncate repeated messages: we need the real count per warning ID.
set_param messaging.defaultLimit 10000

set part    "xc7z020clg484-1"
set top     "fpga_top"
set out_dir [file join $root_dir build_zedboard]
file mkdir $out_dir

set rtl_rel [list \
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
  rtl/mesh/fpga_top.sv \
]

foreach rf $rtl_rel {
  read_verilog -sv [file join $root_dir $rf]
}

read_xdc [file join $root_dir syn/fpga/zedboard_board.xdc]
read_xdc [file join $root_dir syn/fpga/design.xdc]

synth_design -top $top -part $part -flatten_hierarchy rebuilt
report_utilization -hierarchical -file [file join $out_dir post_synth_util.rpt]
report_ram_utilization -file [file join $out_dir post_synth_ram.rpt]
report_timing_summary -delay_type min_max -max_paths 10 -file [file join $out_dir post_synth_timing.rpt]

opt_design -directive Explore
report_utilization -hierarchical -file [file join $out_dir post_opt_util.rpt]

place_design -directive Explore
phys_opt_design -directive AggressiveExplore
route_design -directive Explore
phys_opt_design -directive AggressiveExplore

report_utilization -hierarchical -file [file join $out_dir post_route_util.rpt]
report_timing_summary -delay_type min_max -max_paths 10 -file [file join $out_dir post_route_timing.rpt]
report_drc -file [file join $out_dir post_route_drc.rpt]
report_methodology -file [file join $out_dir post_route_methodology.rpt]
write_bitstream -force [file join $out_dir ${top}_zedboard.bit]
