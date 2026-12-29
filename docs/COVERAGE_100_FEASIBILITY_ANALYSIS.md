# 100% Coverage Feasibility & Risk Analysis
**Project:** 2x2 Cache-Coherent MESI Mesh NoC (`cdac_project_fix_v2`, ZedBoard XC7Z020-CLG484-1)  
**Simulator:** QuestaSim 2024.1 (`-cover bcesft` + `noc_func_cov` covergroup)  
**Baseline Verified Run:** Dec 22, 2026 (`12/12` simulation targets passed, `0` errors, `0` `A_INVACK` fires, clean `waive.log`)

---

## Executive Verdict (Distilled After 3 Adversarial Rounds)

**No — reaching 100.00% *raw, unwaived* coverage across every metric (`BCESFT + CVG`) without changing RTL or adding exclusions is mathematically and practically infeasible** while keeping the project's full functionality, safety guards, and 2x2 ZedBoard hardware configuration intact.

**Yes — reaching industry-standard *100% sign-off closure* IS feasible**, but only in the way real ASIC/FPGA teams define it: **100% functional covergroup coverage (already achieved: `268/268`), 100% FSM states (already achieved: `20/20`), targeted closure of the genuinely coverable gaps left, and individually justified structural waivers for provably unreachable items.**

### Current Verified Snapshot (Latest QuestaSim 2024.1 Run)
- **Overall DU (filtered view):** `83.88%` raw → **`86.88%` waived** (up from `78.9%` initial baseline)
- **Functional Covergroup (`work.noc_func_cov`):** **`100.00%` (`268/268` bins)**
- **FSM States:** **`100.00%` (`20/20`)**
- **100% Statements & Branches already reached on:** `fpga_mem`, `home_decode`, `reset_sync`, `l2_bank`, `nic`, `router`, `cpu_tile`, `fpga_top` (plus `mesh_top` S, `tile_pkg` S, `intra_tile_mux` S)

| Metric | Raw (Hit / Total) | Waived (Hit / Total) | Waived % | Missed Bins |
|---|---:|---:|---:|---:|
| Covergroup (`CVG`) | 268 / 268 | 268 / 268 | **100.00%** | 0 |
| FSM States (`FS`) | 20 / 20 | 20 / 20 | **100.00%** | 0 |
| Statements (`S`) | 2,514 / 2,696 | 2,512 / 2,638 | **95.22%** | 126 |
| Branches (`B`) | 1,266 / 1,400 | 1,252 / 1,337 | **93.64%** | 85 |
| Expressions (`E`) | 225 / 288 | 225 / 282 | **79.79%** | 57 |
| Conditions (`C`) | 494 / 641 | 494 / 632 | **78.16%** | 138 |
| FSM Transitions (`FT`) | 26 / 43 | 26 / 34 | **76.47%** | 8 |
| Toggles (`T`) | 24,268 / 33,841 | 24,268 / 33,791 | **71.82%** | **9,523** |
| **Total Bins** | **29,081 / 39,197** | **29,065 / 39,002** | *(weighted DU: 86.88%)* | **9,937** |

> **Core mathematical fact:** Out of **9,937 remaining waived misses**, **9,523 (`95.83%`) are Toggle bins**. Only **414 bins (`4.17%`)** are non-toggle across all 17 design units — and **93 of the 126 missed statements (`73.8%`)** come from **one single macro definition** (`` `EMIT_MSG `` in `l1_mesi_ctrl.sv`).

---

## Part 1: Why We Cannot Reach 100% Without Changing RTL (Evidence-Backed)

Every remaining gap falls into one of **3 strictly separated categories** (verified directly in RTL):

### Category A — Mathematically / Tool-Unreachable Without RTL Refactor
1. **Single-line macro artifact — `rtl/l1/l1_mesi_ctrl.sv:345-352` (`` `EMIT_MSG ``)** *(verified item-by-item in `final_waived_details_02ca4a51.txt`)*
   - Expands to an `if (l_n == 2'd0) begin ... (6 stmts) end else begin ... (5 stmts) end` **on a single call-site line**.
   - **14 hit always-first call sites** (`385, 393, 395, 402, 404, 419, 421, 431, 432, 439, 440, 447, 452, 453`) show items `7..11 = ***0***` (**70 dead `else` statements + 14 dead branches**).
   - **2 hit always-second call sites** (`387, 412`) show items `1..6 = ***0***` (**12 dead `if` statements + 2 dead branches**).
   - **2 unhit call sites** (`397` `FWD` on miss → `INVACK`, `410` deferred conflict `INV` in `L1_IM_D` → `GETM`) show ALL `1..11 = ***0***` (**22 statements** — note: the *reachable* arm of `397` and `410` belongs to Category C below, while the dead macro arm stays unreachable!).
   - Cannot be waived by `-linerange` without hiding the executed arm on the same line.
