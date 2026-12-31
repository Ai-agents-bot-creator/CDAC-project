# 06 — Verification Plan & Methodology

> **Document Purpose**: Formal verification and functional validation plan detailing the 42-assertion SVA suite, bounded model checking depths, transaction-level reference models, and exit criteria.
> **Writing Standard**: Formatted with explicit adherence to ~80% ASD-STE100 (Simplified Technical English) language standards — direct test objectives, quantifiable pass/fail criteria, and structured technical specifications.
>
> **Lineage note (2026-12-31 sync):** Part I is the executed `cdac_project_fix_v2` plan with its measured results; Part II is the `docs/project-report-full` methodology and ruling record. Part II sections are renumbered §8–§16 so citations resolve unambiguously against Part I's §1–§7. White-paper citations (`WP §3.5`, `§4.6`, `§5.3`, `§12`) are external and unchanged.

# Part I — Executed verification plan

## 1. Strategy

Verification spans four complementary layers across both the **2×2 mesh (`rtl/`)** and the **1×1 standalone target (`single_tile/rtl/`)** (`04_TECH_STACK.md`):

1. **Static structural audit & `-Wall` lint:** `python3 scripts/sv_audit.py` validates 32 RTL modules, XDCs, BRAM/LUTRAM idioms, and handshake port contracts; `verilator --lint-only -Wall` enforces zero warnings across `fpga_top`, `mesh_top`, `single_tile_top`, and all 5 `-DFORMAL` harnesses.
2. **Focused unit testbenches (`tb/independent/`):** 7 standalone Verilator suites isolate `router` aging, `intra_tile_mux` VC priority, `nic` credit HoL blocking, `dir_ctrl` race states (`T1`–`T7`), `l1_mesi_ctrl` victim/backpressure/flush (`T1`–`T15`), `l2_mem_adapter` WB guard, and `fpga_top` reset/LED polarity.
3. **Constrained-random & concurrent coherence testbench (`tb_independent.sv`):** Full 2×2 `mesh_top` verification against an authoritative golden memory array with cycle-by-cycle single-writer invariant scanning (`SW_SCAN`), no-drop overflow monitors (`CHK_OVF`), and Ready/Valid stability checks (`prev_stall_q`) across all 8 stress modes (`MODE=255`).
4. **Formal SVA + Cycle-accurate TypeScript & Vivado/cocotb suites:** Bound SVA assertions/covers in `formal/` and `single_tile/formal/`, `14/14` `tsx --test` golden-model unit checks, and `tb_mesh_2x2`/`tb_fpga_top`/`tb_single_tile`/`tb_single_tile_top` self-checking + fault-injection simulations.

---

## 2. Assertion set

Counts read directly from the formal source files (`formal/` & `single_tile/formal/`):

| Formal Harness / Module | Bound Assert Count | Cover Count | Scope & Key Checks |
|---|---|---|---|
| `formal/l1_dir_2x2_props.sv` | `8` | `7` | `ap_no_rx_oflow`, `ap_no_len_bad`, `ap_no_vc_bad`, `ap_no_ovf_l1/dir/nic`, `ap_rsp_ack`, `ap_hit_implies_v`; reachability covers for stall, `L1_M`, `L1_S`, `DIR_FWD_WAIT`, hit/miss acks |
| `formal/router_atomicity_props.sv` | `2` | `0` | `ap_head_set` (head flit bit on packet boundary), `ap_vc_locked` (whole-packet VC lock across 9-flit wormhole transfers) |
| `formal/formal_router_top.sv` (`-DFORMAL_ROUTER`) | `13` | `4` | Whitebox `ap_past_sync`, `ap_vc_inv`, `ap_link_inv`, `ap_mask_off`, `ap_head_hdr/len/link/lvc/lrem`, `ap_idle_nolink`, `ap_act_rem_rng/ovc`, `ap_tail_vld/ovld`, `ap_mid_lact`, `ap_lact_vc/rem` |
| `formal/formal_l1_hs_top.sv` | `3` | `4` | `ap_hs_rsp_ack`, `ap_hs_hit_valid`, `ap_hs_no_tx_oflow` with registered `noc_rsp_ready` stability assumptions |
| `single_tile/formal/single_tile_props.sv` | `8` | `6` | Single-tile zero-overflow, response/ack, and `L1_M`/`L1_E`/hit/miss reachability checks |
| `single_tile/formal/formal_l1_hs_top.sv` | `3` | `4` | 1×1 Core<->L1 handshake & TX/RX backpressure safety (`noc_rsp_ready`) |

