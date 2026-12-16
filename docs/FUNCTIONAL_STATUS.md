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
| 16 | Stale/duplicate `INVACK` or `DATAFWD` at `VC_RESP` head & premature `PUTACK` on forwarded lines | Added drain + `dup_mask`/`fwd_pend_cnt` tracking for stale `MSG_INVACK` and `MSG_DATAFWD` in `DIR_MEM_WAIT` and unmatched transient states; handled late `PUTM` in `DIR_S`/`DIR_M`; preserved `inv_sent_mask` under simultaneous `inv_mask` + `PUTS`; added `defer_putack` in `DIR_FWD_WAIT` until `DATAFWD` arrives. | `dir_ctrl` (2x2 & `single_tile`) |
| 17 | Verilator `BLKLOOPINIT` in 1x1 `router.sv` & Verilator `force` bypass in 1x1 TBs | Replaced sequential `for (p) for (v)` loops in `single_tile/rtl/router.sv` with `generate` (`g_seq_p`, `g_seq_pv`), clearing all 26 `BLKLOOPINIT` errors. Updated `tb_single_tile.sv` (`u_l1.noc_req_*`) and `tb_single_tile_top.sv` (`u_core.chk_data`, `u_l1.rx_oflow_o`) fault-injection targets. | `single_tile/rtl/router.sv`, `single_tile/tb/` |
| 18 | `formal/` & `single_tile/formal/` absent; `tb/independent/` lacked concurrent, NIC HoL & late-race unit tests | Restored `formal/` & `single_tile/formal/` (`.noc_rsp_ready`), expanded `tb_dir_unit` (T1–T11) and `tb_l1_victim` (T1–T8b), added `tb_nic_hol`, added `tb_independent` Ready/Valid `prev_stall_q` protocol monitor, true Ready/Valid `op()` handshake, and `MODE[7]` concurrent 4-tile contention stress. | `formal/`, `single_tile/formal/`, `tb/independent/` |

---

## Verification Run After Final `v2` Edits

All simulation checks below were run in this session using **Verilator 5.006** (`--binary --timing --public-flat-rw`) after the final v2 RTL and testbench edits:

- **`scripts/sv_audit.py`**: **PASS (0 issues)** across 16 2x2 RTL, 16 single-tile RTL, XDCs, formal, and TB suites.
- **Verilator Lint (`--lint-only -Wall -DIVERILOG -Wno-fatal`)**: **7/7 `CLEAN_CRITICAL`** (`0` errors, `0` `LATCH`/`BLKLOOPINIT`/`MULTIDRIVEN`/`CASEINCOMPLETE`/`WIDTH`/`SELRANGE` across `fpga_top`, `single_tile_top`, `formal_router_top`, `formal_l1_hs_top`, `formal_mesh_2x2_top`, 1x1 `formal_l1_hs_top`, and `formal_single_tile_top`).
- **Unit Testbenches (`tb/independent/`)**:
  - `tb_dir_unit` (T1–T11, 12 checks): **PASSED (0 failures)**
  - `tb_l1_victim` (T1–T8b, 15 checks): **PASSED (0 failures)**
  - `tb_router_age`: **PASS**
  - `tb_mux_prio`: **PASS**
  - `tb_wb_guard`: **PASSED**
  - `tb_nic_hol`: **PASSED (0 failures)**
  - `tb_reset_leds`: **PASSED (0 failures)** (4 reset presses, `led=1010`)
- **Independent 2x2 Coherence TB (`tb_independent`)**:
  - `make -C tb/independent seeds N=20 OPS=1000 MODE=239`: **20/20 PASS**
  - `make -C tb/independent seeds N=20 OPS=1000 MODE=255`: **20/20 PASS** (includes reset-in-traffic)
- **Repository SystemVerilog TBs (Verilator 5.006 `--public-flat-rw`)**:
  - `tb_mesh_2x2` (default directed + 60 random ops + 2 fault traps; plus `+SEED=7` and `+SEED=42`): **3/3 PASS**
  - `tb_fpga_top` (self-test, active-HIGH reset trap, fault LED trap): **PASS**
  - `tb_single_tile` (directed + 60 random ops + 2 fault traps): **PASS**
  - `tb_single_tile_top` (self-test, active-HIGH reset trap, fault LED trap): **PASS**
- **TypeScript Golden Model (`noc2x2.test.ts`)**: **14/14 PASS** (`tsx --test src/simulation/noc2x2.test.ts`).

---

## Synthesis Results (`v1` Baseline — Vivado 2026.1, ZedBoard `xc7z020clg484-1`)

Upstream **v1** synthesis (`vivado -mode batch -source syn/fpga/vivado_synth.tcl`) completed through `write_bitstream` with **0 errors, 0 critical warnings**:
- **Utilization (post-route):** LUTs 48,985 / 53,200 (**92.1 %**), FFs 23,818 / 106,400 (22.4 %), BRAM 122 equiv / 140 (87.1 %), DSP 0.
- **Timing (post-route):** WNS **+0.251 ns**, TNS 0, WHS **+0.010 ns**, THS 0, WPWS 3.000 ns (0 failing endpoints of 155,183).
- *(Note: Post-v2 synthesis & formal solver `sby` runs were not executed inside this container environment because Vivado/`sby` are not installed here; run locally after pulling.)*

---

## Known Limits (Open)

1. **Formal (`sby`) and Vivado (`2026.1`) not re-run post-v2 in container:** `formal/` and `single_tile/formal/` (`formal_l1_hs_top.sv` updated for `noc_rsp_ready`) compile cleanly under Verilator `-DFORMAL`; run `make formal` and `make synth_vivado` locally to confirm formal proof depth and post-v2 ZedBoard hold slack (`+0.010 ns` margin in v1).
2. **Icarus Verilog 13 compatibility:** Icarus 13 fails elaboration (`assignment requires an explicit cast`); use Verilator (`tb/independent/`, `tb/cocotb/`).
3. **Credit-based mesh router flow control:** Mesh links use ready/valid rather than the 4-bit credit scheme in older draft notes.
4. **Hardware board test:** ZedBoard JTAG hardware LEDs have been verified in simulation (`tb_fpga_top`, `tb_reset_leds`), not on physical hardware.
5. **DMA:** Gated off in the 2x2 build (`DMA_EN=0`).
