# 03 — Changelog

## Milestone 7 — 2026-12-21 (QuestaSim Code & Functional Coverage Closure Package)
- **Added:** `docs/COVERAGE_BASE_REPORT.md` (exact baseline analysis of user's QuestaSim `2024.1` `tb_mesh_2x2` `-cover bcesft` run: `49.03%` filtered instance coverage, DU breakdown `27.04%–100%`, Bucket A/B/C gap matrix), `tb/sv/tb_mesh_cov_extra.sv` (directed coverage-closure TB exercising `DIR_EVICT` on `H0..H3`, L2 `wr_evict`, `CORE_FLUSH` `I/S/E/M`, `mem_ready=0`, `in_window=0/1`, complement data toggles, and concurrent bursts), `tb/sv/noc_func_cov.sv` (non-intrusive `bind mesh_top` SV `covergroup` functional coverage monitor), and `scripts/questa_cov_run.do` + `scripts/questa_cov_exclusions.do`.
- **Verified:** Zero RTL edits made (preserving Vivado `2024.2` closure `44,368` LUTs / `WNS = +0.809 ns` and Milestone 6 formal fixes); `sv_audit.py` **PASSED (`0` issues)**, `noc_func_cov.sv` `verilator --lint-only -Wall` **PASSED**, `tb_mesh_cov_extra.sv` Verilator simulation **PASSED (Phases 1–6)**, `check_docs.py` **PASSED (`46/46`, `0` fail)**.
- **Open:** Run `vsim -c -do scripts/questa_cov_run.do` locally on Windows QuestaSim `2024.1` to generate merged + waived `.ucdb` and HTML 100% closure reports.

## Milestone 6 — 2026-12-19 (Formal Verification Fixes & Zero-Regression Validation)
- **Added:** `docs/FORMAL_FIX_REPORT.md` documenting every formal root cause, exact fix, solver proof output, and zero-degradation functional regression.
- **Fixed:** Switched `formal/mesh_2x2.sby` & `single_tile/formal/single_tile.sby` to per-task `read_slang -j 1` with scoped `-DFORMAL_ROUTER`; replaced `l1_mesi_ctrl.sv` `task automatic emit_msg(inout ...)` with scoped `` `EMIT_MSG `` macro (2×2 & 1×1); initialized `router.sv` `comb_arb` loop indices and tightened `wb_link_inv_ok` + `FORMAL_ROUTER`-only `wb_vc_inv_ok` `mem` framing walk; hoisted `dir_ctrl.sv` `b_lru_evict` temporaries to top of `always_comb`; constrained `core_evict_valid == 1'b0` in both `formal_l1_hs_top.sv` harnesses (`P-010`, `P-012`).
- **Verified:** All 5 formal tops elaborate cleanly under `yowasp-yosys 0.72` `read_slang -j 1` (`0 errors, 0 warnings, 0 logic loops`); `prove_l1_hs` (2×2 & 1×1) **PASSED** `depth 16` BMC, **unbounded temporal induction**, and 4/4 covers (`cvc5 1.0.3`); `reset_sync` (2×2 & 1×1) **PASSED** BMC `depth 10`; full functional suite (`sv_audit`, `lint`, `noc2x2.test.ts` `14/14`, `tb/independent` `7/7`, `MODE=239`/`255`, `10/10` seeds, `4/4` system SV TBs) **ALL PASS**.
- **Open:** Deep desktop `sby` runs for `prove_router`, `bmc_2x2`, `cover_2x2`, `bmc_1x1`, `cover_1x1` (`bitwuzla`/`boolector`/`cvc5` recommended) and physical ZedBoard hardware flash.

## Milestone 5 — 2026-12-17 (`v2` ZedBoard LUT Fit Optimization & 10-File Design Doc Suite)
- **Added:** Complete 10-file hardware design documentation suite (`docs/00_ARCHITECTURE.md` … `docs/08_PORTFOLIO_BIO.md` + `docs/AI_SCRATCHPAD.md`), `check_docs.py` dynamic `--wp`/`--build-order` check-count fix (`hw-design-docs/scripts/check_docs.py`).
- **Decided:** Landed Decisions `E` (`CORE_EN` / `L1_ACTIVE` passive L1 on idle tiles 1–3 in `fpga_top`), `F` (`intra_tile_mux` `vc_used` bank pruning), `G` (`fpga_mem` synchronous BRAM zeroing), `H` (`LADDR_W=26` internal address width in `dir_ctrl` & `l1_mesi_ctrl` keeping 32-bit TB-probed `dline`/`v_addr`), and `I` (`MMCME2_BASE` 50 MHz fabric clock + `led[*]` false-path).
- **Closed:** Unoptimized `v2` Vivado LUT bloat (`61,095` post-opt LUTs `114.84%` in `P-009`) resolved across `rtl/` & `single_tile/rtl/` — **Vivado `2024.2` measured routed `44,368 / 53,200` LUTs (`83.40%`), `22,067` FFs (`20.74%`), `122/140` BRAM, ALL timing MET (`WNS = +0.809 ns`, `WHS = +0.012 ns`), `0.581 W`** (`07_PHYSICAL_DESIGN.md` §4–§5, `00_ARCHITECTURE.md` §2/§5/§6, `06_VERIFICATION_PLAN.md` §6).
- **Open:** Local workstation `make formal` (`sby` + YosysHQ `>= 0.36`) and physical ZedBoard hardware JTAG LED test (`AI_SCRATCHPAD.md`).

## Milestone 4 — 2026-12-16 (`v2` Coherence, Backpressure, & Formal Suite Restoration)
- **Added:** Restored `formal/` (5 files) and `single_tile/formal/` (3 files); upgraded `tb/independent/` with `tb_nic_vc.sv`, `tb_dir_unit` T5–T7, `tb_l1_victim` T2–T7, Ready/Valid monitor `prev_stall_q`, and `MODE[7]` 4-tile concurrent stress; added Verilator Makefile targets (`lint`, `sim_verilator`, `sim_fpga_verilator`, `sim_top_verilator`).
- **Decided:** Landed Decisions `J` (FF-backed `l1_mesi_ctrl.noc_rsp_ready`), `K` (`tx_free >= 2 && !vic_valid && !rx_pending` + split `core_flush_hs`), and `L` (`DIR_MEM_WAIT` & transient stale `INVACK` drain on `VC_RESP`).
- **Closed:** `P-006`, `P-007`, `P-008`, and `UNOPTFLAT` warnings across `l1_mesi_ctrl.sv` and `dir_ctrl.sv` across both 2×2 and 1×1 trees.
- **Open:** Unoptimized `v2` synthesis exceeded XC7Z020 slice LUTs (`61,095` LUTs post-opt -> resolved in Milestone 5).

## Milestone 3 — V4 Post-Route Implementation (`fpga_top.bit` Fit)
- **Added:** `PORT_MASK` edge-port pruning + push-time `in_slot_*` metadata (`router.sv`), `8 × 16×64` BRAM `rxq_data` + `1`-bit `iss_data_is_bank` (`dir_ctrl.sv`), merged `line_buf` (`l2_mem_adapter.sv`), and zero-gating cleanup (`l2_ctrl.sv`).
- **Decided:** Landed Decision `D` (2-stage router + `PORT_MASK`) and `M` (`DMA_EN=0`).
- **Closed:** Pre-`opt` XC7Z020 LUT overflow (`64,623` V3 -> `48,740` V4 synth -> `47,870` V4 post-route, `89.98%`, `WHS = +0.029 ns`, `1.030 W`, `fpga_top.bit` generated).
- **Open:** `100 MHz` `WNS = -6.624 ns` (`led[2]` OBUF pad skew -> closed via MMCM `50 MHz` + LED false-path).

## Milestone 2 — V2/V3 Architecture & Timing Closure Pass
- **Added:** `intra_tile_mux` `1W+1R` `RAM32M` banks + `dir_req_flit_q` pipeline register; `single_port` `READ_FIRST` `l2_bank`; 2-stage router collapsing 20 `out_fifo`s; standalone `single_tile/` 1×1 project.
- **Decided:** Landed Decisions `A` (`8×4` Tree-PLRU directory), `B` (oldest aged VC), and `C` (`VC_RESP > VC_INV > VC_FWD > VC_REQ`).
- **Closed:** `P-002` (`141` levels `-113.048 ns` -> `15` levels `-6.351 ns`), `P-003` (`-99.1% CARRY4`), `FF` count halved (`48,645 -> 26,418`).
- **Open:** Router LUTRAM->arb path & pre-opt LUT count (`64,623` V3 -> resolved in Milestone 3).

## Milestone 1 — V1 Functional Baseline (`fix/functional-correctness`)
- **Added:** Core 16-module 2×2 RTL (`rtl/`), `tb/independent/` spec-driven harness, `tb/sv/` 3-seed LFSR + fault-injection TBs, `tb/cocotb/`, `syn/fpga/` ZedBoard constraints & Tcl scripts, and interactive TypeScript golden model (`src/simulation/noc2x2.ts`).
- **Closed:** `P-001` (unreset BRAM inference) and `P-005` (L2 victim address latching, directory response scoreboard, whole-packet `link_rem` lock, active-HIGH `BTNC` `reset_sync`, clean `zedboard_board.xdc`).
- **Open:** V1 `112,353` LUT (`211.19%`) overflow and `dir_ctrl` CAM timing failure (`P-002` -> resolved in Milestones 2–3).
