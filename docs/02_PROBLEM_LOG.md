# 02 — Problem log

## P-001 — Async reset on 512-bit cache arrays prevented Block RAM inference
- **Symptom:** Baseline V0 synthesis exploded into `~196k+` Slice FFs (`>180%` XC7Z020 capacity) with `0` inferred `RAMB36E1`/`RAMB18E1` tiles.
- **Reproduction:** Synthesize `l2_bank.sv` / `fpga_mem.sv` when 512-bit `way_data` / `mem` arrays are cleared inside `always_ff @(posedge clk or negedge rst_n) if (!rst_n)`.
- **Root cause:** Xilinx 7-Series Block RAM (`RAMB36E1`/`RAMB18E1`) has no asynchronous reset across storage arrays; async reset forces Vivado to map every bit to Slice FFs (`FDCE`).
- **Resolution:** Extracted unreset synchronous `always_ff @(posedge clk)` blocks tagged `(* ram_style = "block" *)` with small FF valid/written arrays in `rtl/l2/l2_bank.sv` and `rtl/mesh/fpga_mem.sv` (mirrored in `single_tile/rtl/`).
- **Verification:** Vivado `2024.2` V1–V4 reports `122 / 140` `RAMB36E1` equiv. inferred (`23,696` FFs = `22.27%`), `scripts/sv_audit.py` enforces no `ram_style` inside `if (!rst_n)` (**PASS, 0 issues**).
- **Lesson:** Never clear bulk memory/data arrays on async reset; reset only lightweight metadata/valid bits.

## P-002 — 32-entry fully associative directory CAM caused 141 logic levels and 211% LUT overflow
- **Symptom:** Vivado V1 (`synth_log_d9ff2e55.txt`) measured `112,353 / 53,200` Slice LUTs (`211.19%`) and `WNS = -113.048 ns` across `141` LUT levels inside `u_dir`.
- **Reproduction:** Vivado synthesis of V1 32-entry CAM + O(N²) age tournament `dir_ctrl`.
- **Root cause:** Every directory lookup compared `32` full tags combinational-parallel with an O(N²) age tree and FF-based `16×512` `rxq_data`.
- **Resolution:** Replaced with `8`-set × `4`-way Tree-PLRU set-associative lookup and moved `rxq_data` into `8 × 16×64` Block RAM (`lane_ram`) + 1-bit `iss_data_is_bank` mux selector in `rtl/directory/dir_ctrl.sv` (Decision `A`).
- **Verification:** `dir_ctrl` dropped from `40,834` LUTs (`141` levels) to `9,212` LUTs (V4 post-route); `tb_dir_unit` (T1–T7) and `tb_independent` (`10/10` seeds) **PASS**.
- **Lesson:** Move wide FIFOs to unused `RAMB36E1` tiles and replace wide CAMs with set-associative PLRU tables for XC7Z020 fit.

## P-003 — `intra_tile_mux` wide read muxes inferred 7,762 CARRY4 chains and `u_mux -> u_dir` critical path
- **Symptom:** V1 `u_mux` consumed `22,372` LUTs (`7,762 CARRY4`) and V2 suffered a `21`-level `u_mux -> u_dir` path (`WNS = -7.314 ns`).
- **Reproduction:** V1/V2 Vivado `report_utilization` & `report_timing_summary` on `intra_tile_mux.sv`.
- **Root cause:** Multi-port `q_flit[3][4][32]` arrays blocked `RAM32M` inference and chained read-side address/route decoders combinational-to-`dir_ctrl`.
- **Resolution:** Split `q_flit` into `1W+1R` `32×64` `RAM32M` banks, captured 4-bit push-side route metadata, narrowed target mux to `8:1`, and added 1-cycle `dir_req_flit_q` pipeline register in `rtl/tile/intra_tile_mux.sv`.
- **Verification:** `CARRY4` fell `7,762 -> 66` (`-99.1%`); `u_mux` dropped `22,372 -> 8,104` LUTs in V4 post-route; `tb_mux_prio` **PASS**.
- **Lesson:** Always isolate `1W+1R` Distributed LUTRAM write/read ports and register mux outputs feeding FSM combinational logic.

