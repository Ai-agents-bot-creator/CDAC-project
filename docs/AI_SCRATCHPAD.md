# AI scratchpad

## Where we are

Milestone 6 is **complete** (`cdac_project_fix_v2/` — see `docs/FORMAL_FIX_REPORT.md`):
- All formal-verification blockers (`read -sv`, global `-DFORMAL_ROUTER`, `emit_msg`, `comb_arb` init, `wb_link_inv_ok`/`wb_vc_inv_ok`, `dir_ctrl` `b_lru_evict` false loop, `core_evict_valid==0`) are fixed with **zero functional degradation**.
- `prove_l1_hs` (2×2 & 1×1) **PASSED** `depth 16` BMC, **unbounded k-induction**, and 4/4 covers (`yowasp-yosys 0.72` `read_slang` + `cvc5 1.0.3`). All 5 formal harnesses elaborate cleanly (`0 errors, 0 warnings, 0 logic loops`).
- Full functional regression re-run post-edit: `sv_audit`, `lint`, 5/5 formal `-Wall` lints, `noc2x2.test.ts` (`14/14`), `tb/independent` (`7/7` unit + `MODE=239`/`255` + `10/10` seeds), and `4/4` system SV TBs **ALL PASS**.
- Vivado `v.2024.2` routed closure (`all_reports_40b48dfb.txt`): **`44,368 / 53,200` Slice LUTs (`83.40%`)**, `22,067` FFs (`20.74%`), `122/140` BRAM, **`WNS = +0.809 ns`**, **`WHS = +0.012 ns`**, `0.581 W` (`0` fails, `0` DRC errors).

## In flight

- None in-container; ready for desktop `sby` deep runs and physical ZedBoard JTAG LED smoke test.

## Next action

Run `vsim -c -do scripts/questa_cov_run.do` locally in QuestaSim `2024.1` for merged+waived code and `covergroup` functional coverage reports (`docs/COVERAGE_BASE_REPORT.md`), run `sby -f formal/mesh_2x2.sby` (`prove_router`, `bmc_2x2`, `cover_2x2`) and `sby -f single_tile/formal/single_tile.sby` (`bmc_1x1`, `cover_1x1`) locally, and flash ZedBoard (`xc7z020clg484-1`).

## Open items

- **OI-002 (Owned by `06_VERIFICATION_PLAN.md`):** Execute deep desktop `sby` tasks (`prove_router`, `bmc_2x2`, `cover_2x2`, `bmc_1x1`, `cover_1x1`); `prove_l1_hs` (2×2 & 1×1) and `reset_sync` are already proved in-container.
- **OI-003 (Owned by `06_VERIFICATION_PLAN.md`):** Confirm `led[3:0]` on physical `xc7z020clg484-1` ZedBoard silicon.
- **OI-004 (Owned by `06_VERIFICATION_PLAN.md`):** Execute `vsim -c -do scripts/questa_cov_run.do` on Windows QuestaSim `2024.1` to confirm final merged + waived 100% coverage (`covhtml_final/index.html`).

## Recent findings

- **Formal frontend & solver behavior (`docs/FORMAL_FIX_REPORT.md`):** `z3 4.8.12` hung on `QF_AUFBV` `define-fun` expansion in `formal_l1_hs_top`, whereas `cvc5 1.0.3` proved **unbounded k-induction in 0 s** and `depth 16` BMC in `29–31 s`.
- **Vivado `2024.2` measured validation (`07_PHYSICAL_DESIGN.md §4–§5`):** `CORE_EN=0` cut idle `u_l1` to `20–22` LUTs / `32` FFs each; `fpga_mem` dropped `-2,048` LUTs exact (`2,320 -> 272`); total LUTs dropped `-16,727` (`61,095 -> 44,368`, `-3,502` below V4).
- **Verilator `-Wall` formal lint separation:** `formal_router_top.sv` binds `` `ifdef FORMAL_ROUTER `` whitebox ports alone (without `cpu_tile.sv`), whereas `formal_l1_hs_top` and `formal_mesh_2x2_top` compile with `-DFORMAL` only (`0` warnings across all 5 harnesses).
