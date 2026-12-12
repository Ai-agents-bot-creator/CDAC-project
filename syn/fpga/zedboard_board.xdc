# -----------------------------------------------------------------------------
# zedboard_board.xdc — Physical board pinout for Avnet/AMD ZedBoard (XC7Z020-CLG484-1)
# Replaces misnamed zc702_board.xdc from baseline repo.
# Verified against Avnet ZedBoard Master XDC Rev C/D v2:
#   Bank 13 (3.3 V): GCLK (Y9)
#   Bank 33 (3.3 V): LD0..LD3 (T22, T21, U22, U21)
#   Bank 34 (1.8 V): BTNC (P16, active-HIGH when pressed, 0 when released)
#   Bank 35 (1.8 V): SW0  (F22, optional)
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
