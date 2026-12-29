# Formal Verification Fix & Traceability Report — `cdac_project_fix_v2`

**Date:** 2026-12-19 (Milestone 6)  
**Scope:** Strictly isolated to `cdac_project_fix_v2/`  
**Goal:** Resolve the root causes breaking SymbiYosys (`sby`) / Yosys formal runs in `cdac_project_fix_v2/` **without degrading or altering actual RTL functionality**, and verify zero regressions across the full functional suite.  
**Toolchain Verified In-Container:** `yowasp-yosys 0.72` (built-in `read_slang` frontend), `cvc5 1.0.3`, `z3 4.8.12`, Verilator `5.006-3`, `tsx` (`node:test`), Python 3 (`scripts/sv_audit.py`, `hw-design-docs/scripts/check_docs.py`).

---

## 1. Root Causes Found & Exact Fixes Applied

Every change below is **strictly behavior-preserving** for synthesis and simulation (no protocol logic, timing optimization, or `CORE_EN`/`vc_used`/`fpga_mem`/`LADDR_W=26` change was reverted or altered).

| ID | File(s) Modified | Root Cause (Why Formal Failed) | Exact Fix Applied | Hardware / Functional Impact |
|---|---|---|---|---|
| **F-01** | `formal/mesh_2x2.sby`, `single_tile/formal/single_tile.sby` | `read -sv` failed on SV-2012 `module foo import tile_pkg::*; #(...)` with `syntax error, unexpected TOK_IMPORT`. | Switched `[script]` from `read -sv` to `read_slang -j 1` (single-threaded flag is harmless on desktop and prevents WASM thread crashes). Added comment noting `bitwuzla`/`boolector` for faster desktop runs. | None (`.sby` script only). |
| **F-02** | `formal/mesh_2x2.sby`, `single_tile/formal/single_tile.sby` | Global `-DFORMAL_ROUTER` leaked whitebox `wb_*` ports onto `router.sv` while compiling `cpu_tile.sv`, which does not connect `wb_*`. | Scoped `read_slang` file lists per task: `-DFORMAL_ROUTER` is now passed **only** to `prove_router:` (with `tile_pkg.sv`, `router.sv`, `router_atomicity_props.sv`, `formal_router_top.sv`); `prove_l1_hs:` reads only `l1_mesi_ctrl.sv` + harness. | None (`.sby` script only). |
| **F-03** | `rtl/l1/l1_mesi_ctrl.sv`, `single_tile/rtl/l1_mesi_ctrl.sv` | `task automatic emit_msg(inout ...)` (10 `inout` arguments) failed Yosys `read_slang` with `ERROR: unsupported language feature`, blocking `prove_l1_hs`, `bmc_1x1`, `cover_1x1`, `bmc_2x2`, and `cover_2x2`. | Replaced `task automatic emit_msg(...)` with an identical scoped `` `define EMIT_MSG(...) `` / `` `undef EMIT_MSG `` macro inside `always_comb`. | Zero (exact same combinational assignments). |
| **F-04** | `rtl/router/router.sv`, `single_tile/rtl/router.sv` | Uninitialized `comb_arb` loop indices caused Yosys `Warning: found logic loop` on `comb_arb.k[31]`. | Initialized `o = 0; k = 0; j = 0; p = 0; v = 0;` at the top of `comb_arb`. | Zero (removes tool-reported false loop). |
| **F-05** | `rtl/router/router.sv`, `single_tile/rtl/router.sv` | Under `` `ifdef FORMAL_ROUTER ``, `wb_link_inv_ok` allowed `!pkt_vld && link_rem == 8` (unreachable under reset, breaks k-induction), and `wb_vc_inv_ok` checked `in_slot_*` metadata without linking queued `mem[idx]` `HDR_HEAD` / `HDR_LEN` framing to `rem` / `wr_rem` (allowing spurious induction failures on `ap_head_hdr` / `ap_head_len` / `ap_head_link`). | Tightened `wb_link_inv_ok` to require `pkt_vld && rem == link_rem && route == p`. In 2×2 `rtl/router/router.sv` (`FORMAL_ROUTER` only), exposed `wb_slot_head`/`wb_slot_len` and walked `exp_rem` across occupied FIFO slots to require exact framing equality with `wr_rem`. | Zero (strictly inside `` `ifdef FORMAL_ROUTER ``). |
| **F-06** | `rtl/directory/dir_ctrl.sv` | Block-local declarations (`vic_meta`, `vic_word`, `vic_tag`, `vic_dirty`) inside conditional `begin : b_lru_evict` in `always_comb` triggered Yosys false combinational logic loop warnings across `formal_mesh_2x2_top` (`$procmux` self-feed on bits `[29..33]`). | Hoisted `vic_meta`, `vic_word`, `vic_tag`, `vic_dirty` to the top of `always_comb` with `'0` defaults. | Zero (exact same combinational logic). |
| **F-07** | `formal/formal_l1_hs_top.sv`, `single_tile/formal/formal_l1_hs_top.sv` | Legacy `core_evict_valid` input was unconstrained (unlike `formal_mesh_2x2_top.sv:151` and `formal_single_tile_top.sv:139`, which assume it `0` to match `core_proc`). | Added `assume (core_evict_valid == 1'b0);` inside `always @(*)`. | None (formal harness only; matches system harnesses). |

