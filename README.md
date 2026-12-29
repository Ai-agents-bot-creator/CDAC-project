<div align="center">

# ZedBoard 2x2 Cache-Coherent NoC (`fix-v2`)

**FPGA-Optimized 2x2 MESI Cache-Coherent Multicore 2D Mesh Network-on-Chip**

[![Upstream Base](https://img.shields.io/badge/Base%20Branch-fix%2Ffunctional--correctness-blue?style=for-the-badge&logo=github)](https://github.com/dkolhe21/cdac_project/tree/fix/functional-correctness)
[![Target FPGA](https://img.shields.io/badge/Target-ZedBoard%20XC7Z020-blue?style=for-the-badge&logo=xilinx)](syn/fpga/zedboard_board.xdc)
[![Protocol](https://img.shields.io/badge/Coherence-MESI%20Directory-purple?style=for-the-badge)](rtl/directory/dir_ctrl.sv)
[![Topology](https://img.shields.io/badge/Topology-2x2%202D%20Mesh%20XY-orange?style=for-the-badge)](rtl/mesh/mesh_top.sv)

</div>

---

## Release History: `v1` -> `v2`

This repository builds directly on upstream branch **[`dkolhe21/cdac_project` (`fix/functional-correctness`)](https://github.com/dkolhe21/cdac_project/tree/fix/functional-correctness)** (**v1**), preserves all v1 correctness fixes, resolves additional corner-case RTL/interface bugs discovered in an independent audit (**v2**), upgrades the verification suite (`tb/independent/`), and restores `formal/` and `single_tile/formal/` for local SymbiYosys (`sby`) runs.

### What `v1` Solved (`fix/functional-correctness`)

Upstream branch [`https://github.com/dkolhe21/cdac_project/tree/fix/functional-correctness`](https://github.com/dkolhe21/cdac_project/tree/fix/functional-correctness) established the initial functional baseline and fixed 10 major defects across `rtl/`, `single_tile/rtl/`, and `tb/`:

1. **L2 Victim Write-Back Address Corruption:** Latched victim addresses inside `l2_bank` / `l2_mem_adapter` / `l2_ctrl` / `cpu_tile` rather than rebuilding them from live context registers.
2. **Directory Bank Response Aliasing:** Added a response scoreboard and `dir_rsp_is_write` tag so write responses are never consumed as read fill data.
3. **Transient Release Drops & Missing Victim Re-Issue:** Gated releases on matching line addresses in transient directory states and added `MSG_PUTACK` + conflict-victim miss re-issue in `l1_mesi_ctrl`.
4. **Late/Duplicate `INVACK` Blocking VC2:** Consumed late `INVACK`s via `inv_sent_mask` / `dup_mask` instead of leaving `VC_RESP` stalled.
5. **Directory TX Overflow Protection:** Added FSM send-retry + held bank responses when the TX queue lacked capacity.
6. **Intra-Tile VC Priority:** Fixed `VC_PRIO` concatenation order in `intra_tile_mux` to `RESP > INV > FWD > REQ`.
7. **Router Age-Escape Tie-Break (Ruling B1):** Changed `router` aging arbitration to select the oldest aged VC (with class priority tie-breaking) rather than the first aged VC in fixed order.
8. **L2 Write-Back Queue Backpressure:** Added backpressure on bank requests in `l2_mem_adapter` to prevent write-back queue drops.
9. **`DIR_M` Self-Read & `DIR_INV_WAIT` `PUTM`:** Forwarded `DIR_M` owner `GETS` to the owner instead of stale bank data, and wrote dirty `PUTM` payloads in `DIR_INV_WAIT`.
10. **Latch & Combinational Loop Cleanup:** Fixed uninitialized temporaries and broke directory `UNOPTFLAT` paths.
11. **Independent Verification Harness & Vivado Synthesis:** Added spec-driven `tb/independent/` (unit tests + randomized scoreboard) and completed Vivado 2026.1 non-project batch implementation for `xc7z020clg484-1` (`0` errors, `0` critical warnings, WNS `+0.251 ns`, WHS `+0.010 ns`, LUT `92.1%`).

### Remaining Gaps Found in `v1`

An audit of `fix/functional-correctness` identified the following open bugs and verification gaps:

- **L1/MUX RX Backpressure & `CORE_FLUSH` Stall Races:** `cpu_tile` tied `u_mux.l1_rsp_ready` to `1'b1`, leaving `l1_mesi_ctrl` exposed to `rx_oflow` under back-to-back RX arrivals while `rx_pending` awaited TX space; `CORE_FLUSH` could inspect/mutate state without honoring `core_req_ready`; and `core_req_ready` checked `tx_free >= 1` despite miss-with-victim emitting 2 TX packets (`tx_free >= 2`), omitting `!vic_valid`.
- **`UNOPTFLAT` in L1 Controller:** `l1_mesi_ctrl` still exhibited Verilator `UNOPTFLAT` circular combinational warnings through `tx_push_ok` and `rd_slot_b`.
- **Directory Corner Cases:** `EVICT_INV_SHARERS` dropped `PUTM` dirty payloads / `v_dirty` / `PUTACK` and `PUTS` `PUTACK`; `DIR_INV_WAIT` accepted `PUTM` without sending `PUTACK`; and because `MSG_INVACK` shares `VC_RESP` with `MSG_UNBLOCK`, a stale/duplicate `INVACK` at the head of `VC_RESP` could deadlock `DIR_MEM_WAIT` or non-matching `h_addr != dline` transient states.
- **Testbench & Formal Tree Gaps:** `formal/` and `single_tile/formal/` had been removed (causing `scripts/sv_audit.py` to fail and blocking local `sby` formal checks), while `tb_independent.sv` drove one tile at a time (`op()` did not exercise 4-tile concurrent contention, true Cycle-by-Cycle Ready/Valid stability under backpressure, or `DIR_EVICT`/`DIR_MEM_WAIT` unit regressions).

### What `v2` Fixed & Upgraded (This Repository)

All RTL changes are mirrored cleanly across both **2x2 (`rtl/`)** and **1x1 (`single_tile/rtl/`)**, with every **v1** invariant preserved:

1. **L1 Registered RX Backpressure & Clean Core Handshake (`l1_mesi_ctrl.sv`, `cpu_tile.sv`):**
   - Added `output logic noc_rsp_ready` driven purely by flip-flops (`rx_active || !rx_pending`) and wired it to `u_mux.l1_rsp_ready` (replacing `1'b1`), eliminating `rx_oflow` without introducing combinational ready loops.
   - Gated RX reassembly and `rx_publish` with `noc_rsp_valid && noc_rsp_ready`.
   - Aligned `core_req_ready = is_stable(state) && !vic_valid && !core_evict_valid && !rx_pending && (tx_free >= 3'd2)`.
   - Separated `core_flush_hs` from `core_mem_hs`, prioritized `if (rx_pending)` ahead of local evictions/requests, and gated all `CORE_FLUSH` state/response effects on `core_flush_hs`.
   - Inlined TX capacity checks (`{1'b0, iss_n} <= tx_free`) and decoupled `rd_slot_b` / `vic_*` combinational blocks, removing all Verilator `UNOPTFLAT` warnings.
2. **Directory Release & `VC_RESP` Deadlock Fixes (`dir_ctrl.sv`):**
   - **`EVICT_INV_SHARERS`**: On `MSG_PUTS`, sends `MSG_PUTACK` and clears `h_src` from `v_sharers_d` and `inv_mask_d`; on `MSG_PUTM`, writes dirty line data to the bank, sets `v_dirty_d = 1` and `line_dirty_d = 1`, clears `h_src`, and sends `MSG_PUTACK`.
   - **`DIR_INV_WAIT`**: On `MSG_PUTM`, sends `MSG_PUTACK` (matching `MSG_PUTS`).
   - **Stale `INVACK` Drain on `VC_RESP`**: Pops stale/unmatched `MSG_INVACK` ahead of `MSG_UNBLOCK`/other responses in `DIR_MEM_WAIT` as well as when `h_addr != dline` in `DIR_INV_WAIT`, `DIR_FWD_WAIT`, `EVICT_INV_SHARERS`, and `EVICT_RECALL_OWNER` (clearing `dup_mask[h_src]` when set).
3. **Restored Formal Sources (`formal/`, `single_tile/formal/`):**
   - Restored both formal suites and updated `formal_l1_hs_top.sv` to bind `.noc_rsp_ready(noc_rsp_ready)` for local SymbiYosys runs (note: formal solver runs are not executed in containers lacking `sby`; run locally with the commands below).
4. **Upgraded Independent & Unit Testbenches (`tb/independent/`):**
   - `tb_dir_unit.sv`: Added **T5** (`EVICT_INV_SHARERS + PUTM` bank write + `v_dirty` + `PUTACK`), **T6** (`DIR_INV_WAIT + PUTM` `PUTACK`), and **T7** (`DIR_MEM_WAIT` drains stale `INVACK` ahead of `UNBLOCK` in `VC_RESP`).
   - `tb_l1_victim.sv`: Wired `noc_rsp_ready` and added **T2** (`noc_rsp_ready` deasserts when `rx_pending` stalls), **T3** (`CORE_FLUSH` held cleanly while `core_req_ready == 0` / `rx_pending`), and **T4** (core hit held when `tx_free == 1`).
   - `tb_independent.sv`: Upgraded `op()` to standard Ready/Valid Core<->L1 handshaking, added continuous `prev_stall_q` protocol stability assertions (`core_req_valid` & request payload held across stalls), and added **`MODE[7]`** (4-tile concurrent stress with backpressure + interleaved flushes).
   - `tb/independent/Makefile`: Defaulted `MODE ?= 255` and added overridable `VL_JOBS` / `VL_CFLAGS`.

---

## Verification Summary (Observed Runs)

All checks below ran cleanly after the final v2 RTL/TB edits (see [`docs/FUNCTIONAL_STATUS.md`](docs/FUNCTIONAL_STATUS.md) for full details):

| Check | Scope | Result |
| :--- | :--- | :--- |
| `make audit` (`scripts/sv_audit.py`) | 16 2x2 RTL + 16 single-tile RTL + XDCs + formal + TB tree | **PASS (0 issues)** |
| `verilator --lint-only -Wall` | `make lint`, `make -C single_tile lint`, and all 5 formal tops (`-DFORMAL`) | **0 errors, 0 warnings** |
| Unit Testbenches (`tb/independent/`) | `router_age`, `mux_prio`, `nic_vc`, `dir_unit` (T1–T7), `l1_victim` (T1–T15), `wb_guard`, `reset_leds` | **7/7 suites PASS (0 failures)** |
| `tb_independent` (`MODE=239` & `MODE=255`) | `SEED=1 OPS=1000` (`MODE=239` w/ 128-line sweep: `1340R/767W/503F`; `MODE=255`: `1214R/768W/503F`) + `seeds N=10 OPS=600 MODE=255` | **12/12 runs PASS (`0` failures)** |
| Repo SV Suites (Verilator 5.006) | `make sim_verilator`, `make sim_fpga_verilator`, `make -C single_tile sim_verilator sim_top_verilator` | **4/4 PASS** |
| Formal Proofs (`yosys 0.23` + `z3 4.8.12`) | `rtl/prim/reset_sync.sv` & `single_tile/rtl/reset_sync.sv` (BMC depth 10 + induction step 4) | **2/2 PASS** |
| Golden TypeScript Model (`make test`) | `tsx --test src/simulation/noc2x2.test.ts` | **14/14 PASS** |

---

## Repository Structure

```text
├── rtl/                    # 2x2 Mesh SystemVerilog RTL (core, l1, l2, directory, router, nic, tile, mesh)
├── single_tile/            # Standalone 1x1 RTL, formal, synthesis, and testbenches
├── formal/                 # SymbiYosys formal harnesses & properties (2x2)
├── tb/
│   ├── independent/        # Spec-driven 2x2 coherence TB, Ready/Valid monitor, & 7 unit TBs
│   ├── sv/                 # SystemVerilog testbenches (tb_mesh_2x2.sv, tb_fpga_top.sv)
│   └── cocotb/             # Cocotb Python tests and reference model
├── syn/fpga/               # ZedBoard XC7Z020 XDC constraints, Vivado & Yosys synthesis scripts
├── docs/                   # Status report, live progress, architecture comparisons, & optimization reports
├── scripts/                # RTL audit utilities (sv_audit.py)
├── src/                    # Interactive cycle-accurate NoC workbench (React + TypeScript + Vite)
└── Makefile                # Simulation, lint, formal, synthesis, audit, & model test targets
```

---

## Local Verification, Formal & FPGA Synthesis Commands

```bash
# 1. Structural Audit, Verilator Lint, & TypeScript Golden Model
make audit && make lint && make test

# 2. Independent Verification Suite (Verilator)
make -C tb/independent router_age mux_prio nic_vc dir_unit l1_victim wb_guard reset_leds
make -C tb/independent run SEED=1 OPS=1000 MODE=239   # full suite + final 128-line read sweep
make -C tb/independent run SEED=1 OPS=1000 MODE=255   # full suite + reset-in-traffic
make -C tb/independent seeds N=10 OPS=600 MODE=255

# 3. Repo SystemVerilog Suites (Verilator 5.006 & Single-Tile)
make sim_verilator sim_fpga_verilator
make -C single_tile lint sim_verilator sim_top_verilator

# 4. Formal Verification (requires sby + YosysHQ >= 0.36 / z3 locally)
make formal
sby -f single_tile/formal/single_tile.sby

# 5. ZedBoard FPGA Synthesis (Vivado 2026.1 / Yosys)
make synth_vivado
```

---

## Documentation & Reports

- [Functional Status — Fixed Bugs & Known Limits (`v1` + `v2`)](docs/FUNCTIONAL_STATUS.md)
- [Existing vs Proposed Architecture](docs/existing_vs_proposed.md)
- [Optimization Evolution Report](docs/results/optimization_evolution_report.md)
- [Resource Optimization Report](docs/results/resource_optimization_report.md)
- [Verification Outputs](docs/results/verification_outputs.md)
