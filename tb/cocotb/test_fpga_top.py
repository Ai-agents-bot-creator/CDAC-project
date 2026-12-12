"""
tb/cocotb/test_fpga_top.py — ZedBoard Hardware Wrapper cocotb verification ("Two Sides of a Coin")
Verifies:
  1. Active-HIGH BTNC reset_btn=1 asserts internal rst_n=0 and clears LED1 PASS
  2. Releasing BTNC (reset_btn=0) releases reset cleanly and passes self-test (led == 4'b101x)
  3. Negative case: holding reset_btn=1 (simulating active-LOW miswiring) holds PASS LED=0
"""
import cocotb
from cocotb.clock import Clock
from cocotb.triggers import RisingEdge


@cocotb.test()
async def test_zedboard_reset_and_selftest(dut):
    cocotb.start_soon(Clock(dut.clk_100mhz, 10, units="ns").start())

    dut.reset_btn.value = 1
    for _ in range(6):
        await RisingEdge(dut.clk_100mhz)

    assert int(dut.led.value) & 0x2 == 0, "PASS LED must stay low under active-HIGH BTNC reset"

    dut.reset_btn.value = 0
    for _ in range(350):
        await RisingEdge(dut.clk_100mhz)
        led_val = int(dut.led.value)
        if led_val & 0x2:
            assert (led_val & 0x4) == 0, f"Unexpected fault LED asserted: led={led_val:#06b}"
            assert (led_val & 0x8) == 0x8, f"Expected legal 2x2 LED3=1: led={led_val:#06b}"
            return

    raise AssertionError(f"Timed out waiting for ZedBoard PASS LED (led={int(dut.led.value):#06b})")


@cocotb.test()
async def test_zedboard_negative_reset_polarity_trap(dut):
    """Negative case: active-HIGH BTNC held at 1 must stall self-test (LED1=0)."""
    cocotb.start_soon(Clock(dut.clk_100mhz, 10, units="ns").start())

    dut.reset_btn.value = 1
    for _ in range(40):
        await RisingEdge(dut.clk_100mhz)
        assert (int(dut.led.value) & 0x2) == 0, "Self-test cannot pass while BTNC reset_btn=1"