### Deliberately Left Untouched (Preserving Real Hardware Behavior)
- **`rtl/tile/cpu_tile.sv:490` (`u_l1.abort_o -> rx_oflow`):** Intentionally retained so ZedBoard `led[2]` ERR indication continues to trap any unexpected L1 abort in simulation and on silicon. Documented as a watch item for deep desktop `bmc_2x2` runs on `l1_dir_2x2_props.sv:ap_no_rx_oflow` (specifically if `MSG_INV` arrives unexpectedly during `L1_IS_D` or `L1_IM_D`).
- **All Milestone 5 Vivado LUT optimizations (`CORE_EN`/`L1_ACTIVE`, `intra_tile_mux` `vc_used`, `fpga_mem` synchronous BRAM zeroing, `LADDR_W=26` narrowing, `MMCME2_BASE` 50 MHz clock + `led[*]` false-path):** Untouched (`44,368 / 53,200` LUTs, `WNS = +0.809 ns`, `WHS = +0.012 ns` in `all_reports_40b48dfb.txt`).

---

## 2. Formal Verification Results (Measured In-Container)

| Harness / Task | Elaboration (`read_slang -j 1`) | Solver Result (Exact Tool Output) | Notes |
|---|---|---|---|
| `rtl/prim/reset_sync.sv` (2×2) | **RC=0**, 0 errors | BMC `t=10`: **`Status: PASSED`** (`z3` & `cvc5`, 0 s) | Complete proof in-container |
| `single_tile/rtl/reset_sync.sv` (1×1) | **RC=0**, 0 errors | BMC `t=10`: **`Status: PASSED`** (`z3`, 0 s) | Complete proof in-container |
| `formal_l1_hs_top.sv` (`2×2 prove_l1_hs`) | **RC=0**, 0 errors, 0 warnings | BMC `t=16`: **`Status: PASSED`** (`cvc5`, 31 s)<br>IND `t=16`: **`Temporal induction successful. Status: PASSED`** (`cvc5`, 0 s)<br>Cover `t=12`: **`Status: PASSED`** (`cvc5`, 9 s; all 4 covers reached by step 3) | **Unbounded formal proof + non-vacuous covers** |
| `single_tile/formal/formal_l1_hs_top.sv` (`1×1 prove_l1_hs`) | **RC=0**, 0 errors, 0 warnings | BMC `t=16`: **`Status: PASSED`** (`cvc5`, 29 s)<br>IND `t=16`: **`Temporal induction successful. Status: PASSED`** (`cvc5`, 0 s)<br>Cover `t=12`: **`Status: PASSED`** (`cvc5`, 7 s; all 4 covers reached by step 3) | **Unbounded formal proof + non-vacuous covers** |
| `formal_router_top.sv` (`2×2 prove_router`) | **RC=0**, 0 errors, 0 logic loops | `cvc5` reached `cp_local_loop` (step 1) and passed BMC steps 0–1; full `t=16` BMC & induction hit container CPU timeout (124) on 187 regs / 64-bit `mem` arrays | Run locally via `sby` (`bitwuzla`/`boolector`/`cvc5` recommended) |
| `formal_single_tile_top.sv` (`1×1 bmc_1x1`/`cover_1x1`) | **RC=0**, 0 errors, 0 warnings (`single_tile.smt2` 5.6 MB) | Elaboration clean; full-system BMC/cover deferred to desktop `sby` | `memory_map` of 256×512b `fpga_mem` exceeds container budget |
| `formal_mesh_2x2_top.sv` (`2×2 bmc_2x2`/`cover_2x2`) | **RC=0**, **`Build succeeded: 0 errors, 0 warnings`**, **`Found and reported 0 problems`** | Elaboration clean (`prep -top formal_mesh_2x2_top; check -assert`); deep BMC/cover deferred to desktop `sby` | `z3 4.8.12` was also observed to hang on `QF_AUFBV` `define-fun` chains; use `cvc5`/`bitwuzla`/`boolector` |

