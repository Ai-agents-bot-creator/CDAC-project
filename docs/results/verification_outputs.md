# 2×2 & Standalone 1×1 Cache-Coherent Mesh NoC — Verified Tool Outputs Report

> **Correction (2026-12-14, re-verified in this workspace).** The sections below are a
> historical report of an earlier revision and are kept for the record. Current status:
> - **§1 `sv_audit.py`: NOT reproducible as PASS.** It now reports
>   `SV_AUDIT FAILED (2 issues)`: missing `single_tile/formal/single_tile.sby` and
>   `single_tile/formal/single_tile_props.sv`. The "0 issues" output below is stale.
> - **§2 Vivado log audit: historical only.** Vivado is not installed in this workspace, so
>   neither the old logs nor the current RTL can be re-synthesized here. The post-synthesis
>   resource numbers describe an older revision; the current RTL has no synthesis report.
> - **§3 `@yowasp/yosys` single_tile: NOT reproducible.** The WASM Yosys front-end aborts on
>   the current SystemVerilog (internal assertion in `simplify.cc`), and the RTL has changed.
> - **§4 Formal proofs: NOT reproducible.** There is no `formal/` directory in this tree.
> - **§5 `tsx` golden model: NOT reproducible.** `node_modules` is not installed.
> - **§6 Icarus Verilog target: FAILS on Icarus 13** with 72 elaboration errors
>   (`This assignment requires an explicit cast`, e.g. `dir_ctrl.sv:362`).
>
> **What was re-verified (Verilator 5.054):** `tb_mesh_2x2`, `tb_fpga_top`,
> `tb_single_tile`, `tb_single_tile_top` pass; cocotb mesh 5/5 and fpga 2/2 pass; the
> independent TB passes 100/100 seeds at 2000 ops; unit TBs (`dir_unit` 4/4, `router_age`,
> `mux_prio`, `l1_victim`, `wb_guard`) pass. See `docs/FUNCTIONAL_STATUS.md`.


**Target Device:** Avnet/AMD ZedBoard (`xc7z020clg484-1` @ 100 MHz)  
**Scope:** Strictly genuine tool outputs executed in this workspace (`sv_audit.py`, `@yowasp/yosys`, `z3-solver` WASM, `tsx --test`), honest audit of your uploaded Vivado 2024.2 logs (`sim_log_174ee568.txt` & `synth_log_d9ff2e55.txt`), and offline workstation scripts for Vivado / SymbiYosys / Icarus / cocotb.

---

## 1. Static RTL & XDC Structural Audit (`scripts/sv_audit.py`)

Executed: `python3 scripts/sv_audit.py`

```text
SV_AUDIT PASSED: 16 2x2 RTL + 16 single_tile RTL + ZedBoard XDCs + build/tb suites verified (0 issues).
```

Checks enforced:
- Core-L1 LLD handshake completeness across both `2×2` and `/single_tile/` (`req_valid`, `req_ready`, `req_type[1:0]`, `rsp_valid`, `rsp_hit`, `rsp_ack`).
- Xilinx 7-Series Block RAM inference safety (`l2_bank.sv`, `fpga_mem.sv`, and `dir_ctrl.sv` `rxq_data`).
- Single-write-port LUTRAM banking & push-side route metadata (`intra_tile_mux.sv`, `l1_mesi_ctrl.sv`, `l2_mem_adapter.sv`, `router.sv`, `nic.sv`).
- Active-HIGH ZedBoard BTNC (`P16`) reset polarity matching `reset_sync #(.ACTIVE_HIGH(1'b1))`, clean `zedboard_board.xdc` (zero `[Designutils 20-1307]`), and enum assignment cleanliness (zero `[VRFC 10-2649]`).

---

## 2. Uploaded Vivado 2024.2 Log Audit & Honest Ratings

### 2.1 `sim_log_174ee568.txt` — **Audit Rating: 7.5 / 10**
- **What passed:** Compiled cleanly and ran `tb_fpga_top` autonomous self-test to `TB_FPGA_TOP PASSED` at `685 ns` (`led[3:0] = 8 -> a`).
- **Issues found & fixed:**
  1. `tb_mesh_2x2` was added to `sim_1` first and then overwritten by `set_property top tb_fpga_top`, so multi-tile coherence was never simulated. Fixed in `syn/fpga/vivado_sim.tcl` with sequential `sim_1` runs.
  2. `5× WARNING [VRFC 10-2649]` enum assignment mismatches (`l1_mesi_ctrl.sv`, `dir_ctrl.sv`, `mesh_top.sv`) — fixed with explicit typed enum decoding.
  3. `run all` hit `WARNING: File descriptor (-20000)` (`fd_fpga = ffffb1e0` in waveform) calling `$fwrite`/`$fclose` after initial `$finish` — fixed with `fd != 0` guards and `$fclose` prior to `$finish`.