2. **QuestaSim `vopt` continuous-assign artifact — `rtl/l2/l2_mem_adapter.sv:144, 150`**
   - `assign tap_req_valid = (state == S_INSTALL);` and `assign mem_rd = (state == S_MEM_RD);` report `***0***` even though `S_INSTALL` executed `1,320` times and `S_MEM_RD` executed `1,421` times in the very same UCDB.
3. **Tautological header self-check — `rtl/nic/nic.sv:231-234`**
   - `mk_hdr()` sets `HDR_VC` directly from `msg_to_vc(m)`, so `HDR_VC != msg_to_vc(HDR_MSG)` can never evaluate true for valid TX packets (already waived).
4. **Exhausted enum `default` — `rtl/core/core_proc.sv:53-62, 160`**
   - `demo_state_t` is 3 bits with 8 named states (`3'd0..3'd7`). There is no 9th encoding to trigger `default: state <= D_IDLE;`.
5. **Elaboration-time constant functions — `mesh_top.sv:49-72`, `intra_tile_mux.sv:145-149`, `l2_ctrl.sv:250-252`**
   - `peer_of`/`opp_of` run only inside `localparam` in `generate for`; `vc_used` runs inside `generate for (genvar s)`; `l2_ctrl` shift loop `for (i = LAT-1; i > 0; i--)` executes 0 times when `BANK_LATENCY=1` (all already waived).
6. **Shared comma-separated case lines — `rtl/pkg/tile_pkg.sv:159, 162, 170`**
   - `MSG_DMA_WRITE` and `MSG_DMA_ACK` share single source lines with live MESI enums (`MSG_GETS`, `MSG_DATA`, etc.). With `DMA_EN=0`, the DMA enums are unreachable, yet excluding the line hides covered MESI logic.
7. **Structural single-value mux/lane guards — `intra_tile_mux.sv:104, 252, 265, 342, 355`**
   - `104` item 3 is `MSG_DMA_ACK` (`DMA_EN=0`); `342`/`355` are always-true VC-range guards enforced by `l1`/`dir` message routing.

### Category B — Architecturally Gated / Physically Impractical Under 2x2 ZedBoard Config
1. **ZedBoard `fpga_top` wrapper — `rtl/mesh/fpga_top.sv` (Toggles: `156/2,446 = 6.37%`)**
   - `L1_ACTIVE = 4'b0001` (`fpga_top.sv:178`): only Tile 0 runs; tiles 1–3 have `SELF_TEST=0` and all `ext_*` ports hard-tied to `0` (`fpga_top.sv:143-148`).
   - `mmcm_locked = 1'b1` (`fpga_top.sv:63`): causes the sole missed expression in `fpga_top` (`line 67: reset_btn | ~mmcm_locked`, `mmcm_locked_0 = ***0***`).
   - `DEMO_WORD = 64'hA5A5_5A5A_1234_5678 ^ tile_id` (`core_proc.sv:50`): fixed constant repeated 8× across 512-bit `core_req_wdata` / `core_rsp_rdata` (`4 × 512 = 2,048` bits per bus!). Any `0` bit in `DEMO_WORD` never toggles.
   - `hb_cnt[25:0]` (`fpga_top.sv:228`): LED0 heartbeat (~0.75 Hz @ 50 MHz). Bit 25 takes **`33,554,432` clock cycles** (`671 ms` simulated time) just to toggle once — hours/days of simulation for zero coherence value.
   - `dma_config_error = DMA_EN` (`fpga_top.sv:75`): must remain `0`; setting `DMA_EN=1` fires `$error("[A_FPGA_NO_DMA_2X2]")`.
2. **Backing memory & address window — `rtl/mesh/fpga_mem.sv` (`MEM_LINES=256`)**
   - `mem_ready` is hard-tied to `1'b1` (`fpga_mem.sv:33`).
   - `mem_addr[5:0]` are always `0` (64-byte cache-line alignment).
   - `mem_addr[31:18]` exceed the active memory/test window (`WINDOW_END = 64 * 256 = 16 KB`).
3. **Disabled-by-parameter & legacy tie-offs**
   - `PROBE_EN=0` in `cpu_tile` (`dir_ctrl.sv:377`).
   - `core_evict_valid=0` in `cpu_tile` (covered standalone in `tb_l1_victim`).
   - `u_nic` RX tied off in `cpu_tile` (covered standalone in `tb_nic_vc`).
   - `l2_ctrl` `l1_req_*` and `dtr_*` tied off in `cpu_tile` (forces `rr_ptr` strictly `0 → 2 → 0`, making `case 2'd1` at `l2_ctrl.sv:184-188` unreachable; `l2_ctrl:182` `tap_q_vld` with `rr_ptr==0` also unhit in mesh because fills always follow `ARB_REM`).
