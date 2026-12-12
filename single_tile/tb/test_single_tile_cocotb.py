"""
single_tile/tb/test_single_tile_cocotb.py — Cocotb suite for 1x1 Standalone single_tile_sys
"""
import random
import cocotb
from cocotb.clock import Clock
from cocotb.triggers import RisingEdge


def rep64(w: int) -> int:
    val = 0
    for i in range(8):
        val |= (w & ((1 << 64) - 1)) << (64 * i)
    return val


async def core_tx(dut, req_type: int, addr: int, wline: int = 0, timeout: int = 400):
    for _ in range(timeout):
        await RisingEdge(dut.clk)
        if int(dut.core_req_ready.value) & 1:
            break
    else:
        raise AssertionError("Timed out waiting for core_req_ready")

    dut.core_req_addr[0].value = addr
    dut.core_req_wdata[0].value = wline
    dut.core_req_is_write.value = 1 if req_type == 1 else 0
    dut.core_req_type.value = req_type & 0x3
    dut.core_req_valid.value = 1
    await RisingEdge(dut.clk)
    dut.core_req_valid.value = 0
    dut.core_req_is_write.value = 0

    for _ in range(timeout):
        await RisingEdge(dut.clk)
        if int(dut.core_rsp_valid.value) & 1:
            assert (int(dut.core_rsp_ack.value) & 1) == 1
            return int(dut.core_rsp_rdata[0].value), bool(int(dut.core_rsp_hit.value) & 1)
    raise AssertionError(f"Timed out waiting for core_rsp_valid (type={req_type}, addr={addr:#x})")


async def mem_responder(dut, mem: dict[int, int]):
    while True:
        await RisingEdge(dut.clk)
        la = int(dut.mem_addr[0].value) & ~0x3F
        if int(dut.mem_wr.value) & 1:
            mem[la] = int(dut.mem_wdata[0].value)
        if int(dut.mem_rd.value) & 1:
            dut.mem_rdata[0].value = mem.get(la, 0)


@cocotb.test()
async def test_1x1_random_and_flush(dut):
    cocotb.start_soon(Clock(dut.clk, 10, units="ns").start())
    mem: dict[int, int] = {}
    dut.rst_n.value = 0
    dut.core_req_valid.value = 0
    dut.core_req_type.value = 0
    dut.core_req_is_write.value = 0
    dut.core_evict_valid.value = 0
    dut.mem_ready.value = 1
    dut.mem_rdata[0].value = 0
    for _ in range(6):
        await RisingEdge(dut.clk)
    dut.rst_n.value = 1
    cocotb.start_soon(mem_responder(dut, mem))

    rng = random.Random(101)
    gold: dict[int, int] = {}
    addrs = [0x0040, 0x0440, 0x0840, 0x1040, 0x2040, 0x0180]
    for _ in range(30):
        a = rng.choice(addrs)
        op = rng.choice([0, 0, 1, 1, 2])
        if op == 0:
            got, _ = await core_tx(dut, 0, a)
            assert got == gold.get(a, 0)
        elif op == 1:
            val = rep64(rng.getrandbits(64))
            gold[a] = val
            await core_tx(dut, 1, a, val)
        else:
            await core_tx(dut, 2, a)
    assert int(dut.rx_oflow.value) == 0
    assert int(dut.len_mismatch.value) == 0
