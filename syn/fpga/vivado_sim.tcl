# vivado_sim.tcl — Space-in-path-safe Vivado XSIM behavioral simulation flow for 2x2 Cache-Coherent NoC
# Works from Vivado batch mode (`vivado -mode batch -source syn/fpga/vivado_sim.tcl`) or Vivado GUI Tcl console.
# NOTE on Vivado GUI ordering:
#   When both tb_mesh_2x2.sv and tb_fpga_top.sv are added to sim_1 in Vivado GUI,
#   Vivado defaults to whichever testbench was added last. Always quote `$f` with `[list $f]`
#   when your project path contains spaces (e.g., `set_property file_type SystemVerilog [get_files [list $f]]`).

set script_dir [file dirname [file normalize [info script]]]
set root_dir   [file normalize [file join $script_dir .. ..]]
set sim_dir    [file join $root_dir build_sim]
file mkdir $sim_dir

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

set rtl_files [list]
foreach rf $rtl_rel {
  lappend rtl_files [file join $root_dir $rf]
}

# Safely mark any open GUI project .sv files without splitting on spaces in directory names
if {[llength [info commands get_filesets]] && ![catch {get_filesets sim_1}]} {
  foreach f [get_files -quiet -of_objects [get_filesets sim_1]] {
    if {[string match *.sv $f]} {
      catch { set_property file_type SystemVerilog [get_files [list $f]] }
    }
  }
}

# Run 1: mesh_top full directed + 3-seed randomized coherence + negative fault-trap suite
if {[llength [info commands get_filesets]] && ![catch {get_filesets sim_1}]} {
  catch { set_property top tb_mesh_2x2 [get_filesets sim_1] }
}
exec xvlog -sv {*}$rtl_files [file join $root_dir tb/sv/tb_mesh_2x2.sv]
exec xelab -debug typical tb_mesh_2x2 -s sim_mesh_2x2
exec xsim sim_mesh_2x2 -runall

# Run 2: ZedBoard fpga_top active-HIGH BTNC reset + self-test + fault-LED trap verification
if {[llength [info commands get_filesets]] && ![catch {get_filesets sim_1}]} {
  catch { set_property top tb_fpga_top [get_filesets sim_1] }
}
exec xvlog -sv {*}$rtl_files [file join $root_dir tb/sv/tb_fpga_top.sv]
exec xelab -debug typical tb_fpga_top -s sim_fpga_top
exec xsim sim_fpga_top -runall