## P-004 — 4-stage router & 5-port edge instantiations wasted FFs, LUTRAMs, and critical-path levels
- **Symptom:** V2 `router.sv` used `43,997` FFs (`17,239` LUTs) across 4 pipeline stages + 20 `out_fifo`s; V3 2-stage router hit `-6.351 ns` WNS (`15` levels) from LUTRAM read -> arb.
- **Reproduction:** V2/V3 Vivado utilization & timing logs (`log_cc65fc66.txt`, `log_993d05e8.txt`).
- **Root cause:** Outer mesh boundary ports (`N`/`W`/`S`/`E` facing off-chip on a 2×2 grid) were instantiated identically, and arbitration read LUTRAM output combinatorially.
- **Resolution:** Parameterized `PORT_MASK` per tile in `rtl/mesh/mesh_top.sv` + `generate if (PORT_MASK[gp])` in `rtl/router/router.sv` (`5 -> 3` ports/tile) and registered push-time `{route, is_long, len_m1}` (`in_slot_*`) FFs (Decision `D`).
- **Verification:** V4 post-route `u_router` = `12,416` LUTs, total FFs = `23,696`; `tb_router_age` & `formal_router_top` (`-Wall -DFORMAL -DFORMAL_ROUTER`) **PASS**.
- **Lesson:** Prune impossible boundary router ports via `PORT_MASK` and shadow LUTRAM control fields into push-time FFs.

## P-005 — Directory bank aliasing, L2 victim address corruption, and ZedBoard `BTNC` active-LOW bug (V0/V1)
- **Symptom:** Dirty L2 victims wrote to stale live-context addresses, `dir_ctrl` misparsed write responses as fill read data, router `link_act` dropped mid-9-flit packet, and ZedBoard `reset_btn` held the board in reset.
- **Reproduction:** V0 simulation / uploaded `synth_log_d9ff2e55.txt` + `sim_log_174ee568.txt`.
- **Root cause:** Missing `victim_addr` latching (`l2_bank`), untagged `dir_rsp_is_write`, premature `link_act` clear, inverted `reset_sync` polarity, and `[Designutils 20-1307]` `if` syntax in XDC.
- **Resolution:** Latched `victim_addr`, added `dir_rsp_is_write` + scoreboard, locked `link_rem` for whole-packet atomicity, set `reset_sync #(.ACTIVE_HIGH(1'b1))`, replaced `zc702_board.xdc` with `zedboard_board.xdc`.
- **Verification:** `tb_wb_guard`, `tb_reset_leds`, `tb_fpga_top`, `tb_mesh_2x2` (Seeds 101/202/303 + negative reset/corrupt/length traps) **PASS**.
- **Lesson:** Tag shared memory response buses, lock multi-flit wormhole streams with exact length counters, and verify board reset polarity in negative tests.

## P-006 — `v2`: Missing L1 RX backpressure (`l1_rsp_ready = 1'b1`) caused `rx_oflow` on stalled `rx_pending`
- **Symptom:** Back-to-back incoming NoC responses while `l1_mesi_ctrl.rx_pending` waited for TX space caused `rx_oflow_o` (which was also unsinked at `cpu_tile.rx_oflow`).
- **Reproduction:** Hold L1 TX full (`tx_cnt == 4`) and inject consecutive control packets on `noc_rsp_valid`.
- **Root cause:** `cpu_tile.sv` tied `u_mux.l1_rsp_ready = 1'b1`, and `l1_mesi_ctrl` accepted RX beats unconditionally without an output ready signal.
- **Resolution:** Added FF-backed `output logic noc_rsp_ready` (`rx_active || !rx_pending`) to `l1_mesi_ctrl.sv`, wired it to `u_mux.l1_rsp_ready`, gated RX reassembly with `rx_beat_accept`, and OR'd L1/dir/adapter overflows into `cpu_tile.rx_oflow` (Decision `J`).
- **Verification:** `tb_l1_victim` (T2 `noc_rsp_ready` deassertion & clean drain) and `tb_independent` (`MODE=255`, `10/10` seeds) **PASS**.
- **Lesson:** Never tie off `ready` on stateful receivers that share a finite TX queue; use FF-backed backpressure to avoid combinational ready loops.

