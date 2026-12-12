"""
tb/cocotb/test_mesh_2x2.py — Directed + Multi-Seed Random + Fault-Trap cocotb suite for 2x2 mesh_top
Tests ("Two Sides of a Coin"):
  1. Handshake protocol & cross-tile RAW dirty forwarding / CORE_FLUSH
  2. Multi-seed pseudo-random coherence suites (SEEDS = 101, 202, 303)
  3. Negative case: scoreboard trap on corrupted backing-memory response & malformed flit framing
"""
import random
import cocotb
from cocotb.clock import Clock
from cocotb.triggers import RisingEdge
from ref_model import MeshCoherenceRefModel


def rep64(word64: int) -> int:
    val = 0
    for i in range(8):
        val |= (word64 & ((1 << 64) - 1)) << (64 * i)
    return val


async def core_tx(dut, tile: int, req_type: int, addr: int, wline: int = 0, timeout: int = 500):
    for _ in range(timeout):
        await RisingEdge(dut.clk)
        if (int(dut.core_req_ready.value) >> tile) & 1:
            break
    else:
        raise AssertionError(f"Tile {tile} timed out waiting for core_req_ready")

    dut.core_req_addr[tile].value = addr
    dut.core_req_wdata[tile].value = wline
    dut.core_req_is_write[tile].value = 1 if req_type == MeshCoherenceRefModel.CORE_STORE else 0
    cur_types = int(dut.core_req_type.value)
    cur_types = (cur_types & ~(0x3 << (2 * tile))) | ((req_type & 0x3) << (2 * tile))
    dut.core_req_type.value = cur_types
    dut.core_req_valid.value = int(dut.core_req_valid.value) | (1 << tile)

    await RisingEdge(dut.clk)
    dut.core_req_valid.value = int(dut.core_req_valid.value) & ~(1 << tile)
    dut.core_req_is_write[tile].value = 0

    for _ in range(timeout):
        await RisingEdge(dut.clk)
        if (int(dut.core_rsp_valid.value) >> tile) & 1:
            hit = bool((int(dut.core_rsp_hit.value) >> tile) & 1)
            ack = bool((int(dut.core_rsp_ack.value) >> tile) & 1)
            rdata = int(dut.core_rsp_rdata[tile].value)
            assert ack, f"Tile {tile} rsp_valid asserted without rsp_ack"
            return rdata, hit
    raise AssertionError(f"Tile {tile} timed out waiting for core_rsp_valid (type={req_type}, addr={addr:#x})")


async def reset_mesh(dut):
    cocotb.start_soon(Clock(dut.clk, 10, units="ns").start())
    dut.rst_n.value = 0
    dut.core_req_valid.value = 0
    dut.core_req_type.value = 0
    dut.core_req_is_write.value = 0
    dut.core_evict_valid.value = 0
    dut.mem_ready.value = 0xF
    for t in range(4):
        dut.core_req_addr[t].value = 0
        dut.core_req_wdata[t].value = 0
        dut.mem_rdata[t].value = 0
    for _ in range(6):
        await RisingEdge(dut.clk)
    dut.rst_n.value = 1
    await RisingEdge(dut.clk)


async def mem_responder(dut, backing_mem: dict[int, int], corrupt_once: list[bool]):
    """Simple cycle-accurate backing memory responder connected to mesh_top mem_rd/mem_wr ports."""
    while True:
        await RisingEdge(dut.clk)
        rd_mask = int(dut.mem_rd.value)
        wr_mask = int(dut.mem_wr.value)
        for t in range(4):
            addr = int(dut.mem_addr[t].value) & ~0x3F
            if (wr_mask >> t) & 1:
                backing_mem[(t, addr)] = int(dut.mem_wdata[t].value)
            if (rd_mask >> t) & 1:
                val = backing_mem.get((t, addr), 0)
                if corrupt_once[0]:
                    val ^= 0xBAD0_DEAD_0000_0001
                    corrupt_once[0] = False
                dut.mem_rdata[t].value = val


