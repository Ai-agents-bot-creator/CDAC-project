# -----------------------------------------------------------------------------
# design.xdc — Timing, CDC, and I/O constraints for 2x2 Cache-Coherent NoC
# Target: AMD/Avnet ZedBoard XC7Z020-CLG484-1 (100 MHz Y9 -> MMCM 50 MHz fabric)
# -----------------------------------------------------------------------------

# 1. Primary 100 MHz system clock (Vivado auto-derives 50.000 MHz generated clk on u_mmcm/CLKOUT0)
create_clock -period 10.000 -name sys_clk_pin -waveform {0.000 5.000} [get_ports {clk_100mhz}]
set_clock_uncertainty 0.250 [get_clocks {sys_clk_pin}]

# 2. Asynchronous active-HIGH push-button reset (P16 BTNC -> u_rst_sync)
set_property IOSTANDARD LVCMOS18 [get_ports {reset_btn}]
set_false_path -from [get_ports {reset_btn}]

# Preserve two-stage MTBF synchronizer FFs inside reset_sync
set_property ASYNC_REG TRUE [get_cells -hierarchical -filter {NAME =~ *u_rst_sync/rst_sync_meta_reg || NAME =~ *u_rst_sync/rst_sync_q_reg}]
set_property SHREG_EXTRACT NO [get_cells -hierarchical -filter {NAME =~ *u_rst_sync/rst_sync_meta_reg || NAME =~ *u_rst_sync/rst_sync_q_reg}]

# 3. Paired min/max output delays + false-path on async human-visible LED diagnostics
set_output_delay -clock [get_clocks {sys_clk_pin}] -max 2.000 [get_ports {led[*]}]
set_output_delay -clock [get_clocks {sys_clk_pin}] -min -0.500 [get_ports {led[*]}]
set_false_path -to [get_ports {led[*]}]

# 4. Configuration properties
set_property CFGBVS VCCO [current_design]
set_property CONFIG_VOLTAGE 3.3 [current_design]
