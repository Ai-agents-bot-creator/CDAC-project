# -----------------------------------------------------------------------------
# single_tile/syn/fpga/zedboard_board.xdc — Physical board pinout for ZedBoard (XC7Z020-CLG484-1)
# -----------------------------------------------------------------------------

# 100 MHz Single-Ended GCLK Oscillator (Bank 13)
set_property PACKAGE_PIN Y9   [get_ports {clk_100mhz}]

# User LEDs LD0..LD3 (Bank 33)
set_property PACKAGE_PIN T22  [get_ports {led[0]}]
set_property PACKAGE_PIN T21  [get_ports {led[1]}]
set_property PACKAGE_PIN U22  [get_ports {led[2]}]
set_property PACKAGE_PIN U21  [get_ports {led[3]}]

# Center Push Button BTNC (Bank 34, Active-HIGH)
set_property PACKAGE_PIN P16  [get_ports {reset_btn}]

# Explicit port IOSTANDARD constraints (avoids [Vivado 12-584] empty get_iobanks query during early synth)
set_property IOSTANDARD LVCMOS33 [get_ports {led[*]}]
set_property IOSTANDARD LVCMOS33 [get_ports {clk_100mhz}]
set_property IOSTANDARD LVCMOS18 [get_ports {reset_btn}]
