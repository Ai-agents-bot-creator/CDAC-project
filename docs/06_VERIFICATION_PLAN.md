# 06 — Verification plan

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

---

## 7. Exit criteria

A revision is declared **green** only when all conditions below hold conjunctively:
1. `python3 scripts/sv_audit.py` returns **0 issues**.
2. `verilator --lint-only -Wall` returns **0 errors, 0 warnings** on `fpga_top`, `mesh_top`, `single_tile_top`, and all 5 formal tops under `-DFORMAL`.
3. All **7** unit testbenches (`router_age`, `mux_prio`, `nic_vc`, `dir_unit`, `l1_victim`, `wb_guard`, `reset_leds`) pass with `0` failures.
4. `tb_independent` passes `MODE=239` (`1000` ops), `MODE=255` (`1000` ops), and multi-seed sweep (`seeds N=10 OPS=600 MODE=255`) with `0` mismatches/drops.
5. `tb_mesh_2x2`, `tb_fpga_top`, `tb_single_tile`, `tb_single_tile_top`, and `tsx --test src/simulation/noc2x2.test.ts` (**14/14**) all pass.
6. Local workstation Vivado (`make synth_vivado`) achieves XC7Z020 slice LUT/BRAM/FF fit and positive `WNS`/`WHS`/`WPWS` closure before programming hardware bitstreams.