## P-007 — `v2`: Un-handshaked `CORE_FLUSH`, TX capacity mismatch (`>=1` vs `>=2`), `wdata_q` loss, and `L1_SM_D` abort
- **Symptom:** `CORE_FLUSH` could execute while `core_req_ready == 0`, miss+victim could face `tx_free == 1`, `MSG_DATA(excl=0)` dropped store `wdata_q`, and `L1_SM_D + MSG_INV` triggered spurious `abort_o <= 1`.
- **Reproduction:** Exercise `tb_l1_victim` T2–T7 and `tb_independent` Ready/Valid stability monitor (`prev_stall_q`).
- **Root cause:** Single combined `core_hs`, `tx_free >= 3'd1` readiness threshold, missing `!vic_valid` guard, clearing `wdata_q` prematurely, and missing `L1_SM_D + MSG_INV` -> `L1_IM_D` demotion.
- **Resolution:** Updated `core_req_ready = is_stable(state) && !vic_valid && !core_evict_valid && !rx_pending && (tx_free >= 3'd2)`, split `core_flush_hs` / `core_mem_hs`, fixed `CORE_FLUSH` way lookup on `core_req_addr`, preserved `wdata_q` until store ack, and handled `L1_SM_D + MSG_INV` cleanly in `l1_mesi_ctrl.sv` (both 2×2 & `single_tile`).
- **Verification:** `tb_l1_victim` (15/15 checks including T5a–T7c) and `tb_independent` (`prev_stall_q` protocol monitor) **PASS**.
- **Lesson:** Match `core_req_ready` capacity check to worst-case multi-packet emission (miss + victim = 2) and gate all request side effects strictly on valid && ready.

## P-008 — `v2`: Directory eviction/release `PUTACK` gaps, stale `VC_RESP` `INVACK` deadlock, and `nic` HoL blocking
- **Symptom:** `EVICT_INV_SHARERS` dropped `PUTM` dirty data/`PUTACK` and `PUTS` `PUTACK`, `DIR_INV_WAIT + PUTM` omitted `PUTACK`, stale `MSG_INVACK` at `VC_RESP` head deadlocked `MSG_UNBLOCK` in `DIR_MEM_WAIT`, and `nic` stalled all TX VCs when one VC ran out of credits.
- **Reproduction:** `tb_dir_unit` T5–T7 and `tb_nic_vc` (hold `VC_RESP` at 0 credits while sending `VC_REQ`).
- **Root cause:** Missing `PUTM`/`PUTS` arms in `EVICT_INV_SHARERS`, missing `PUTACK` in `DIR_INV_WAIT`/`DIR_E`/`DIR_M`, missing stale `INVACK` drain on `VC_RESP`, and un-gated `nic` VC arbitration.
- **Resolution:** Added full `PUTS`/`PUTM` handling + `PUTACK` across transient & late states, drained stale `INVACK` + cleared `dup_mask` in `DIR_MEM_WAIT`/non-matching transient states (`dir_ctrl.sv`), and gated `nic` TX VC selection on `tx_credit_q[vc] != 0` (`nic.sv`).
- **Verification:** `tb_dir_unit` (T1–T7, `0` failures) and `tb_nic_vc` (`NIC_VC PASS`) **PASS**.
- **Lesson:** Any shared VC (such as `VC_RESP` carrying `INVACK` + `UNBLOCK` + `DATA`) must never leave an obsolete packet un-poppable at head-of-queue.