### Solver Note (Important for Your Local Machine)
- On this container's older `z3 4.8.12`, even step 0 of `formal_l1_hs_top` timed out due to eager `define-fun` expansion in `QF_AUFBV` (whereas `cvc5 1.0.3` proved **unbounded k-induction in 0 s** and full `depth 16` BMC in **29–31 s**!).
- On your local machine (OSS CAD Suite / Tabby CAD), if `sby` is slow with `smtbmc z3`, switch line 25 of `formal/mesh_2x2.sby` and line 20 of `single_tile/formal/single_tile.sby` to `smtbmc bitwuzla`, `smtbmc boolector`, or `smtbmc cvc5`, then run:
  ```bash
  cd cdac_project_fix_v2
  sby -f formal/mesh_2x2.sby prove_l1_hs
  sby -f formal/mesh_2x2.sby prove_router
  sby -f formal/mesh_2x2.sby bmc_2x2
  sby -f formal/mesh_2x2.sby cover_2x2
  cd single_tile
  sby -f formal/single_tile.sby prove_l1_hs
  sby -f formal/single_tile.sby bmc_1x1
  sby -f formal/single_tile.sby cover_1x1
  ```

---

## 3. Zero-Degradation Functional Regression Results (Post-Edit)

All functional tests were re-run **after** every RTL and formal edit above:

- **`python3 scripts/sv_audit.py`**: `SV_AUDIT PASSED: 16 2x2 RTL + 16 single_tile RTL + ZedBoard XDCs + build/tb suites verified (0 issues).`
- **`make lint` (`fpga_top`, `mesh_top`)**: **PASS** (`0` errors, `0` warnings).
- **`make -C single_tile lint` (`single_tile_top`)**: **PASS** (`0` errors, `0` warnings).
- **`verilator --lint-only -Wall` on all 5 formal tops**: `formal_router_top` (`-DFORMAL -DFORMAL_ROUTER`), `formal_l1_hs_top` (2×2 & 1×1), `formal_mesh_2x2_top`, `formal_single_tile_top` (`-DFORMAL`): **5/5 PASS** (`0` errors, `0` warnings).
- **`npx --no-install tsx --test src/simulation/noc2x2.test.ts`**: **14/14 PASS** (`fail 0`, `642 ms`).
- **`make -C tb/independent router_age mux_prio nic_vc dir_unit l1_victim wb_guard reset_leds`**: **7/7 PASS** (`0` failures; `RESET_LEDS PASSED (0 failures)` across 4 press-release cycles, `led=1010`).
- **`make -C tb/independent run SEED=1 OPS=1000 MODE=239`**: `INDEPENDENT_TB PASSED: reads=1340 writes=767 flushes=503 seed=1 bank_pending_max=2`.
- **`make -C tb/independent run SEED=1 OPS=1000 MODE=255`**: `INDEPENDENT_TB PASSED: reads=1214 writes=768 flushes=503 seed=1 bank_pending_max=2`.
- **`make -C tb/independent seeds N=10 OPS=600 MODE=255`**: `SEEDS: pass=10 fail=0 of 10`.
- **`make sim_verilator`**: `TB_MESH_2X2 PASSED: Directed + 60 Randomized Ops + 2 Fault-Trap Cases verified.`
- **`make sim_fpga_verilator`**: `TB_FPGA_TOP PASSED: Both PASS self-test and FAIL fault-trap LEDs verified.`
- **`make -C single_tile sim_verilator`**: `TB_SINGLE_TILE PASSED: Directed + 60 Random Ops + 2 Fault Traps verified.`
- **`make -C single_tile sim_top_verilator`**: `TB_SINGLE_TILE_TOP PASSED.`

---

## 4. Document Traceability

Updated in lockstep with this report:
- `docs/FORMAL_FIX_REPORT.md` (this file — dedicated traceability report)
- `docs/02_PROBLEM_LOG.md` (updated `P-010`, added `P-012`)
- `docs/03_CHANGELOG.md` (added Milestone 6)
- `docs/06_VERIFICATION_PLAN.md` (updated §3 Formal method with exact `read_slang` + `cvc5` proofs)
- `docs/LIVE_PROGRESS.md` (updated to Milestone 6)
- `docs/FUNCTIONAL_STATUS.md` (updated formal proofs & verification status)
- `docs/AI_SCRATCHPAD.md` (updated current state & open desktop `sby` commands)