4. **Defensive safety traps & protocol assertions**
   - `dir_ctrl.sv:1236-1243`: `A_DATAFWD_SINGLE`, `A_INVACK_UNSOLICITED`, `A_INVACK_UNMATCHED` (must stay `0` in every passing run).
   - `dir_ctrl.sv:535, 570, 618, 831, 857, 905, 942`: the ONLY 7 remaining unwaived statements in `dir_ctrl` — all unexpected-message / `INVACK` error / `dup_mask` guard paths.
   - `cpu_tile.sv:490`, `l2_mem_adapter.sv:266`, `dir_ctrl.sv:1233-1234`: sticky fatal overflow flags.

### Category C — Genuinely Coverable Gaps Still Open *(Honest Disclosure)*
These are **NOT** impossible without changing RTL — they simply have not been closed yet:
1. **`l1_mesi_ctrl.sv` targeted directed vectors (`tb_l1_victim`):** `397` (`MSG_FWD_*` on miss → `MSG_INVACK`), `410` (deferred conflict `MSG_INV` in `L1_IM_D`), `957` (passive `MSG_FWD_GETS`/`MSG_FWD_GETM`), `950` (passive `noc_req_ready=0`), and `520`/`876` (`HDR_HEAD=0` stray flit).
2. **`core_proc.sv:125-126, 140-141, 155-156` (7 stmts + 8 FSM transitions + `g_ext` exprs):** `tb_fpga_top.sv:89-90` injects faults by forcing `chk_data` and `len_mismatch_q`, **not** by stalling `rsp_valid` for 512 cycles. A standalone `tb_core_proc` can legally cover all 3 watchdog timeouts, reset transitions (`D_* -> D_IDLE`), and `g_ext` (`CORE_STORE`, `CORE_FLUSH`, `ext_req_wline != 0`) with zero RTL changes.
3. **Data-path toggle bits** (e.g., `mem_rdata[18,22,24,26,28...]` per 64-bit word in `cpu_tile`, `l2_mem_adapter`, and `mesh_top` currently only hit `0->1` and never `1->0`): walking-1s / walking-0s / `0xAA..AA` / `0x55..55` payload tests can legitimately close those active data-line toggles (while alignment, upper-address, and tied-off bits remain unreachable).
4. **Standalone `tb_l2_ctrl`:** could exercise `l1_req_*`, `dtr_*`, and `rr_ptr == 2'd1` to raise `work.l2_ctrl` DU coverage (just like `tb_nic_vc` does for `work.nic`), though `cpu_tile`'s instance remains tied off.
5. **Remaining Conditions / Expressions:** `dir_ctrl` (`34 C, 5 E, 25 B, 7 S`), `intra_tile_mux` (`19 C, 8 E, 5 B`), `l2_mem_adapter` (`5 C, 15 E, 1 B, 2 S`), `nic` (`9 C, 1 E`), `router` (`2 C, 2 E`). These require per-expression review before deciding test vs. waiver.

---

## Part 2: Consequences of Forcing 100% by Modifying RTL, Tests, or Waivers

