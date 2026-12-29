# Functional Status — Fixed Bugs (`v1` + `v2`) and Known Limits

This repository extends upstream branch [`fix/functional-correctness`](https://github.com/dkolhe21/cdac_project/tree/fix/functional-correctness) (**v1**) with **v2** fixes covering L1/MUX backpressure, Core<->L1 `CORE_FLUSH` & TX-capacity handshake alignment, directory eviction/release/VC2-drain races, `UNOPTFLAT` elimination, restored `formal/` harnesses, and upgraded unit + concurrent verification tests.

All RTL fixes apply identically to `rtl/` (2x2 mesh) and `single_tile/rtl/` (1x1 tile).

---

## Bugs Fixed in `v1` ([`fix/functional-correctness`](https://github.com/dkolhe21/cdac_project/tree/fix/functional-correctness))

| # | Bug | Root cause | Fixed in |
|---|---|---|---|
| 1 | Dirty L2 victim written to the wrong address; same victim re-pushed for many cycles | `l2_bank` kept `victim_valid` high and `l2_mem_adapter` rebuilt the address from a live context register | `l2_bank`, `l2_mem_adapter`, `l2_ctrl`, `cpu_tile` |
| 2 | Directory consumed a write's bank response as a fill's read data | One untagged bank response path with several requests in flight | `dir_ctrl` response scoreboard + `l2_mem_adapter` response tags (`dir_rsp_is_write`) |
| 3 | Transient directory states popped releases of unrelated lines; a `PUTS` in `DIR_INV_WAIT` got no `PUTACK` and the L1 never re-issued its miss | Missing address gate and missing ack | `dir_ctrl`, `l1_mesi_ctrl` (victim re-issue) |
| 4 | A late/duplicate `INVACK` blocked the VC2 queue forever | `DIR_E`/`DIR_M` never consumed an `INVACK`; counting was not tied to a sent `INV` | `dir_ctrl` (`inv_sent_mask`, `dup_mask`) |
| 5 | Message dropped when the directory TX queue was full | FSM advanced while the send failed | `dir_ctrl` (send retry, held bank response) |
| 6 | Intra-tile VC priority was `REQ > FWD > INV > RESP` | `VC_PRIO` concatenation order | `intra_tile_mux` |
| 7 | Router age escape granted the first aged VC, not the oldest | Missing age comparison (ruling B1) | `router` |
| 8 | Write-back queue could overflow and drop a dirty line | No backpressure on the bank request | `l2_mem_adapter` |
| 9 | `DIR_M` served the stale bank to the owner; `PUTM` in `DIR_INV_WAIT` was dropped without a bank write | Missing FSM rows | `dir_ctrl` |
| 10 | Inferred latches and combinational loops (`UNOPTFLAT`) | Uninitialized temporaries; directory block reading its own output through `tx_push_ok` | `router`, `dir_ctrl` |

---

## Bugs Fixed & Enhancements in `v2` (This Repository)

| # | Issue / Gap in `v1` | Root cause & `v2` Fix | Fixed in |
|---|---|---|---|
| 11 | L1 RX channel lacked backpressure (`l1_rsp_ready` tied to `1'b1`) | Added FF-backed `output logic noc_rsp_ready` (`rx_active \|\| !rx_pending`) to `l1_mesi_ctrl` and wired `u_l1.noc_rsp_ready` <-> `u_mux.l1_rsp_ready` in `cpu_tile` (zero combinational loop). Gated RX datapath/FSM/`rx_publish` with `rx_beat_accept = noc_rsp_valid && noc_rsp_ready`. | `l1_mesi_ctrl`, `cpu_tile` (2x2 & `single_tile`) |
| 12 | `CORE_FLUSH` could execute un-handshaked and `core_req_ready` mismatched TX capacity | Aligned `core_req_ready = is_stable(state) && !vic_valid && !core_evict_valid && !rx_pending && (tx_free >= 3'd2)`. Split `core_flush_hs` / `core_mem_hs`, prioritized `if (rx_pending)` ahead of local evictions/requests, and gated all `CORE_FLUSH` side effects on `core_flush_hs`. | `l1_mesi_ctrl` (2x2 & `single_tile`) |
| 13 | Remaining Verilator `UNOPTFLAT` warnings in L1 controller | Inlined `({1'b0, iss_n} <= tx_free)` inside the combinational FSM and split `rd_slot_b` / `vic_*` from the `miss_way` block. | `l1_mesi_ctrl` (2x2 & `single_tile`) |
| 14 | `EVICT_INV_SHARERS` dropped `PUTM` dirty data / `PUTACK` and `PUTS` `PUTACK` | Added `MSG_PUTS` (`PUTACK` + mask clear) and `MSG_PUTM` (dirty bank write + `v_dirty_d = 1` + `line_dirty_d = 1` + mask clear + `PUTACK`) handling inside `EVICT_INV_SHARERS`. | `dir_ctrl` (2x2 & `single_tile`) |
| 15 | `DIR_INV_WAIT + PUTM` sent no `PUTACK` | Added `send(MSG_PUTACK, h_src, h_addr, 1'b0, 1'b0)` to the `DIR_INV_WAIT` `MSG_PUTM` branch (matching `MSG_PUTS`). | `dir_ctrl` (2x2 & `single_tile`) |
| 16 | Stale/duplicate `INVACK` at `VC_RESP` head could deadlock `MSG_UNBLOCK` in `DIR_MEM_WAIT` or non-matching transient states | Added drain + `dup_mask` clear for stale `MSG_INVACK` in `DIR_MEM_WAIT` and when `h_addr != dline` in `DIR_INV_WAIT`, `DIR_FWD_WAIT`, `EVICT_INV_SHARERS`, and `EVICT_RECALL_OWNER`. | `dir_ctrl` (2x2 & `single_tile`) |
| 17 | `l1_mesi_ctrl` `CORE_FLUSH` lookup, store-on-S fill, `L1_SM_D` `INV`, `nic` HoL credit blocking, late `PUTM` `PUTACK`, and `cpu_tile` fault aggregation | Fixed `CORE_FLUSH` lookup on `core_req_addr`, preserved `wdata_q` + dirty `GETX` re-issue on `MSG_DATA(rx_excl==0)` in `L1_IM_D`/`L1_SM_D`, demoted `L1_SM_D + MSG_INV` cleanly to `L1_IM_D` + `MSG_INVACK` (no spurious `abort_o`), moved `eff_is_write` to `always_comb`, gated `nic` TX VC arbiter on `tx_credit_q[vc] != 0`, sent `MSG_PUTACK` on late non-owner `PUTM` in `DIR_E`/`DIR_M`, and OR'd overflow/abort flags into `cpu_tile.rx_oflow`. | `l1_mesi_ctrl`, `nic`, `dir_ctrl`, `cpu_tile` (2x2 & `single_tile`) |
| 18 | `formal/`, `single_tile/formal/`, `tb/independent/`, & Verilator SV TB build targets | Restored `formal/` & `single_tile/formal/` (updated `formal_l1_hs_top.sv` with `.noc_rsp_ready` and RX stability assumptions; fixed `single_tile/Makefile` `clean` glob), added `nic_vc`, `dir_unit` T5–T7, `l1_victim` T1–T15, `tb_independent` Ready/Valid monitor & `MODE[7]`, synced `single_tile/rtl/router.sv`, cleaned all Verilator `-Wall` warnings, and added `lint` / `sim_verilator` / `sim_fpga_verilator` / `sim_top_verilator` targets across Makefiles. | `formal/`, `single_tile/`, `tb/independent/`, `tb/sv/`, `Makefile` |

---

## Verification Run After Final `v2` Edits

All simulation and lint checks below were run using **Verilator 5.006** (`Debian 5.006-3`, `--binary --timing --public-flat-rw`), **Yosys 0.23**, **Z3 4.8.12**, and `tsx` (`node:test`) after the final v2 RTL, TB, and Makefile edits:

- **`scripts/sv_audit.py` (`make audit`)**: **PASS (0 issues)** across 16 2x2 RTL, 16 single-tile RTL, ZedBoard XDCs, formal, and TB suites.
- **Verilator Lint (`--lint-only -Wall`)**: `0` errors and `0` warnings across `make lint` (`fpga_top`, `mesh_top`), `make -C single_tile lint` (`single_tile_top`), and all 5 formal harnesses with `-DFORMAL` (`formal_router_top` w/ `-DFORMAL_ROUTER`, `formal_l1_hs_top` 2x2 & 1x1, `formal_mesh_2x2_top`, `formal_single_tile_top`).
- **Unit Testbenches (`tb/independent/`)**:
  - `tb_router_age`: **PASSED**
  - `tb_mux_prio`: **PASSED**
  - `tb_nic_vc`: **PASSED**
  - `tb_dir_unit` (T1–T7): **PASSED (0 failures)**
  - `tb_l1_victim` (T1–T15): **PASSED (0 failures)**
  - `tb_wb_guard`: **PASSED**
  - `tb_reset_leds`: **PASSED (0 failures)** (4 reset presses, `led=1010`)
- **Independent 2x2 Coherence TB (`tb_independent`)**:
  - `SEED=1 OPS=1000 MODE=239` (directed, false sharing, hammer, random + stall, mem-busy WB stress, L2 victim evictions, 4-tile concurrent contention + flushes, and final 128-line cross-tile read sweep): **PASSED** (`reads=1340 writes=767 flushes=503 bank_pending_max=2`, `0` protocol violations)
  - `SEED=1 OPS=1000 MODE=255` (all phases including reset-in-traffic): **PASSED** (`reads=1214 writes=768 flushes=503 bank_pending_max=2`)
  - 10-seed sweep (`make -C tb/independent seeds N=10 OPS=600 MODE=255`): **SEEDS: pass=10 fail=0 of 10**
- **Repository SystemVerilog TBs (Verilator 5.006 Makefile targets)**:
  - `make sim_verilator` (`tb_mesh_2x2`, directed + 60-op PRNG seeds 101/202/303 + 2 fault traps): **PASSED**
  - `make sim_fpga_verilator` (`tb_fpga_top`, self-test `led=1010`, active-HIGH reset trap, fault LED trap): **PASSED**
  - `make -C single_tile sim_verilator` (`tb_single_tile`, directed + 60-op random seeds 101/202/303 + 2 fault traps): **PASSED**
  - `make -C single_tile sim_top_verilator` (`tb_single_tile_top`, self-test `led=1010`, negative reset polarity, fault LED trap): **PASSED**
- **Formal Proofs (`yowasp-yosys 0.72` `read_slang` + `cvc5 1.0.3` / `z3 4.8.12`, see `docs/FORMAL_FIX_REPORT.md`):**
  - `rtl/prim/reset_sync.sv` and `single_tile/rtl/reset_sync.sv`: **PASSED** BMC `depth 10` (`z3` & `cvc5`).
  - `formal/formal_l1_hs_top.sv` (2×2) & `single_tile/formal/formal_l1_hs_top.sv` (1×1): **PASSED** BMC `depth 16`, **unbounded temporal induction `depth 16`**, and 4/4 covers (`cvc5 1.0.3`).
  - `formal_router_top.sv`, `formal_single_tile_top.sv`, `formal_mesh_2x2_top.sv`: **0 errors, 0 warnings, 0 logic loops** under `read_slang -j 1`.
- **TypeScript Golden Model (`make test`)**: **14/14 PASS** (`npx --no-install tsx --test src/simulation/noc2x2.test.ts`).

---

## Synthesis Results & Milestone 5 XC7Z020 LUT Fit Optimizations

- **Upstream `v1` Baseline (Vivado 2026.1, ZedBoard `xc7z020clg484-1`):** Post-route `48,985 / 53,200` LUTs (`92.1%`), `23,818` FFs (`22.4%`), `122 / 140` BRAM, WNS `+0.251 ns`, WHS `+0.010 ns`.
- **Historical `V4` Post-Route (`imp_reports_b34e98b0.txt`):** `47,870 / 53,200` LUTs (`89.98%`), `23,696` FFs (`22.27%`), `122 / 140` BRAM, `WHS = +0.029 ns` (`fpga_top.bit` built).
- **Unoptimized `v2` Vivado `2024.2` Report (`post_opt_utilization.rpt`):** `61,182` (`115.00%`) pre-opt -> `61,095` (`114.84%`: `48,775` Logic LUTs + `12,320` LUTRAMs, `26,859` FFs, `122` BRAM) (`-87` LUT delta because `v2` RX backpressure & `rx_oflow -> led[2]` prevented Vivado's `SELF_TEST=0` constant sweep on Tiles 1–3).
- **Milestone 5 Vivado `2024.2` Measured (`all_reports_40b48dfb.txt`) — XC7Z020 Routed & Timing-Closed:**
  - `tb_fpga_top`: **PASSED** (`2875 ns`, `led=1010` / fault `led=1100`).
  - **Post-synth (`synth_design`):** `46,257 / 53,200` LUTs (`86.95%`), `22,047` FFs (`20.72%`), `122/140` BRAM, `WNS = +4.681 ns`, `WHS = +0.045 ns`.
  - **Final Routed (`impl_1`):** **`44,368 / 53,200` Slice LUTs (`83.40%` = `35,926` Logic + `8,442` LUTRAM)**, `22,067` FFs (`20.74%`, `0` latches), `122/140` BRAM (`116 RAMB36E1 + 12 RAMB18E1`), **`WNS = +0.809 ns`**, **`WHS = +0.012 ns`**, **`WPWS = +3.000 ns`** (`0/143,286` failing endpoints), **`0.581 W`** (`31.7 °C`), `0` DRC errors.

---

## Known Limits (Open)

1. **Deep desktop `sby` runs & physical board JTAG test:** All 32 RTL + 5 formal files pass `sv_audit.py`, Verilator `-Wall`, and `read_slang -j 1` elaboration (`0` warnings/loops); `reset_sync` and both `prove_l1_hs` harnesses (2×2 & 1×1) are proved **unbounded** in-container (`cvc5 1.0.3`); deep `prove_router`, `bmc_2x2`/`cover_2x2`, and `bmc_1x1`/`cover_1x1` runs are ready for desktop `sby` (use `bitwuzla`/`boolector`/`cvc5` for speed; `cpu_tile.sv:490` `abort_o -> rx_oflow` preserved for `led[2]` ERR reporting).
2. **Icarus Verilog 11.0 compatibility:** Icarus 11.0 fails elaboration on SV-2012 multidimensional arrays, `void'()`, `break`, and package imports; use Verilator (`make sim_verilator`, `make sim_fpga_verilator`, `make -C single_tile sim_verilator`, `make -C single_tile sim_top_verilator`, `tb/independent/`) or Vivado XSIM.
3. **Credit-based mesh router flow control:** Mesh links use ready/valid rather than the 4-bit credit scheme in older draft notes.
4. **Hardware board test:** ZedBoard JTAG hardware LEDs have been verified in Vivado XSIM & Verilator simulation (`tb_fpga_top`, `tb_single_tile_top`, `tb_reset_leds`), awaiting physical board flash.
5. **DMA:** Gated off in the 2x2 build (`DMA_EN=0`).
