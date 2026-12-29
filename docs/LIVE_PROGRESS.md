# Live Progress Report — `cdac_project_fix_v2`

**Last Updated:** 2026-12-21 (Milestone 7)  
**Status:** COMPLETED (QuestaSim Base Coverage Report, Closure TB, `covergroup` Monitor & `.do` Merge/Waiver Scripts Ready; Zero RTL Changes)  
**Scope:** Strictly isolated to `cdac_project_fix_v2/`  
**Verified Toolchain:** Verilator 5.006 (`Debian 5.006-3`), `yowasp-yosys 0.72` (`read_slang`), `cvc5 1.0.3`, `z3 4.8.12`, `tsx` (`node:test`), Python 3 (`scripts/sv_audit.py`, `hw-design-docs/scripts/check_docs.py`)

---

## Milestones
- [x] Baseline environment & tool discovery
- [x] Apply `v2` protocol/coherence fixes (`l1_mesi_ctrl.sv`, `nic.sv`, `dir_ctrl.sv`, `cpu_tile.sv`, `router.sv`) identically across `rtl/` and `single_tile/rtl/`
- [x] Diagnose `v2` Vivado `post_opt_utilization.rpt` LUT bloat (`61,182 -> 61,095` `114.84%`, `-87` LUTs) & implement Milestone 5 ZedBoard LUT fit optimizations (`CORE_EN`/`L1_ACTIVE`, `intra_tile_mux` `vc_used` bank pruning, `fpga_mem` sync BRAM zeroing, `dir_ctrl` & `l1_mesi_ctrl` `LADDR_W=26` internal narrowing + factored bank ops)
- [x] Update formal harnesses (`formal_l1_hs_top.sv`, `single_tile/formal/formal_l1_hs_top.sv`, `single_tile/Makefile`) & pass `-Wall -DFORMAL` lints across all 5 harnesses (`0` warnings)
- [x] Verify all unit (`7/7`), independent 2×2 (`MODE=239`, `MODE=255`, 10-seed sweep), repo SV (`4/4`), and TypeScript golden model (`14/14`) suites after Milestone 5 RTL edits
- [x] Generate & validate 10-file `hw-design-docs` suite (`docs/00_ARCHITECTURE.md` … `docs/08_PORTFOLIO_BIO.md` + `docs/AI_SCRATCHPAD.md`), sync `docs/FUNCTIONAL_STATUS.md` & `docs/LIVE_PROGRESS.md`, clean build artifacts, and pass post-cleanup gates
- [x] **Milestone 6:** Fix all formal-verification blockers (`read_slang -j 1`, scoped `-DFORMAL_ROUTER`, `emit_msg` -> `` `EMIT_MSG ``, `router` `comb_arb`/framing invariants, `dir_ctrl` `b_lru_evict` hoist, `core_evict_valid==0`), prove `prove_l1_hs` (2×2 & 1×1) unbounded with `cvc5 1.0.3`, re-run full functional regression (`0` failures), and publish `docs/FORMAL_FIX_REPORT.md`
- [x] **Milestone 7:** Analyze QuestaSim `2024.1` `tb_mesh_2x2` `-cover bcesft` report (`49.03%` filtered), publish `docs/COVERAGE_BASE_REPORT.md`, add `tb/sv/tb_mesh_cov_extra.sv` (Verilator-passed Phases 1–6), `tb/sv/noc_func_cov.sv` (`-Wall` lint clean), `scripts/questa_cov_run.do`, and `scripts/questa_cov_exclusions.do` with **zero RTL edits**

---

## Summary of Milestone 5 Optimizations (`cdac_project_fix_v2`)

1. **Explicit Passive L1 Specialization (`l1_mesi_ctrl.sv`, `cpu_tile.sv`, `mesh_top.sv`, `fpga_top.sv`):**
   - Added `CORE_EN` (`1` = active L1 with merged 512b `rx_line`, `LADDR_W=26` internal line addrs, precomputed match flags; `0` = minimal ~35-FF passive NoC `INV`/`FWD` responder/drainer). Wired `mesh_top #(.L1_ACTIVE(4'b0001))` in `fpga_top` (keeping `L1_ACTIVE=4'b1111` default for 4-tile simulation). Lifted `way_valid`/`way_tag`/`way_state`/`tx_cnt`/`tx_busy`/`rx_pending` to module scope so all `tb_l1_victim` and `tb_independent` probes remain intact.
2. **Mux Bank Pruning (`rtl/tile/intra_tile_mux.sv`, `single_tile/rtl/intra_tile_mux.sv`):**
   - Added `vc_used(s, v)` pruning 3 unused `MSRC × VC` `RAM32M` banks per tile (`-576` LUTRAMs across 4 tiles) with guarded `q_wr`/`q_rd`/`q_cnt` and arbitration.
3. **Synchronous BRAM Read Zeroing (`rtl/mesh/fpga_mem.sv`, `single_tile/rtl/fpga_mem.sv`):**
   - Folded unwritten-line zeroing into synchronous `always_ff @(posedge clk)` BRAM read of `mem_rdata_q`, eliminating `was_written_q` and `2,048` combinational `LUT2`s across 4 tiles while preserving exact 1-cycle `S_MEM_RD -> S_FILL_WAIT` latency.
4. **Directory Internal Narrowing & Bank Factoring (`rtl/directory/dir_ctrl.sv`, `single_tile/rtl/dir_ctrl.sv`):**
   - Preserved 32b `dline`/`v_addr` (`tb_dir_unit`), narrowed internal slot/queue addrs to `LADDR_W=26` (`rxq_meta_ram` `39b->33b`), precomputed shared match/bitmask wires, and factored duplicate `bank_req_*` branches into `do_bank_rd`/`do_bank_wr`/`do_bank_wr_dirty`.
5. **10-File Design Documentation Suite & Check Script Fix (`docs/`, `hw-design-docs/scripts/check_docs.py`):**
   - Generated `00_ARCHITECTURE.md` … `08_PORTFOLIO_BIO.md` + `AI_SCRATCHPAD.md` (with dynamic optional `--wp`/`--build-order` handling in `check_docs.py`).

---

## Verified Post-Edit Results (Milestone 5)

- `python3 scripts/sv_audit.py`: **PASS** (`16 2x2 RTL + 16 single_tile RTL + ZedBoard XDCs + build/tb suites verified (0 issues)`).
- `python3 hw-design-docs/scripts/check_docs.py --docs docs`: **PASS** (`0` failures).
- `../node_modules/.bin/tsx --test src/simulation/noc2x2.test.ts`: **14/14 PASS (0 fail)**.
- `verilator --lint-only -Wall`: **0 errors, 0 warnings** across `make lint` (`fpga_top`, `mesh_top`), `make -C single_tile lint` (`single_tile_top`), and all 5 formal tops (`formal_router_top` w/ `-DFORMAL -DFORMAL_ROUTER`, `formal_l1_hs_top` 2×2 & 1×1, `formal_mesh_2x2_top`, `formal_single_tile_top` w/ `-DFORMAL`).
- `make -C tb/independent router_age mux_prio nic_vc dir_unit l1_victim wb_guard reset_leds`: **7/7 PASS**.
- `make -C tb/independent run SEED=1 OPS=1000 MODE=239`: **INDEPENDENT_TB PASSED** (`reads=1340 writes=767 flushes=503 seed=1 bank_pending_max=2`).
- `make -C tb/independent run SEED=1 OPS=1000 MODE=255`: **INDEPENDENT_TB PASSED** (`reads=1214 writes=768 flushes=503 seed=1 bank_pending_max=2`).
- `make -C tb/independent seeds N=10 OPS=600 MODE=255`: **SEEDS: pass=10 fail=0 of 10**.
- `make sim_verilator`: **TB_MESH_2X2 PASSED**.
- `make sim_fpga_verilator`: **TB_FPGA_TOP PASSED**.
- `make -C single_tile sim_verilator`: **TB_SINGLE_TILE PASSED**.
- `make -C single_tile sim_top_verilator`: **TB_SINGLE_TILE_TOP PASSED**.
- **Vivado `v.2024.2` Measured (`all_reports_40b48dfb.txt`):** `tb_fpga_top` **PASSED** (`2875 ns`); post-synth `46,257` LUTs (`86.95%`); final routed **`44,368 / 53,200` Slice LUTs (`83.40%` = `35,926` Logic + `8,442` LUTRAM)**, `22,067` FFs (`20.74%`, `0` latches), `122/140` BRAM (`116 RAMB36E1 + 12 RAMB18E1`), **ALL timing MET (`WNS = +0.809 ns`, `WHS = +0.012 ns`, `WPWS = +3.000 ns`, `0/143,286` fails)**, **`0.581 W` (`31.7 °C`)**, `0` DRC errors.
- **Pending Local Runs:** `make formal` (`sby` + YosysHQ `>= 0.36`) and physical ZedBoard hardware flash.