| Shortcut Taken to Force "100.00%" | What Breaks / Exact Engineering Consequence |
|---|---|
| **1. Blanket exclusions / waiving real logic** | Destroys auditability; masks real coherence deadlocks, dropped writebacks, or corner-case bugs; produces a meaningless "green" report rejected by any serious review. |
| **2. Disabling/weakening assertions or deleting covergroup bins** | Blinds the suite to the exact bugs it caught (e.g., `A_INVACK_UNSOLICITED` / `A_INVACK_UNMATCHED` / `A_DATAFWD_SINGLE` / `A_FPGA_NO_DMA_2X2`). Functional verification becomes self-deceiving. |
| **3. Stripping defensive RTL (`default:`, `ovf`, `TIMEOUT_CYCLES`, `tx_vc_bad_q`, `rx_oflow`, `DMA_EN` hooks)** | Removes hardware fault detection and recovery. On the ZedBoard, a hung transaction or FIFO overflow turns into **silent data corruption or permanent freeze** with `LED2 (ERR)` stuck at `0`. Dropping FSM `default:` leaves lockup risk on X-propagation/SEU. Deleting compatibility ports breaks future 4x4/DMA extensibility. |
| **4. Refactoring RTL purely for coverage** (splitting `` `EMIT_MSG ``, splitting `tile_pkg` lines, shrinking `hb_cnt`, narrowing `addr`/`DATA`) | Shrinking `hb_cnt` or changing `DEMO_WORD`/`addr` **breaks actual project functionality** (e.g., LED0 blinks at kHz instead of ~0.75 Hz, reduced address space). Even "semantics-preserving" refactors like splitting `` `EMIT_MSG `` force **full re-verification and FPGA re-closure** on an already **96%-occupied XC7Z020-1** (`fpga_top.sv:21`, where a `-6.6 ns` setup failure was only just eliminated at 50 MHz), risking new timing or protocol bugs for zero functional gain. |
| **5. Using `force` in testbenches to hit unreachable signals** | Proves only that Verilog `force` works — **not** that real hardware can reach the state. Can inject illegal states causing cascading false-positive assertion failures or masking bugs in neighboring logic. |
| **6. Brute-force long simulation for `hb_cnt[25:0]`** | **33.5M–67.1M clock cycles** of runtime (hours/days in RTL sim) to toggle one LED blinker bit — pure compute waste with zero coherence verification value. |

---

## Part 3: 3-Round Adversarial Verification Log

| Round | Initial Claim | Counter-POV Attack | Fix / Tightened Conclusion |
|---|---|---|---|
| **Round 1** | "Toggle coverage (95.83% of misses) and `` `EMIT_MSG `` cannot reach 100% without changing RTL." | *Devil's Advocate:* "Data-bus toggles in `dir_ctrl`/`l1`/`mesh_top` ARE coverable by better stimulus! And `` `EMIT_MSG `` could be split into `EMIT0`/`EMIT1` with identical behavior!" | Separated **genuinely coverable data toggles** from **impossible tied-off/alignment/counter toggles**. Clarified `` `EMIT_MSG `` *is* refactorable for identical behavior — just not *without changing RTL*, and carries XC7Z020 re-closure cost. |
| **Round 2** | "Nobody hits 100%, and `core_proc` timeouts are just defensive traps so ignore them." | *Verification Lead:* "ASIC tape-outs DO require 100% sign-off! Also, `tb_fpga_top` claimed a fault trap — why didn't it hit `core_proc` timeouts? And without a formal UNR tool, how do you separate real gaps from unreachable items?" | Distinguished **100% raw** (unrealistic) vs. **100% waived sign-off** (industry norm). Verified `tb_fpga_top.sv:89-90` only forces `chk_data`/`len_mismatch_q`, so `core_proc` timeouts belong in **Category C (coverable via standalone TB)**, not Category B. Split all gaps into 3 proof tiers (A/B/C). |
| **Round 3** | "So if we fix Category C and refactor `` `EMIT_MSG ``, we hit 100% safely." | *Systems/FPGA Engineer:* "Check the actual cost: `fpga_top` is 96% utilized on XC7Z020-1; `l2_ctrl`/`cpu_tile`/`fpga_top` still have tied-off hierarchy ports and 512-bit fixed `DEMO_WORD` + 26-bit `hb_cnt` in **instance** coverage even if you add unit TBs!" | Confirmed: even with standalone `tb_core_proc`, `tb_l2_ctrl`, walking-bit payload TBs, AND `` `EMIT_MSG `` refactor, **raw 100.00% across all DUs and instances still fails** on `fpga_top` (`DEMO_WORD`, `hb_cnt[25]`, `L1_ACTIVE=4'b0001`), `MEM_LINES=256` upper bits, `mem_ready=1`, `DMA_EN=0`, `PROBE_EN=0`, and fatal assertion traps — confirming why **100% functional + justified structural closure** is the only sound goal. |

---

## Practical Recommended Closure Strategy (Zero RTL Risk)
1. **Keep RTL frozen** — preserve all assertions, defensive traps, and the timing-closed 50 MHz XC7Z020 design.
2. **Optional zero-RTL-risk boosts (if higher raw numbers are desired):**
   - Add standalone `tb_core_proc` (covers all 3 timeout traps + 8 missing FSM transitions in `core_proc`).
   - Add standalone `tb_l2_ctrl` (covers `l1_req_*`, `dtr_*`, and `rr_ptr == 2'd1` in `l2_ctrl` DU).
   - Add a walking-1s / walking-0s / inverted 512-bit cache-line payload pass in `tb_mesh_cov_extra` (raises data-bus toggle coverage honestly).
3. **Audit remaining `C`/`E` misses** in `dir_ctrl`, `intra_tile_mux`, `l2_mem_adapter`, `nic`, and `router` individually — either add a directed vector or add a line-by-line justified waiver in `scripts/questa_cov_exclusions.do`.
4. **Report both metrics side-by-side** in your final project defense: **RAW unwaived** (`83.88%` DU, `100%` CVG, `100%` FSM-S) and **Audited Waived** (`86.88%` DU, `100%` CVG, `95.22%` S, `93.64%` B) — with every waiver justified individually.