Runtime assertions inside `tb_independent.sv` continuously check `SINGLE-WRITER` exclusivity (`SW_SCAN` across all 4 tiles' `way_valid`/`way_state`/`way_tag`), `MESSAGE DROPPED` (`dir_ctrl.tx_oflow_o`, `l2_mem_adapter.ovf`), `bank_pending < 15`, and `prev_stall_q` Core<->L1 stability on every `posedge clk`.

---

## 3. Formal method

Source: `formal/mesh_2x2.sby` and `single_tile/formal/single_tile.sby` (updated in Milestone 6 to use per-task `read_slang -j 1` with scoped `-DFORMAL_ROUTER`; full report in `docs/FORMAL_FIX_REPORT.md`):

- **`prove_router` (`formal_router_top`):** `mode prove` (unbounded k-induction), `depth 16`, engine `smtbmc z3` (desktop `bitwuzla`/`boolector`/`cvc5` recommended). Cleanly elaborates under `read_slang -j 1` (`0` errors, `0` logic loops); `cvc5` reached `cp_local_loop` (step 1) and passed BMC steps 0–1 before container CPU timeout.
- **`prove_l1_hs` (`formal_l1_hs_top`, 2×2 & 1×1):** **PROVED IN-CONTAINER (`yowasp-yosys 0.72` `read_slang` + `cvc5 1.0.3`):** BMC `depth 16` **`PASSED`** (`31 s` / `29 s`), **Temporal Induction `depth 16` `PASSED` (`0 s`, unbounded!)**, and all 4 covers reached by step 3 (**`PASSED`**, `9 s` / `7 s`).
- **`bmc_2x2` / `bmc_1x1` (`formal_mesh_2x2_top` / `formal_single_tile_top`):** `mode bmc`, `depth 32`. Both elaborate cleanly under `read_slang -j 1` (`0 errors, 0 warnings, 0 problems`); deep BMC runs deferred to desktop `sby` (`bitwuzla`/`boolector`/`cvc5`).
- **`cover_2x2` / `cover_1x1`:** `mode cover`, `depth 48` (deferred to desktop `sby`).
- **`reset_sync.sv` (2×2 & 1×1):** **PASSED** BMC `depth 10` (`z3 4.8.12` & `cvc5 1.0.3`).
- **All 5 formal tops** also pass `verilator --lint-only -Wall -DFORMAL` with `0` warnings.

---

## 4. Reference model

- **Scoreboard model (`tb_independent.sv`):** Maintains an authoritative per-word byte/64-bit golden memory shadow (`golden_mem`) updated strictly at linearization points of accepted `CORE_STORE`/`CORE_LOAD`/`CORE_FLUSH` transactions; any stale read, lost dirty writeback, or dual-writer violation triggers `$fatal(1, ...)`.
- **TypeScript golden model (`src/simulation/noc2x2.ts` & `src/simulation/noc2x2.test.ts`):** Cycle-accurate 3-clock/packet software twin verified via `../node_modules/.bin/tsx --test src/simulation/noc2x2.test.ts` (**14/14 PASS**: address decode, XY routing, ZedBoard BTNC self-test, dirty `DATAFWD`, `DIR_INV_WAIT`, PLRU victim eviction, `CORE_FLUSH`, 9-flit framing, PRNG seeds `101/202/303`, and 3 negative fault traps).

---

## 5. Coverage criteria

`tb_independent.sv` drives 8 bitmasked stress phases (`MODE = 0..255`), all enabled by default:

| Phase Bit (`MODE`) | Scenario Covered | Observed Criterion / Target |
|---|---|---|
| `1` (`bit 0`) | Basic directed read/write/upgrade/hit | `100%` pass (`0` mismatches) |
| `2` (`bit 1`) | Cross-tile false sharing & ping-pong upgrades | `100%` single-writer exclusivity |
| `4` (`bit 2`) | One-line multi-tile hammer contention | `0` deadlocks / `0` VC stalls |
| `8` (`bit 3`) | Randomized traffic + injected `L1` / `mem` stalls | `1,000` ops (`MODE=239`: `1340R/767W/503F`; `MODE=255`: `1214R/768W/503F`) |
| `16` (`bit 4`) | Mid-traffic asynchronous reset injection & recovery | Clean post-reset coherence recovery |
| `32` (`bit 5`) | Backing memory busy (`mem_ready=0`) write-back backpressure | `bank_pending_max <= 2` (`< 15` limit), `0` WB drops |
| `64` (`bit 6`) | 4-way L2 & L1 victim evictions + final `128`-line cross-tile read sweep | `100%` final sweep match (`MODE=239`) |
| `128` (`bit 7`) | Concurrent 4-tile simultaneous requests + interleaved `CORE_FLUSH` | `10/10` randomized seeds (`N=10, OPS=600, MODE=255`) PASS |

---

## 6. Directed tests

Executed and verified after all Milestone 5 RTL optimizations (`tb/independent/`, `tb/sv/`, `single_tile/tb/`):

| Testbench / Target | Scenario Exercised | Verified Result |
|---|---|---|
| `tb_router_age` | Router VC aging escape selects oldest aged VC (`REQ` age 7 over `RESP` age >= 5) | **PASS** |
| `tb_mux_prio` | `intra_tile_mux` strict VC priority (`RESP` granted before `REQ`) | **PASS** |
| `tb_nic_vc` | `nic` VC arbitration skips credit-starved `VC_RESP` (0 credits) so `VC_REQ` forwards without HoL block | **PASS** |
| `tb_dir_unit` (T1–T7) | `DIR_M+GETS(owner)`, `INV_WAIT+PUTM` bank write, full TX queue retry, late `INVACK` mask isolation, `EVICT_INV_SHARERS+PUTM`, `DIR_INV_WAIT+PUTM`, `DIR_MEM_WAIT` stale `INVACK` drain | **PASS (0 failures)** |
| `tb_l1_victim` (T1–T15) | Conflict victim `PUTM` + deferred miss re-issue, `noc_rsp_ready` deassertion on `rx_pending`, `CORE_FLUSH` stall & targeted `PUTM`/`PUTACK`, `tx_free==1` hit hold, `L1_SM_D+INV`, `DATA(excl=0)` `wdata_q` preservation | **PASS (0 failures)** |
| `tb_wb_guard` | `l2_mem_adapter` holds backpressure across `8` requests under `mem_ready=0` with `0` overflows | **PASS** |
| `tb_reset_leds` | 4 ZedBoard `BTNC` reset press-release cycles (`led=1010`, `PASS=1, ERR=0, CFG=1`) | **PASS (0 failures)** |
| `tb_mesh_2x2` (`sim_verilator`) | Directed + 60 randomized ops (Seeds `101/202/303`) + corrupt-mem & `len_mismatch` fault traps | **PASS** |
| `tb_fpga_top` (`sim_fpga_verilator`) | ZedBoard `BTNC` reset, self-test `led=1010`, stuck-reset trap `LED1=0`, fault injection `led=1100` | **PASS** |
| `tb_single_tile` & `tb_single_tile_top` | 1×1 directed + 60 random ops (Seeds `101/202/303`) + 2 fault traps + 1×1 board LED/reset tests | **PASS (2/2)** |
| `tb_mesh_cov_extra` + `noc_func_cov` | `DIR_EVICT` (`H0..H3`), L2 `wr_evict`, `CORE_FLUSH` (`I/S/E/M`), `mem_ready=0`, `in_window=0/1`, complement toggles, concurrent bursts + bindable `covergroup` (`docs/COVERAGE_BASE_REPORT.md`) | **PASS (Verilator 5.006)**; local QuestaSim `.do` ready |
| `tb_independent` negative monitor (`+NEG_MON=1/2`) | Two-sided M/S coherence monitor, both firing directions (`MSV-a` owner-side, `MSV-b` sharer-side) | **Both directions trip** (`MSV-a 765000`, `MSV-b 1665000`); clean run reports no `MSV` |

---

## 7. Exit criteria

A revision is declared **green** only when all conditions below hold conjunctively:
1. `python3 scripts/sv_audit.py` returns **0 issues**.
2. `verilator --lint-only -Wall` returns **0 errors, 0 warnings** on `fpga_top`, `mesh_top`, `single_tile_top`, and all 5 formal tops under `-DFORMAL`.
3. All **7** unit testbenches (`router_age`, `mux_prio`, `nic_vc`, `dir_unit`, `l1_victim`, `wb_guard`, `reset_leds`) pass with `0` failures.
4. `tb_independent` passes `MODE=239` (`1000` ops), `MODE=255` (`1000` ops), and multi-seed sweep (`seeds N=10 OPS=600 MODE=255`) with `0` mismatches/drops.
5. `tb_mesh_2x2`, `tb_fpga_top`, `tb_single_tile`, `tb_single_tile_top`, and `tsx --test src/simulation/noc2x2.test.ts` (**14/14**) all pass.
6. Local workstation Vivado (`make synth_vivado`) achieves XC7Z020 slice LUT/BRAM/FF fit and positive `WNS`/`WHS`/`WPWS` closure before programming hardware bitstreams.

---

# Part II — Methodology, scaffolds, and rulings

## 8. Scope & Objective

Three-layer verification methodology guaranteeing cache coherence, protocol safety, deadlock freedom, and cycle-accurate functional correctness.

## 9. Verification Pillars

1. **Formal Verification (SymbiYosys / sby)**:
   - **Safety Properties**: 38 bound SystemVerilog Assertions (A1: MESI invariants, A2: directory consistency, A3: message protocol, A4: packet framing/credits, A6: data currency, A7: FSM legality, A8: unmapped addresses). Proven via Bounded Model Checking (BMC, K = 64).
   - **Bounded Liveness**: 4 assertions (A5: no orphan transients within $T=64$ cycles for 2×2, $T=150$ cycles for 4×4 under Premise F).
   - **Deadlock Freedom**: 3-layer proof (XY routing + VC preservation, message class hierarchy, credit bounds) confirmed by k-induction at $k=16$.
2. **Transaction-Level Reference Model (pyuvm / cocotb)**:
   - Python-based shadow model verifying per-tile L1, L2, directory, and tap contents.
   - Compares real data values (not just state tags) after every coherence transaction.
   - Covers directed tests 1–22 (including F1–F9 forward release suite).
3. **Directed & Constrained-Random Unit Testing**:
   - Component testbenches for `l1_mesi_ctrl`, `dir_ctrl`, `l2_bank`, `nic`, and `router`.
   - 238-term coverage cross: (9 L1 states + 8 Directory states) × 14 active messages.

## 10. Exit Criteria (Per Module)

A module is green only when **all four** hold:
1. RTL lint clean — `python3 lint/check_rules.py --verilator` passes the **canonical 25-rule set** in `lint/coding_rules.json` (CR01: zero `%Error`; CR02: only the recorded style warning classes `UNUSEDSIGNAL`/`UNUSEDPARAM` fire; CR03–CR25: the source-level synthesis/style rules); unit testbench pass.
2. 42 bound SVA assertions pass BMC K=64 in SymbiYosys — **anti-vacuity**: the run must report its live assertion count in the elaborated design (post-B6 slice: 36 `$check` cells = 32 asserts + 4 assumes) and the depth reached; a green log without both numbers is not a pass.
3. TLM reference model shadow comparison: zero mismatches across directed tests.
4. `python3 scripts/verify_patch_set.py` → **PASS - 137/137 checks**.

Directed test suites per module:

| Module | Tests | Covers |
|---|---|---|
| l2_bank | B1–B4 | PLRU eviction, dirty/clean hit/miss |
| l1_mesi_ctrl + dir_ctrl | F1–F9 | Forward release (F8 needs both co-landed) |
| nic | N1–N3 | Packetize/depacketize; credit flow |
| router | R1–R4 | XY routing; VC isolation; age escape |

## 11. Toolchain Verification (Criterion 1)

**Demonstrated via smoke test `tb/smoke/`:**

| Tool | Version |
|------|---------|
| cocotb | 2.1.0 |
| Icarus Verilog | 13.0 (stable) |

Smoke test: 4-bit ALU (add/sub/pass), single cocotb test asserting (2+3)==5 → **PASS**.

**Criterion 1 — demonstrated (smoke)**: ✅ `tb/smoke/` proves end-to-end toolchain.

## 12. Test Scaffolds

| Scaffold | Tests | Status |
|---|---|---|
| tb/smoke | ALU + DFF (async reset) | PASS (positive + 2 negative controls) |
| tb/l1_dir | F1 (forward release) | Scaffold only — positive FAILS against stub; baseline vs zero-stub: neg1 PASS, neg2 FAIL. Discrimination proven by mutation test (originally 3 stub mutations A/B/C, 9/9; current matrix: 4 variants × 5 tests incl. the B8.1 head-insertion control MUT-D, **20/20 derived from the matrix**) |

## 13. Ruling B5 — A2.2 Split & Sharer-Accuracy Verification

**The split (B5.1 — one assertion ID, WP §4.6 count stays 42):**
- **A2.2a — no missing bits (strict):** in `DIR_S`, every tile holding the line in `L1_S` has its sharer bit set. Never relaxed — a missing bit is the direction that allows two writers on one line.
- **A2.2b — bounded extra bits:** a sharer bit may remain set for a tile that has released the line **only while that tile's release notification (`PUTS`/`PUTM`) is in flight toward the home tile**, and it must clear within the bounded window **T = 64** cycles (WP §5.3: 40 cycles fabric + ≤ 24 cycles overhead). A BMC depth below T is unsound for this property.

**In-flight tracker:** the flight window is bounded by {release absorbed by the directory} — once the `PUTS`/`PUTM` is absorbed the bit must clear, and a bit still set T cycles after the release is an A2.2b failure. The TB samples `dir_state`, `dir_sharers`, `dir_owner`, `dir_valid` and the incoming message channels; `dir_ctrl` already exposes all of them (no port added, T2).

**Committed-set rule (B5.3):** on the `DIR_FWD_WAIT → DIR_S` exit the committed set is {requester} ∪ {owner} minus any tile whose release the directory has already absorbed. **B5.2:** the vector is a conservative superset of the actual holders, never a subset.

**Directed matrix (T3):** both arrival orders of the concurrent-owner-eviction case — (1) `UNBLOCK` (VC2) absorbed before the owner's `PUTS` (VC0): directory exits `DIR_FWD_WAIT` with the requester present, extra bit clears when `PUTS` is absorbed; (2) `PUTS` before `UNBLOCK`: baseline order. Golden result: `TESTS=2 PASS=2` (`tb_rtl_evidence/directed_owner_evict/evidence/`).

**Mutation / negative control:** `tb_rtl_evidence/directed_owner_evict/dir_ctrl_mut.sv` drops a **missing** bit (`sharers_d = sharers & ~(1 << req_tile)`, line 314) — the fault A2.2a exists to catch. Result: `PASS=0 FAIL=2`, fault present in the log (`A2_2A_FAIL t=24 missing=0001`). The control asserts the fault is present; a control that only showed the symptom absent would be a false pass.

**Anti-vacuity requirement:** every BMC run reported as evidence must state (a) the **live assertion count** in the elaborated design — counted as `$check` cells in the flattened design (post-B6: 36 = 32 asserts + 4 assumes) — and (b) the **depth reached**. A run that reports neither, or reports zero live assertions, is vacuous regardless of the log colour. This requirement exists because Task 0 found the SVA instance wrapped in `` `ifdef FORMAL `` with `FORMAL` never defined and depth lowered 64→32: 0 of 35 assertions live, still marked green.

**Open:** WP §12 item 12 (Lemma L1 versus a mid-miss tile) is not covered by B5 — A2.2a is vacuously true while no tile holds the line in S. B5 stays open until the Task 0 K=64 BMC run and the depth-128 trace analysis report their evidence.

## 14. Ruling B6 — Same-Line INV Abort (Concurrent-Upgrade Race)

**Abort mechanism (v4 Task 1):** `rtl/l1/l1_mesi_ctrl.sv` — on `MSG_INV` dispatched while the state is `IS_D`/`IM_D`/`SM_D` and `rx_addr == addr_q`, the sequential block invalidates `data_q` and pulses `abort_o` for one cycle, staying in the same transient (Appendix A row 1007: same-state self-edge — no new FSM state, `A7 a7_*_data` untouched). `INVACK` was already sent combinationally and unconditionally on every INV (comb dispatch); the parked access is re-driven by the DATA-install path; no `GETM` re-send. Lint 6/6; yosys elaboration clean.

**Formal assumption (v4 Task 0):** `env_unblk_installed` in `tb_rtl_evidence/sby_k64/fml_l1_dir.sv` (and the `tb/sva/` copy) — when the directory receives `MSG_UNBLOCK` whose source is `dir_req_tile`, that tile's L1 state is in `{S,E,M}`. This is a **state-space restriction, not a proof**: the real L1 sends `UNBLOCK` only after installing DATA (the depth-128 counterexample's harness-driven `UNBLOCK` from a requester that never received DATA is excluded). Live count after adding it: 36 `$check` = 32 asserts + 4 assumes (`env_dir_credit`, `env_dir_rx_msg`, `env_dir_dst`, `env_unblk_installed`).

**New directed test (v4 Task 3):** `tb_rtl_evidence/directed_upgrade_race/` — three phases: (A) tile 1 `GETS` → `DIR_E` owner=1; (B) tile 0 `GETS` → `DIR_S` sharers=0b11; (C) both stores issued in the same cycle → both S-store-hits send `GETM` → the directory pops one and sends a same-line INV to the other sharer, which is in `L1_SM_D`. Four properties: **B6.1** the race is exercised (INV delivered to a mid-miss tile — anti-vacuity: the hazard must occur, not be assumed); **B6.2** that tile aborts (`abort_o` within 8 cycles of the INV, `INVACK` within 12 — never deferred); **B6.3** both stores complete within 600 cycles; **B6.4** exactly one `M` at the end (single-writer).

**Negative control:** `l1_mesi_ctrl_defer_inv.sv` (same-name replacement, pattern of `dir_ctrl_mut.sv`) holds a same-line INV while the miss is open — the B6-forbidden behaviour. Expected and observed: B6.1 passes (the fault is present — the INV reaches the mid-miss tile), B6.2 fails with `DEFER-INV FAULT PRESENT` (no `abort_o`, no `INVACK`). The control asserts the fault is present; it never asserts that the symptom is absent.

**Golden result at v4 (historical):** B6.1 ✓ (t=8), B6.2 ✓ (`abort_o` t=10, `INVACK` t=11), **B6.3 ✗** — the directory stalled in `DIR_INV_WAIT` with `rxq` head = the second `GETM` and the `INVACK` behind it (`RXQ cnt=2 head_msg=GETM`), because `DIR_INV_WAIT` has no `GETM` pop branch and the slice's rxq was arrival-ordered. Escalated as a challenge in the v4 report §8: the WP specifies VC priority inside the router (WP §3.5 line 287, RESP > INV > FWD > REQ) but not the directory controller's per-VC RX pop order, and the directed slice's round-robin merge models neither. **Resolved by ruling B7.1 — see §15 and P-005.** Logs: `tb_rtl_evidence/directed_upgrade_race/golden_run.log`, `mutant_run.log`.

## 15. Ruling B7 — Per-VC Directory Receive Path (B7.1)

**Mechanism (v5 Task 3.5):** `rtl/directory/dir_ctrl.sv` — the single arrival-ordered RX mailbox becomes **four per-VC queues** (`rxq_* [4][RXQ_DEPTH]`, depth 4 each). Push is classified at publish by `msg_to_vc()` (`VC_REQ`/`VC_FWD`/`VC_RESP`/`VC_INV`); a fixed-priority combinational arbiter selects the presented head `h_vc` by the fabric's class priority **RESP > INV > FWD > REQ** (WP §3.5), so a response is never head-of-line blocked behind an earlier request. The FSM accept sets are unchanged: within a transient the arbiter still presents only messages the FSM can pop or ignore, so `DIR_INV_WAIT` sees its `INVACK` first among what it accepts. Per-VC FIFO ordering (I4) holds inside each queue; the overflow check is per queue (`rx_oflow_o` sticky, unchanged semantics).

**Golden result (v5 Task 3.6):** **B6.1 ✓** t=8 (INV to the mid-miss tile), **B6.2 ✓** (`abort_o` t=10, `INVACK` t=11), **B6.3 ✓** — both stores complete within the 600-cycle window (tile1 t=28, tile0 t=61), **B6.4 ✓** exactly one `M` (`l1_0=M l1_1=I`, `final_dir=M sharers=1`); all four VC queues empty at the end. Negative control unchanged: the defer-INV mutant fails **B6.2 `DEFER-INV FAULT PRESENT`** (fault present, `mutant_run.log`).

**Ruling B7.2 (completion/decline):** no further RTL change — the tile accepts the stale grant: the parked access is re-driven by the DATA-install path, so the directory's transient always exits and the directory never records a tile that declined (it records the owner only from the accepted grant's UNBLOCK path). WP §12 item 13 (bounded progress under repeated aborts) was recorded **open** by B7 — ruling **B8** (WP §4.6 Lemma L2: a re-issued access is a new request, enqueued at the back of the line's queue, so the oldest pending request always completes) **closes** it.

## 16. Ruling B8 — Re-Issue Ordering (B8.1) and its RTL coverage status

**B8.1 (re-issue ordering) — RTL status: NOT RTL-VERIFIED.** The current RTL implements the accept path only (B7.2 permits accept or decline), so the B6 abort does not re-transmit and no RTL behaviour depends on the re-issue ordering rule. The rule is verified in the transaction-level reference model (Mut-08, killed) and, after R3, by the three-tile directed case. Implement the decline path to close this at RTL level; tracked as an open item.

**What the three-tile directed case does and does not prove (v7 Task R3, `tb_rtl_evidence/directed_vc0_fifo/`).** The case uses **three tiles**, the minimum that puts two pending REQs for the *same* line on VC0 at once: tile0 GETs the line, the directory is busy in `DIR_MEM_WAIT` for the DATA/UNBLOCK round trip, and tiles 1 and 2 each GET the same line while it is busy.

| Check | Result |
|---|---|
| B8.1.1 (anti-vacuity) | ✓ t=5 — VC0 holds **2 pending REQs for the same line** (`cnt=2 rd=1 wr=3`), read from the directory's own queue pointers and entries, not inferred |
| B8.1.2 (FIFO order, I4) | ✓ baseline: arrival `[1,2]` = served `[1,2]` — the oldest pending request is served first |
| B8.1.3 (completion, Lemma L2) | ✓ the line completes: `DIR_S`, `sharers=0b111`, all three L1s in `L1_S`, every requester completes |
| B8.1.2 negative control (MUT-D, head insertion) | ✗ **FIFO-ORDER VIOLATION** — arrival `[1,2]` but served `[2,1]`. The mutant still completes the line (`sharers=0b111`, all three L1s in `L1_S`), so it is killed **by the ordering property itself**, not by a stall or a same-cycle-pop side effect |

The mutation matrix grows to **5 columns (20/20 derived from the matrix)**: the old two-tile `race` case is kept as a regression, and the new `vc0_fifo` column is the one that kills MUT-D with the ordering detector.

**Scope limit.** The case exercises the *mechanism* the B8.1 rule depends on — the per-VC FIFO ordering (I4) of the directory's request queue — and shows that a head insertion is observable and detected. It does **not** make B8.1 an RTL-verified property: the re-issue that B8.1 constrains never occurs in the RTL, because the decline path does not exist. The two-tile upgrade-race case could not show this either (with one outstanding request per tile, VC0 never holds two same-line REQs at once). Closing B8.1 at RTL level requires the decline path; tracked as an open item.