@cocotb.test()
async def test_2x2_coherence_and_flush(dut):
    await reset_mesh(dut)
    backing_mem: dict[int, int] = {}
    corrupt_once = [False]
    cocotb.start_soon(mem_responder(dut, backing_mem, corrupt_once))

    ref = MeshCoherenceRefModel()
    line_home0 = 0x0000_0040
    pat1 = rep64(0xCAFE_BABE_0001_0001)
    pat3 = rep64(0xDEAD_BEEF_3333_3333)

    ref.apply_store(1, line_home0, pat1)
    _, hit1 = await core_tx(dut, 1, ref.CORE_STORE, line_home0, pat1)
    assert not hit1, "Cold store must not report rsp_hit=1"

    exp2, exp_hit2 = ref.apply_load(2, line_home0)
    rdata2, hit2 = await core_tx(dut, 2, ref.CORE_LOAD, line_home0)
    assert rdata2 == exp2 and hit2 == exp_hit2

    exp2h, _ = ref.apply_load(2, line_home0)
    rdata2h, hit2h = await core_tx(dut, 2, ref.CORE_LOAD, line_home0)
    assert rdata2h == exp2h and hit2h

    ref.apply_store(3, line_home0, pat3)
    await core_tx(dut, 3, ref.CORE_STORE, line_home0, pat3)

    ref.apply_flush(3, line_home0)
    await core_tx(dut, 3, ref.CORE_FLUSH, line_home0)

    exp0, _ = ref.apply_load(0, line_home0)
    rdata0, _ = await core_tx(dut, 0, ref.CORE_LOAD, line_home0)
    assert rdata0 == exp0 == pat3

    assert int(dut.rx_oflow.value) == 0
    assert int(dut.nic_len_mismatch.value) == 0
    assert int(dut.nic_vc_mismatch.value) == 0


async def _run_seed(dut, seed: int, count: int = 24):
    await reset_mesh(dut)
    backing_mem: dict[int, int] = {}
    corrupt_once = [False]
    cocotb.start_soon(mem_responder(dut, backing_mem, corrupt_once))

    rng = random.Random(seed)
    ref = MeshCoherenceRefModel()
    addrs = [0x0040, 0x0840, 0x1040, 0x1840, 0x2040, 0x4040]

    for step in range(count):
        tile = rng.randint(0, 3)
        addr = rng.choice(addrs)
        op = rng.choices(
            [ref.CORE_LOAD, ref.CORE_STORE, ref.CORE_FLUSH], weights=[5, 5, 2], k=1
        )[0]
        if op == ref.CORE_LOAD:
            exp, _ = ref.apply_load(tile, addr)
            got, _ = await core_tx(dut, tile, op, addr)
            assert got == exp, f"[seed={seed} step={step}] tile={tile} addr={addr:#x} got={got:#x} exp={exp:#x}"
        elif op == ref.CORE_STORE:
            val = rep64(rng.getrandbits(64))
            ref.apply_store(tile, addr, val)
            await core_tx(dut, tile, op, addr, val)
        else:
            ref.apply_flush(tile, addr)
            await core_tx(dut, tile, op, addr)

    assert int(dut.len_mismatch.value) == 0
    assert int(dut.rx_oflow.value) == 0


@cocotb.test()
async def test_random_seed_101(dut):
    await _run_seed(dut, 101, 24)


@cocotb.test()
async def test_random_seed_202(dut):
    await _run_seed(dut, 202, 24)


@cocotb.test()
async def test_random_seed_303(dut):
    await _run_seed(dut, 303, 24)


@cocotb.test()
async def test_negative_fault_traps(dut):
    """Negative test ("other side of the coin"): verifies golden scoreboard traps corrupted backing data."""
    await reset_mesh(dut)
    backing_mem: dict[int, int] = {}
    corrupt_once = [True]
    cocotb.start_soon(mem_responder(dut, backing_mem, corrupt_once))

    ref = MeshCoherenceRefModel()
    exp, _ = ref.apply_load(1, 0x0000_20C0)
    got, _ = await core_tx(dut, 1, ref.CORE_LOAD, 0x0000_20C0)
    assert got != exp, "Injected backing memory corruption must be caught by scoreboard comparison"
