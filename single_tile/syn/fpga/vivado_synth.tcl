# single_tile/syn/fpga/vivado_synth.tcl — Standalone 1x1 ZedBoard Implementation & Bitstream Flow
set part "xc7z020clg484-1"
set top  "single_tile_top"
set out_dir "build_zedboard_1x1"
file mkdir $out_dir

read_verilog -sv {
  rtl/tile_pkg.sv
  rtl/reset_sync.sv
  rtl/core_proc.sv
  rtl/l2_bank.sv
  rtl/l2_ctrl.sv
  rtl/l2_mem_adapter.sv
  rtl/l1_mesi_ctrl.sv
  rtl/dir_ctrl.sv
  rtl/home_decode.sv
  rtl/intra_tile_mux.sv
  rtl/nic.sv
  rtl/router.sv
  rtl/cpu_tile.sv
  rtl/fpga_mem.sv
  rtl/single_tile_sys.sv
  rtl/single_tile_top.sv
}

read_xdc syn/fpga/zedboard_board.xdc
read_xdc syn/fpga/design.xdc

synth_design -top $top -part $part -flatten_hierarchy rebuilt
report_utilization -hierarchical -file $out_dir/post_synth_util.rpt
report_ram_utilization -file $out_dir/post_synth_ram.rpt

opt_design -directive ExploreArea
place_design -directive Explore
phys_opt_design
route_design

report_utilization -hierarchical -file $out_dir/post_route_util.rpt
report_timing_summary -delay_type min_max -max_paths 10 -file $out_dir/post_route_timing.rpt
report_drc -file $out_dir/post_route_drc.rpt
write_bitstream -force $out_dir/${top}_zedboard.bit
