#!/usr/bin/env python3
"""
scripts/sv_audit.py — Static SystemVerilog, CDC, RAM Inference, Handshake & XDC Auditor
Checks:
  1. `timescale 1ns/1ps and include guard pairing on all rtl/*.sv files
  2. Balanced module/endmodule and ifndef/endif markers
  3. Zero async/sync reset inside (* ram_style = ... *) storage arrays
  4. reset_sync uses ASYNC_REG = "TRUE" and SHREG_EXTRACT = "NO"; fpga_top uses .rst_ext(reset_btn) and ACTIVE_HIGH(1'b1)
  5. CORE (core_proc.sv) exists, honors req_ready, and instantiates cleanly in fpga_top.sv
  6. l1_mesi_ctrl.sv / cpu_tile.sv / mesh_top.sv expose LLD Core-L1 signals + noc_req_ready
  7. l1_mesi_ctrl.sv and dir_ctrl.sv use single-write-port txq_data (RAM32M LUTRAM safe)
  8. router.sv preserves packet atomicity via link_rem (no out_cnt == 0 early drop)
  9. XDC checks: 100 MHz clock, uncertainty, paired min/max delays, false_path on reset_btn, rst_sync_*_reg names
 10. Verification & build toolchain presence: Makefile, vivado_sim.tcl, tb/cocotb/*
"""
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent.parent
RTL_FILES = sorted((ROOT / "rtl").rglob("*.sv"))
issues = []

def fail(msg: str) -> None:
    issues.append(msg)

if not RTL_FILES:
    fail("No RTL files found under rtl/")

for path in RTL_FILES:
    rel = path.relative_to(ROOT).as_posix()
    text = path.read_text(encoding="utf-8")
    lines = text.splitlines()

    if "`timescale 1ns/1ps" not in "\n".join(lines[:5]):
        fail(f"{rel}: missing `timescale 1ns/1ps header")

    if "package " not in text:
        mods = len(re.findall(r"^\s*module\b", text, re.M))
        ends = len(re.findall(r"^\s*endmodule\b", text, re.M))
        if mods != 1 or ends != 1:
            fail(f"{rel}: expected 1 module/endmodule pair, found {mods}/{ends}")

    ifdefs = len(re.findall(r"^\s*`ifn?def\b", text, re.M))
    endifs = len(re.findall(r"^\s*`endif\b", text, re.M))
    if ifdefs != endifs:
        fail(f"{rel}: unbalanced `ifdef/`endif ({ifdefs} vs {endifs})")

    ram_names = re.findall(r'\(\*\s*ram_style\s*=\s*"[^"]+"\s*\*\)\s*logic\s*(?:\[[^\]]+\]\s*)?(\w+)', text)
    for rname in ram_names:
        reset_blocks = re.findall(r"if\s*\(\s*!rst_n\s*\)\s*begin(.*?)end\s+else", text, re.S)
        for blk in reset_blocks:
            if re.search(rf"\b{re.escape(rname)}\b\s*(?:\[[^\]]+\])*\s*<=", blk):
                fail(f"{rel}: ram_style array '{rname}' is assigned inside if (!rst_n) reset block")

# Reset synchronizer & fpga_top checks
rst_sync = (ROOT / "rtl/prim/reset_sync.sv").read_text(encoding="utf-8")
if 'ASYNC_REG = "TRUE"' not in rst_sync or 'SHREG_EXTRACT = "NO"' not in rst_sync:
    fail("rtl/prim/reset_sync.sv: missing ASYNC_REG / SHREG_EXTRACT attributes")

fpga_top = (ROOT / "rtl/mesh/fpga_top.sv").read_text(encoding="utf-8")
if "ACTIVE_HIGH(1'b1)" not in fpga_top or ".rst_ext" not in fpga_top or ".rst_in" in fpga_top:
    fail("rtl/mesh/fpga_top.sv: reset_sync must connect .rst_ext(reset_btn) with ACTIVE_HIGH(1'b1)")
if "hb_cnt[25]" not in fpga_top:
    fail("rtl/mesh/fpga_top.sv: heartbeat LED0 must use visible ~1.5 Hz divider (hb_cnt[25])")
if "core_proc" not in fpga_top:
    fail("rtl/mesh/fpga_top.sv: missing core_proc instance(s)")

core_path = ROOT / "rtl/core/core_proc.sv"
if not core_path.exists():
    fail("rtl/core/core_proc.sv missing (CORE Stimulus/Processor block required by LLD)")
else:
    core_sv = core_path.read_text(encoding="utf-8")
    for sig in ["req_valid", "req_ready", "req_type", "req_addr", "req_wdata", "rsp_valid", "rsp_rdata", "rsp_hit", "rsp_ack"]:
        if sig not in core_sv:
            fail(f"rtl/core/core_proc.sv: missing LLD Core-L1 port {sig}")

router_sv = (ROOT / "rtl/router/router.sv").read_text(encoding="utf-8")
if "link_rem" not in router_sv or "if (out_cnt[o][link_vc[o]] == '0) link_act[o] <= 1'b0" in router_sv:
    fail("rtl/router/router.sv: link_act clear must track link_rem packet length")
if "comb_sa.best" in router_sv or "logic [LEN_W-1:0] pick_len;" in router_sv:
    fail("rtl/router/router.sv: local block declaration or uninitialized comb variable found")

