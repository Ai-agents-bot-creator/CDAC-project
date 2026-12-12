# -----------------------------------------------------------------------------
# single_tile/syn/fpga/design.xdc — Timing & CDC constraints for Standalone 1x1 Single-Tile Top
# Target: AMD/Avnet ZedBoard XC7Z020-CLG484-1 @ 100.000 MHz
# -----------------------------------------------------------------------------

create_clock -period 10.000 -name sys_clk_pin -waveform {0.000 5.000} [get_ports {clk_100mhz}]
set_clock_uncertainty 0.250 [get_clocks {sys_clk_pin}]

set_property IOSTANDARD LVCMOS18 [get_ports {reset_btn}]
set_false_path -from [get_ports {reset_btn}]

set_property ASYNC_REG TRUE [get_cells -hierarchical -filter {NAME =~ *u_rst_sync/rst_sync_meta_reg || NAME =~ *u_rst_sync/rst_sync_q_reg}]
set_property SHREG_EXTRACT NO [get_cells -hierarchical -filter {NAME =~ *u_rst_sync/rst_sync_meta_reg || NAME =~ *u_rst_sync/rst_sync_q_reg}]

set_output_delay -clock [get_clocks {sys_clk_pin}] -max 2.000 [get_ports {led[*]}]
set_output_delay -clock [get_clocks {sys_clk_pin}] -min -0.500 [get_ports {led[*]}]

set_property CFGBVS VCCO [current_design]
set_property CONFIG_VOLTAGE 3.3 [current_design]