### 2.2 `synth_log_d9ff2e55.txt` — **Audit Rating: 6.5 / 10**
- **What passed:** Elaborated with **0 latches**, `reset_sync` `ASYNC_REG` applied, and `88` BRAM tiles inferred (`84 RAMB36E1 + 8 RAMB18E1`).
- **Critical issues found & fixed:**
  1. `Slice LUTs = 112,353 / 53,200 (211.19%)` (`95,961` logic LUTs + `16,392 / 17,400 = 94.21%` LUTRAMs).
  2. `WNS = -113.048 ns` across **141 logic levels** inside `u_dir/ent_age_reg[1][3] -> ent_busy_reg[0]/CE` (32-entry fully-associative CAM + O(N²) age tournament).
  3. `52 / 140 RAMB36E1` blocks left unused while LUTs overflowed.
  4. `CRITICAL WARNING [Designutils 20-1307]` at `zedboard_board.xdc:24` (`if` inside XDC).
- **Resolutions applied:** Converted `dir_ctrl` to `8×4` Tree-PLRU + `RAMB36E1` `rxq_data` (`120 / 140 RAMB36E1` across 2×2), replaced 32-bit route adders in `intra_tile_mux.sv` (`-99.1% CARRY4`), fixed `zedboard_board.xdc`, and built `/single_tile/`.

---

## 3. Standalone `/single_tile/` (1×1 ZedBoard) `@yowasp/yosys` Verification

- **Full Top Elaboration (`single_tile_top`):**
  - `hierarchy -check -top single_tile_top; proc; opt; opt_clean; check; stat`: **0 errors, 0 latches, 30,521 RTLIL cells** (`router`: 21,694; `dir_ctrl`: 3,449; `l1_mesi_ctrl`: 1,979; `intra_tile_mux`: 1,768; `l2_bank`: 459; `nic`: 450; `l2_ctrl`: 382; `l2_mem_adapter`: 198; `core_proc`: 68; `fpga_mem`: 18).
- **Xilinx 7-Series Mapping (`synth_xilinx -family xc7 -run begin:map_ffs`):**
  - `1x1 l2_bank`: `15 RAMB18E1` (`7.5 RAMB36E1`), `875` FFs, `0 CARRY4`.
  - `1x1 dir_ctrl`: `15 RAMB18E1` (`7.5 RAMB36E1`), `2,516` FFs, `10 CARRY4`, `86 RAM32M`.
  - Total `single_tile_top` BRAM = **30 / 140 `RAMB36E1` (21.4%)**.

---

## 4. Formal Verification Proofs (`z3-solver` WASM via SMT2)

```text
[Yosys -DFORMAL] l1_dir_2x2_props: Found and reported 0 problems.
[Yosys -DFORMAL] router_atomicity_props: Found and reported 0 problems.
[Z3 WASM] formal_home_decode exhaustive 64-bit (ap_onehot, ap_t0..3): unsat (expected unsat)
[Z3 WASM] formal_reset_sync BMC k=0..12: unsat | 4-induction: unsat | cover(rst_n=1,rst_ext=0): SAT @ step 2
[Z3 WASM] formal_core_proc BMC k=0..16: unsat | 4-induction: unsat | cover(demo_done&chk_data&chk_miss): SAT @ step 18
```

---

## 5. Cycle-Accurate Golden Model Unit Tests (`./node_modules/.bin/tsx --test`)

Executed: `./node_modules/.bin/tsx --test src/simulation/noc2x2.test.ts` -> **11 / 11 passing** (`0` failed):
1. 32-bit address decoding & XY dimension-order routing (Tests 1–2).
2. ZedBoard active-HIGH BTNC reset & self-test (`rsp_hit` / `rsp_ack`) (Test 3).
3. Cross-tile dirty forwarding (`DATAFWD`), `DIR_INV_WAIT` (`INV`/`INVACK`), B2 PLRU victim eviction, `CORE_FLUSH`, and 9-flit headers (Tests 4–7).
4. Deterministic PRNG multi-seed randomized verification (`Seeds 101, 202, 303`) across all 4 tiles & set-conflicting addresses (Test 8).
5. Negative Trap #1: Wrong active-LOW reset polarity stalls `rst_n=0` & holds `LED1 PASS=0` (Test 9).
6. Negative Trap #2: Backing-memory bit-flip corruption triggers `LED2 ERR=1` & clears `LED1 PASS=0` (Test 10).
7. Negative Trap #3: Malformed flit length fires `len_mismatch[0]` & asserts `LED2 ERR=1` (Test 11).

---

## 6. Offline Local Toolchain Targets (Ready in Both Root `2×2` and `/single_tile/`)

| Target | 2×2 Root Command / Files | Standalone 1×1 `/single_tile/` |
| :--- | :--- | :--- |
| Vivado XSIM | `make vivado_sim` (`syn/fpga/vivado_sim.tcl`) | `cd single_tile && vivado -mode batch -source syn/fpga/vivado_sim.tcl` |
| Vivado Synth & Bitstream | `make synth_vivado` (`syn/fpga/vivado_synth.tcl`) | `cd single_tile && vivado -mode batch -source syn/fpga/vivado_synth.tcl` |
| Icarus Verilog | `make sim` (`tb_mesh_2x2.sv` & `tb_fpga_top.sv`) | `cd single_tile && make sim && make sim_top` |
| cocotb | `make cocotb` (`Seeds 101/202/303` + Fault traps) | `cd single_tile && make cocotb` |
| SymbiYosys Formal | `make formal_portfolio` (`formal/mesh_2x2.sby`) | `cd single_tile && make formal` |
