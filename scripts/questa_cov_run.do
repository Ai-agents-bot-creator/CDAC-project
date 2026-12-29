# scripts/questa_cov_run.do
# Turnkey QuestaSim 2024.1 multi-TB Code (-cover bcesft) + Functional (covergroup)
# Coverage Merge, Waiver & HTML Report Flow for cdac_project_fix_v2.
#
# Run from cdac_project_fix_v2/:
#   vsim -c -do scripts/questa_cov_run.do

onbreak {resume}
onerror {puts "WARNING: Command returned an error — continuing remaining steps."; resume}

file mkdir ucdb
file mkdir cov_reports
file delete -force covhtml_raw
file delete -force covhtml_final
if {[file exists work_cov]} {
    vdel -all -lib work_cov
}
vlib work_cov

# ----------------------------------------------------------------------------
# 1. Compile 2x2 RTL (with -svinputport=compat to silence vlog-13314 notices)
# ----------------------------------------------------------------------------
set RTL_SRCS {
    rtl/pkg/tile_pkg.sv
    rtl/prim/reset_sync.sv
    rtl/core/core_proc.sv
    rtl/l1/l1_mesi_ctrl.sv
    rtl/l2/l2_bank.sv
    rtl/l2/l2_ctrl.sv
    rtl/l2/l2_mem_adapter.sv
    rtl/directory/dir_ctrl.sv
    rtl/nic/nic.sv
    rtl/router/router.sv
    rtl/tile/home_decode.sv
    rtl/tile/intra_tile_mux.sv
    rtl/tile/cpu_tile.sv
    rtl/mesh/fpga_mem.sv
    rtl/mesh/mesh_top.sv
    rtl/mesh/fpga_top.sv
}

vlog -sv -work work_cov -svinputport=compat -cover bcesft {*}$RTL_SRCS

# Compile non-intrusive functional coverage bind module wrapped in a top module
# so QuestaSim always elaborates it when passed alongside mesh-level TBs.
set bf [open "cov_reports/noc_func_cov_bind.sv" w]
puts $bf "module noc_func_cov_bind_top;"
puts $bf "  bind mesh_top noc_func_cov u_noc_func_cov (.*);"
puts $bf "endmodule"
close $bf
vlog -sv -work work_cov -svinputport=compat tb/sv/noc_func_cov.sv cov_reports/noc_func_cov_bind.sv

# Compile all compatible SV testbenches (system + directed + independent + 7 unit TBs)
set TB_SRCS {
    tb/sv/tb_mesh_2x2.sv
    tb/sv/tb_mesh_cov_extra.sv
    tb/sv/tb_fpga_top.sv
    tb/independent/tb_independent.sv
    tb/independent/tb_router_age.sv
    tb/independent/tb_mux_prio.sv
    tb/independent/tb_nic_vc.sv
    tb/independent/tb_dir_unit.sv
    tb/independent/tb_l1_victim.sv
    tb/independent/tb_wb_guard.sv
    tb/independent/tb_reset_leds.sv
}
vlog -sv -work work_cov -svinputport=compat {*}$TB_SRCS

# ----------------------------------------------------------------------------
# 2. Helper procedure: run a testbench and save its UCDB
# ----------------------------------------------------------------------------
proc run_cov_tb {top ucdb_file {plusargs ""} {extra_vsim_args ""}} {
    puts "=== Running $top $plusargs $extra_vsim_args -> $ucdb_file ==="
    set cmd [list vsim -c -coverage -voptargs="+acc" work_cov.$top]
    foreach ea $extra_vsim_args {
        lappend cmd $ea
    }
    foreach pa $plusargs {
        lappend cmd $pa
    }
    eval $cmd
    coverage save -onexit $ucdb_file
    run -all
    quit -sim
}

# System & coverage-closure suites (pass noc_func_cov_bind_top so cg_tile_coh_T0..T3 bind)
run_cov_tb tb_mesh_2x2       ucdb/tb_mesh_2x2.ucdb       ""                           {work_cov.noc_func_cov_bind_top}
run_cov_tb tb_mesh_cov_extra ucdb/tb_mesh_cov_extra.ucdb ""                           {work_cov.noc_func_cov_bind_top}
run_cov_tb tb_fpga_top       ucdb/tb_fpga_top.ucdb       ""                           {work_cov.noc_func_cov_bind_top}

# Constrained-random stress suite (all 8 modes, 2 seeds)
run_cov_tb tb_independent    ucdb/tb_indep_s1.ucdb       {+SEED=1 +OPS=1000 +MODE=255} {work_cov.noc_func_cov_bind_top}
run_cov_tb tb_independent    ucdb/tb_indep_s2.ucdb       {+SEED=2 +OPS=1000 +MODE=255} {work_cov.noc_func_cov_bind_top}

# Focused unit testbenches (-suppress 7061 only for tb_dir_unit procedural force)
run_cov_tb tb_router_age     ucdb/tb_router_age.ucdb
run_cov_tb tb_mux_prio       ucdb/tb_mux_prio.ucdb
run_cov_tb tb_nic_vc         ucdb/tb_nic_vc.ucdb
run_cov_tb tb_dir_unit       ucdb/tb_dir_unit.ucdb "" {-suppress 7061}
run_cov_tb tb_l1_victim      ucdb/tb_l1_victim.ucdb
run_cov_tb tb_wb_guard       ucdb/tb_wb_guard.ucdb
run_cov_tb tb_reset_leds     ucdb/tb_reset_leds.ucdb

# ----------------------------------------------------------------------------
# 3. Merge all UCDBs into one unified database (RAW UNWAIVED)
# ----------------------------------------------------------------------------
set UCDB_LIST [glob -nocomplain ucdb/tb_*.ucdb]
eval vcover merge -strip 0 ucdb/merged_all.ucdb $UCDB_LIST

# 3a. Raw UNWAIVED merged reports (kept strictly separate from waived results)
vcover report -du=* -codeAll -cvg -output cov_reports/raw_merged_summary.txt ucdb/merged_all.ucdb
vcover report -details -du=* -codeAll -output cov_reports/raw_merged_details.txt ucdb/merged_all.ucdb
vcover report -cvg -details -output cov_reports/functional_cov_summary.txt ucdb/merged_all.ucdb
vcover report -html -details -output covhtml_raw ucdb/merged_all.ucdb

# ----------------------------------------------------------------------------
# 4. Apply audited Bucket-B exclusions and save final waived UCDB + reports
# ----------------------------------------------------------------------------
vsim -c -viewcov ucdb/merged_all.ucdb
do scripts/questa_cov_exclusions.do
coverage save ucdb/merged_waived.ucdb
quit -sim

vcover report -du=* -codeAll -cvg -output cov_reports/final_waived_summary.txt ucdb/merged_waived.ucdb
vcover report -details -du=* -codeAll -output cov_reports/final_waived_details.txt ucdb/merged_waived.ucdb
vcover report -html -details -output covhtml_final ucdb/merged_waived.ucdb

puts "=== DONE ==="
puts "Raw merged summary   : cov_reports/raw_merged_summary.txt"
puts "Raw merged details   : cov_reports/raw_merged_details.txt"
puts "Raw HTML report      : covhtml_raw/index.html"
puts "Functional covergroup: cov_reports/functional_cov_summary.txt"
puts "Final waived summary : cov_reports/final_waived_summary.txt"
puts "Final waived details : cov_reports/final_waived_details.txt"
puts "Waived HTML report   : covhtml_final/index.html"
quit -f