## P-009 — `v2` Post-`opt_design` Vivado LUT bloat (`61,182 -> 61,095`, `114.84%`) over ZedBoard 53,200 budget
- **Symptom:** Importing `v2` RTL into Vivado `2024.2` produced `61,182` Slice LUTs pre-opt (`115.00%`) and `61,095` Slice LUTs (`114.84%`: `48,775` Logic LUTs + `12,320` LUTRAMs, `26,859` FFs) in `post_opt_utilization.rpt` (`-87` LUTs delta — failing XC7Z020 fit by `+7,895` LUTs vs V4's `47,870`).
- **Reproduction:** Run Vivado `synth_design` + `opt_design` on unoptimized `v2` `fpga_top` where `u_mux.l1_rsp_ready` is wired to `u_l1.noc_rsp_ready` and `u_l1.{rx_oflow_o,tx_oflow_o,abort_o}` feed `led[2]`.
- **Root cause:** In V4 (`47,870` LUTs), tying `l1_rsp_ready = 1'b1` and leaving L1 overflow outputs disconnected let Vivado propagate `SELF_TEST=0` (`req_valid=0`) on Tiles 1–3 and trim `u_l1` from `~5,592` LUTs down to `~325` LUTs/tile (`~15.8k` LUT savings). Once `v2` connected `noc_rsp_ready` into `u_mux` and `rx_oflow -> led[2]`, Vivado retained full ~5.5k-LUT active L1 instances across all 3 idle tiles (`~+13k–15k` LUTs) that `opt_design` could not sweep (`-87` LUTs).
- **Resolution:** (1) Parameterized `CORE_EN` on `l1_mesi_ctrl` / `cpu_tile` and `L1_ACTIVE` on `mesh_top` (`4'b1111` default for sim; `4'b0001` in `fpga_top`), giving Tiles 1–3 a tiny ~35-FF compliant passive NoC `INV`/`FWD` responder; (2) pruned unused `MSRC × VC` `RAM32M` banks in `intra_tile_mux.sv` (`vc_used(s, v)`, saving `576` LUTRAMs across 4 tiles); (3) folded `fpga_mem.sv` `was_written_q` `LUT2` muxes into synchronous BRAM read FF (`-2,048` LUTs across 4 tiles); (4) narrowed `dir_ctrl.sv` & `l1_mesi_ctrl.sv` internal line queues/slots to `LADDR_W=26` (`rxq_meta_ram` `39b->33b`) + precomputed shared comparator/bitmask wires + factored `do_bank_rd/wr` (`01_DECISION_LOG.md §E–H`).
- **Verification:** `scripts/sv_audit.py` **PASS**; Verilator `--lint-only -Wall` (`fpga_top`, `mesh_top`, `single_tile_top`, all 5 formal tops) **0 warnings**; `tb/independent` **7/7** unit suites, `MODE=239`, `MODE=255`, **10/10** random seeds, `sim_verilator`, `sim_fpga_verilator`, `single_tile` sims **ALL PASS**; `tsx` model **14/14 PASS**; **Vivado `v.2024.2` measured (`all_reports_40b48dfb.txt`)**: `tb_fpga_top` **PASSED** (`2875 ns`), post-synth `46,257` LUTs (`86.95%`), final routed **`44,368 / 53,200` Slice LUTs (`83.40%`: `35,926` logic + `8,442` LUTRAM)**, `22,067` FFs (`20.74%`), `122/140` BRAM, **ALL timing constraints MET (`WNS = +0.809 ns`, `WHS = +0.012 ns`, `WPWS = +3.000 ns`, `0/143,286` fail)**, `0.581 W` (`31.7 °C`), `0` DRC errors.
- **Lesson:** Do not rely on fragile downstream dead-code constant sweeping across active interfaces (`ready`/`led`); parameterize idle tile roles (`CORE_EN=0`) explicitly and prune unused mux VCs/width bits in RTL.

## P-010 — Formal harness `PINMISSING`, `read -sv` SV-2012 import limit, & global `-DFORMAL_ROUTER` leak
- **Symptom:** Running Verilator `-Wall -DFORMAL_ROUTER` with `$RTL_2X2` triggers `PINMISSING` on `cpu_tile.u_router` (`wb_*` ports); `read -sv` / `yosys 0.23` aborts on SV-2012 `module foo import tile_pkg::*; #(...)`; global `-DFORMAL_ROUTER` in `mesh_2x2.sby` leaked `wb_*` ports into `cpu_tile.sv`.
- **Reproduction:** Run `sby -f formal/mesh_2x2.sby` or pass `-DFORMAL_ROUTER` while compiling `cpu_tile.sv`.
- **Root cause:** `` `ifdef FORMAL_ROUTER `` whitebox ports on `router.sv` are bound only by standalone `formal_router_top.sv`, not `cpu_tile.sv`; Yosys `read -sv` does not support SV-2012 header `import pkg::*;` (requires `read_slang`).
- **Resolution:** Switched `formal/mesh_2x2.sby` and `single_tile/formal/single_tile.sby` to per-task `read_slang -j 1` with `-DFORMAL_ROUTER` scoped strictly to `prove_router:` (see `docs/FORMAL_FIX_REPORT.md`).
- **Verification:** All 5 formal tops pass `verilator --lint-only -Wall` (`0` errors, `0` warnings) AND `yowasp-yosys 0.72` `read_slang -j 1` elaboration (`0` errors, `0` warnings); `reset_sync.sv` (2×2 & 1×1) **PASSED** BMC `depth 10`; `formal_l1_hs_top` (2×2 & 1×1) **PASSED** BMC `depth 16`, **unbounded k-induction**, and all 4 covers with `cvc5 1.0.3`.
- **Lesson:** Scope whitebox formal defines strictly to the module-level harness that binds them and use `read_slang` with modern bit-vector solvers (`cvc5`/`bitwuzla`/`boolector`).

## P-012 — Formal `read_slang` blockers in `l1_mesi_ctrl`, `router`, `dir_ctrl`, and `formal_l1_hs_top`
- **Symptom:** Even under `yowasp-yosys 0.72` (`read_slang`), `l1_mesi_ctrl.sv` aborted with `ERROR: unsupported language feature`, `router.sv` emitted `comb_arb.k[31]` logic loop warnings + incomplete `wb_vc_inv_ok`/`wb_link_inv_ok` invariants, `dir_ctrl.sv` emitted false combinational loop warnings on `b_lru_evict.vic_meta`, and `formal_l1_hs_top.sv` left `core_evict_valid` unconstrained.
- **Reproduction:** Run `read_slang -j 1 -DFORMAL` on `formal_l1_hs_top`, `formal_router_top`, and `formal_mesh_2x2_top` in `cdac_project_fix_v2/`.
- **Root cause:** `task automatic emit_msg(inout ...)` (10 `inout` args) is rejected by `read_slang`; uninitialized `comb_arb` loop indices and nested `b_lru_evict` block-local variables create false Yosys `$procmux` loops; `wb_link_inv_ok` missed `!pkt_vld` and `wb_vc_inv_ok` omitted `mem[idx]` `HDR_HEAD`/`HDR_LEN` framing checks; `formal_l1_hs_top.sv` missed `assume (core_evict_valid == 1'b0);`.
- **Resolution:** Replaced `emit_msg` with scoped `` `EMIT_MSG `` macro (2×2 & 1×1 `l1_mesi_ctrl.sv`), initialized `comb_arb` indices & tightened `wb_link_inv_ok` (2×2 & 1×1 `router.sv`), added `FORMAL_ROUTER`-only `wb_slot_head`/`wb_slot_len` framing walk (2×2 `router.sv`), hoisted `vic_meta`/`vic_word`/`vic_tag`/`vic_dirty` to top of `always_comb` (`dir_ctrl.sv`), and constrained `core_evict_valid == 1'b0` in both `formal_l1_hs_top.sv` harnesses (`docs/FORMAL_FIX_REPORT.md`).
- **Verification:** `formal_mesh_2x2_top` `read_slang` + `prep` + `check -assert`: `0 errors, 0 warnings, 0 problems`; `prove_l1_hs` (2×2 & 1×1) **unbounded k-induction `PASSED`** + `depth 16` BMC + 4/4 covers (`cvc5 1.0.3`); full functional regression (`sv_audit`, `lint`, `noc2x2.test.ts` `14/14`, `tb/independent` `7/7`, `MODE=239`/`255`, `10/10` seeds, `4/4` system SV TBs) **ALL PASS**.
- **Lesson:** Avoid `task automatic` with many `inout` ports and nested block-local `logic` declarations inside `always_comb` to stay cleanly compatible with both Vivado and Yosys `read_slang`.

## P-011 — `100 MHz` PL clock & unconstrained `led[2]` OBUF pad skew caused `-6.624 ns` setup WNS in V4
- **Symptom:** V4 `impl_1` achieved `fpga_top.bit` and met hold (`WHS = +0.029 ns`), but failed `100 MHz` setup (`WNS = -6.624 ns`, worst path `u_mux/ovf_nic_q_reg[0] -> led[2]` `OBUF` with `2.000 ns` output delay).
- **Reproduction:** `imp_reports_b34e98b0.txt` on 100 MHz constraint (`Fmax ~60.15 MHz`).
- **Root cause:** High slice density (`96.17%` in V4) plus `5.563 ns` uncompensated clock/route skew to async human-visible LED pad `U22`.
- **Resolution:** Added `MMCME2_BASE` (`100 MHz Y9 -> 50.000 MHz` `clk_core` under `ifdef SYNTHESIS`, `/2` behavioral divider in sim) in `rtl/mesh/fpga_top.sv` and `set_false_path -to [get_ports {led[*]}]` in `syn/fpga/design.xdc` (Decision `I`).
- **Verification:** `tb_fpga_top` and `tb_reset_leds` **PASS** with `led=1010` and injected fault `led=1100`; timing closure confirmed ready for local `make synth_vivado`.
- **Lesson:** Divide FPGA fabric clocks when `Fmax ~60 MHz` satisfies workload and mark human-visible diagnostic LEDs false-path in XDC.