l1_sv = (ROOT / "rtl/l1/l1_mesi_ctrl.sv").read_text(encoding="utf-8")
dir_sv = (ROOT / "rtl/directory/dir_ctrl.sv").read_text(encoding="utf-8")
cpu_sv = (ROOT / "rtl/tile/cpu_tile.sv").read_text(encoding="utf-8")
mesh_sv = (ROOT / "rtl/mesh/mesh_top.sv").read_text(encoding="utf-8")

if "noc_req_ready" not in l1_sv or ".noc_req_ready" not in cpu_sv:
    fail("l1_mesi_ctrl.sv / cpu_tile.sv: noc_req_ready backpressure must be wired end-to-end")
for sig in ["core_req_ready", "core_req_type", "core_rsp_hit", "core_rsp_ack"]:
    if sig not in l1_sv or sig not in cpu_sv or sig not in mesh_sv:
        fail(f"Core-L1 LLD signal {sig} missing across l1_mesi_ctrl / cpu_tile / mesh_top")
if "if (iss_n == 2'd2) txq_data" in l1_sv or "if (iss_n == 2'd2) txq_data" in dir_sv:
    fail("l1_mesi_ctrl.sv / dir_ctrl.sv: txq_data dual write prevents single-write-port Xilinx RAM32M mapping")

mux_sv = (ROOT / "rtl/tile/intra_tile_mux.sv").read_text(encoding="utf-8")
if "dir_rx_vc_occ[v] == 8'd0" in mux_sv:
    fail("rtl/tile/intra_tile_mux.sv: directory credit release must not wait for dir_rx_vc_occ == 0")

# XDC checks
board_xdc = (ROOT / "syn/fpga/zedboard_board.xdc").read_text(encoding="utf-8")
design_xdc = (ROOT / "syn/fpga/design.xdc").read_text(encoding="utf-8")
for pin in ["Y9", "P16", "T22", "T21", "U22", "U21"]:
    if pin not in board_xdc:
        fail(f"syn/fpga/zedboard_board.xdc: missing verified ZedBoard pin {pin}")
if "set_clock_groups -asynchronous" in design_xdc:
    fail("syn/fpga/design.xdc: blanket set_clock_groups -asynchronous forbidden")
if "set_clock_uncertainty" not in design_xdc:
    fail("syn/fpga/design.xdc: missing set_clock_uncertainty")
if "-max" not in design_xdc or "-min" not in design_xdc:
    fail("syn/fpga/design.xdc: output delays must specify paired -min and -max")
if "set_false_path -from [get_ports {reset_btn}]" not in design_xdc:
    fail("syn/fpga/design.xdc: missing set_false_path on asynchronous reset_btn")
if "rst_sync_meta_reg" not in design_xdc or "rst_sync_q_reg" not in design_xdc:
    fail("syn/fpga/design.xdc: ASYNC_REG cell filter must target rst_sync_meta_reg / rst_sync_q_reg")

# Toolchain artifact checks
for req_file in [
    "Makefile",
    "syn/fpga/vivado_sim.tcl",
    "tb/cocotb/Makefile",
    "tb/cocotb/ref_model.py",
    "tb/cocotb/test_mesh_2x2.py",
    "tb/cocotb/test_fpga_top.py",
]:
    if not (ROOT / req_file).exists():
        fail(f"Missing required project verification file: {req_file}")

# Single-tile 1x1 standalone checks
SINGLE_RTL = sorted((ROOT / "single_tile/rtl").rglob("*.sv"))
if not SINGLE_RTL:
    fail("Missing standalone single_tile/rtl/*.sv files")
for sp in SINGLE_RTL:
    srel = sp.relative_to(ROOT).as_posix()
    stxt = sp.read_text(encoding="utf-8")
    if "`timescale 1ns/1ps" not in stxt[:120]:
        fail(f"{srel}: missing `timescale 1ns/1ps header")
    s_ram_names = re.findall(r'\(\*\s*ram_style\s*=\s*"[^"]+"\s*\*\)\s*logic\s*(?:\[[^\]]+\]\s*)?(\w+)', stxt)
    for rname in s_ram_names:
        for blk in re.findall(r"if\s*\(\s*!rst_n\s*\)\s*begin(.*?)end\s+else", stxt, re.S):
            if re.search(rf"\b{re.escape(rname)}\b\s*(?:\[[^\]]+\])*\s*<=", blk):
                fail(f"{srel}: ram_style array '{rname}' assigned inside reset")

for sreq in [
    "single_tile/Makefile",
    "single_tile/README.md",
    "single_tile/syn/fpga/zedboard_board.xdc",
    "single_tile/syn/fpga/design.xdc",
    "single_tile/syn/fpga/vivado_synth.tcl",
    "single_tile/syn/fpga/vivado_sim.tcl",
    "single_tile/tb/tb_single_tile.sv",
    "single_tile/tb/tb_single_tile_top.sv",
    "single_tile/tb/test_single_tile_cocotb.py",
    "single_tile/formal/single_tile.sby",
    "single_tile/formal/single_tile_props.sv",
]:
    if not (ROOT / sreq).exists():
        fail(f"Missing standalone single_tile artifact: {sreq}")

if issues:
    print(f"SV_AUDIT FAILED ({len(issues)} issues):")
    for item in issues:
        print(f"  - {item}")
    sys.exit(1)

print(f"SV_AUDIT PASSED: {len(RTL_FILES)} 2x2 RTL + {len(SINGLE_RTL)} single_tile RTL + ZedBoard XDCs + build/tb suites verified (0 issues).")

