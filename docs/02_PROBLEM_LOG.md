# 02 — Problem Log

> **Document Purpose**: Systematic post-mortem ledger recording every hardware defect, reproduction method, root cause analysis, resolution patch, verification proof, and engineering lesson learned.
> **Writing Standard**: Formatted with explicit adherence to ~80% ASD-STE100 (Simplified Technical English) language standards — structured 6-field chain, direct causal analysis, and unambiguous technical vocabulary.
>
> **Lineage note (2026-12-31 sync):** two independent ledgers were kept in parallel and both are preserved here. **Part I** is the `cdac_project_fix_v2` ledger, IDs `F-001`–`F-012` (synthesis, fit, and formal-toolchain defects). **Part II** is the `docs/project-report-full` ledger, IDs `P-001`–`P-011` (protocol, specification, and bench defects). The IDs do not overlap; cross-references in `01_DECISION_LOG.md` and elsewhere follow this split.

Format: Symptom → Reproduction → Root cause → Resolution → Verification → Lesson

---

# Part I — `cdac_project_fix_v2` ledger (`F-`)

## F-001 — Async reset on 512-bit cache arrays prevented Block RAM inference
- **Symptom:** Baseline V0 synthesis exploded into `~196k+` Slice FFs (`>180%` XC7Z020 capacity) with `0` inferred `RAMB36E1`/`RAMB18E1` tiles.
- **Reproduction:** Synthesize `l2_bank.sv` / `fpga_mem.sv` when 512-bit `way_data` / `mem` arrays are cleared inside `always_ff @(posedge clk or negedge rst_n) if (!rst_n)`.
- **Root cause:** Xilinx 7-Series Block RAM (`RAMB36E1`/`RAMB18E1`) has no asynchronous reset across storage arrays; async reset forces Vivado to map every bit to Slice FFs (`FDCE`).
- **Resolution:** Extracted unreset synchronous `always_ff @(posedge clk)` blocks tagged `(* ram_style = "block" *)` with small FF valid/written arrays in `rtl/l2/l2_bank.sv` and `rtl/mesh/fpga_mem.sv` (mirrored in `single_tile/rtl/`).
- **Verification:** Vivado `2024.2` V1–V4 reports `122 / 140` `RAMB36E1` equiv. inferred (`23,696` FFs = `22.27%`), `scripts/sv_audit.py` enforces no `ram_style` inside `if (!rst_n)` (**PASS, 0 issues**).
- **Lesson:** Never clear bulk memory/data arrays on async reset; reset only lightweight metadata/valid bits.

## F-002 — 32-entry fully associative directory CAM caused 141 logic levels and 211% LUT overflow
- **Symptom:** Vivado V1 (`synth_log_d9ff2e55.txt`) measured `112,353 / 53,200` Slice LUTs (`211.19%`) and `WNS = -113.048 ns` across `141` LUT levels inside `u_dir`.
- **Reproduction:** Vivado synthesis of V1 32-entry CAM + O(N²) age tournament `dir_ctrl`.
- **Root cause:** Every directory lookup compared `32` full tags combinational-parallel with an O(N²) age tree and FF-based `16×512` `rxq_data`.
- **Resolution:** Replaced with `8`-set × `4`-way Tree-PLRU set-associative lookup and moved `rxq_data` into `8 × 16×64` Block RAM (`lane_ram`) + 1-bit `iss_data_is_bank` mux selector in `rtl/directory/dir_ctrl.sv` (Decision `A`).
- **Verification:** `dir_ctrl` dropped from `40,834` LUTs (`141` levels) to `9,212` LUTs (V4 post-route); `tb_dir_unit` (T1–T7) and `tb_independent` (`10/10` seeds) **PASS**.
- **Lesson:** Move wide FIFOs to unused `RAMB36E1` tiles and replace wide CAMs with set-associative PLRU tables for XC7Z020 fit.

## F-003 — `intra_tile_mux` wide read muxes inferred 7,762 CARRY4 chains and `u_mux -> u_dir` critical path
- **Symptom:** V1 `u_mux` consumed `22,372` LUTs (`7,762 CARRY4`) and V2 suffered a `21`-level `u_mux -> u_dir` path (`WNS = -7.314 ns`).
- **Reproduction:** V1/V2 Vivado `report_utilization` & `report_timing_summary` on `intra_tile_mux.sv`.
- **Root cause:** Multi-port `q_flit[3][4][32]` arrays blocked `RAM32M` inference and chained read-side address/route decoders combinationally to `dir_ctrl`.
- **Resolution:** Split `q_flit` into `1W+1R` `32×64` `RAM32M` banks, captured 4-bit push-side route metadata, narrowed target mux to `8:1`, and added 1-cycle `dir_req_flit_q` pipeline register in `rtl/tile/intra_tile_mux.sv`.
- **Verification:** `CARRY4` fell `7,762 -> 66` (`-99.1%`); `u_mux` dropped `22,372 -> 8,104` LUTs in V4 post-route; `tb_mux_prio` **PASS**.
- **Lesson:** Always isolate `1W+1R` Distributed LUTRAM write/read ports and register mux outputs feeding FSM combinational logic.

## F-004 — 4-stage router & 5-port edge instantiations wasted FFs, LUTRAMs, and critical-path levels
- **Symptom:** V2 `router.sv` used `43,997` FFs (`17,239` LUTs) across 4 pipeline stages + 20 `out_fifo`s; V3 2-stage router hit `-6.351 ns` WNS (`15` levels) from LUTRAM read -> arb.
- **Reproduction:** V2/V3 Vivado utilization & timing logs (`log_cc65fc66.txt`, `log_993d05e8.txt`).
- **Root cause:** Outer mesh boundary ports (`N`/`W`/`S`/`E` facing off-chip on a 2×2 grid) were instantiated identically, and arbitration read LUTRAM output combinatorially.
- **Resolution:** Parameterized `PORT_MASK` per tile in `rtl/mesh/mesh_top.sv` + `generate if (PORT_MASK[gp])` in `rtl/router/router.sv` (`5 -> 3` ports/tile) and registered push-time `{route, is_long, len_m1}` (`in_slot_*`) FFs (Decision `D`).
- **Verification:** V4 post-route `u_router` = `12,416` LUTs, total FFs = `23,696`; `tb_router_age` & `formal_router_top` (`-Wall -DFORMAL -DFORMAL_ROUTER`) **PASS**.
- **Lesson:** Prune impossible boundary router ports via `PORT_MASK` and shadow LUTRAM control fields into push-time FFs.

## F-005 — Directory bank aliasing, L2 victim address corruption, and ZedBoard `BTNC` active-LOW bug (V0/V1)
- **Symptom:** Dirty L2 victims wrote to stale live-context addresses, `dir_ctrl` misparsed write responses as fill read data, router `link_act` dropped mid-9-flit packet, and ZedBoard `reset_btn` held the board in reset.
- **Reproduction:** V0 simulation / uploaded `synth_log_d9ff2e55.txt` + `sim_log_174ee568.txt`.
- **Root cause:** Missing `victim_addr` latching (`l2_bank`), untagged `dir_rsp_is_write`, premature `link_act` clear, inverted `reset_sync` polarity, and `[Designutils 20-1307]` `if` syntax in XDC.
- **Resolution:** Latched `victim_addr`, added `dir_rsp_is_write` + scoreboard, locked `link_rem` for whole-packet atomicity, set `reset_sync #(.ACTIVE_HIGH(1'b1))`, replaced `zc702_board.xdc` with `zedboard_board.xdc`.
- **Verification:** `tb_wb_guard`, `tb_reset_leds`, `tb_fpga_top`, `tb_mesh_2x2` (Seeds 101/202/303 + negative reset/corrupt/length traps) **PASS**.
- **Lesson:** Tag shared memory response buses, lock multi-flit wormhole streams with exact length counters, and verify board reset polarity in negative tests.

## F-006 — `v2`: Missing L1 RX backpressure (`l1_rsp_ready = 1'b1`) caused `rx_oflow` on stalled `rx_pending`
- **Symptom:** Back-to-back incoming NoC responses while `l1_mesi_ctrl.rx_pending` waited for TX space caused `rx_oflow_o` (which was also unsinked at `cpu_tile.rx_oflow`).
- **Reproduction:** Hold L1 TX full (`tx_cnt == 4`) and inject consecutive control packets on `noc_rsp_valid`.
- **Root cause:** `cpu_tile.sv` tied `u_mux.l1_rsp_ready = 1'b1`, and `l1_mesi_ctrl` accepted RX beats unconditionally without an output ready signal.
- **Resolution:** Added FF-backed `output logic noc_rsp_ready` (`rx_active || !rx_pending`) to `l1_mesi_ctrl.sv`, wired it to `u_mux.l1_rsp_ready`, gated RX reassembly with `rx_beat_accept`, and OR'd L1/dir/adapter overflows into `cpu_tile.rx_oflow` (Decision `J`).
- **Verification:** `tb_l1_victim` (T2 `noc_rsp_ready` deassertion & clean drain) and `tb_independent` (`MODE=255`, `10/10` seeds) **PASS**.
- **Lesson:** Never tie off `ready` on stateful receivers that share a finite TX queue; use FF-backed backpressure to avoid combinational ready loops.

## F-007 — `v2`: Un-handshaked `CORE_FLUSH`, TX capacity mismatch (`>=1` vs `>=2`), `wdata_q` loss, and `L1_SM_D` abort
- **Symptom:** `CORE_FLUSH` could execute while `core_req_ready == 0`, miss+victim could face `tx_free == 1`, `MSG_DATA(excl=0)` dropped store `wdata_q`, and `L1_SM_D + MSG_INV` triggered spurious `abort_o <= 1`.
- **Reproduction:** Exercise `tb_l1_victim` T2–T7 and `tb_independent` Ready/Valid stability monitor (`prev_stall_q`).
- **Root cause:** Single combined `core_hs`, `tx_free >= 3'd1` readiness threshold, missing `!vic_valid` guard, clearing `wdata_q` prematurely, and missing `L1_SM_D + MSG_INV` -> `L1_IM_D` demotion.
- **Resolution:** Updated `core_req_ready = is_stable(state) && !vic_valid && !core_evict_valid && !rx_pending && (tx_free >= 3'd2)`, split `core_flush_hs` / `core_mem_hs`, fixed `CORE_FLUSH` way lookup on `core_req_addr`, preserved `wdata_q` until store ack, and handled `L1_SM_D + MSG_INV` cleanly in `l1_mesi_ctrl.sv` (both 2×2 & `single_tile`).
- **Verification:** `tb_l1_victim` (15/15 checks including T5a–T7c) and `tb_independent` (`prev_stall_q` protocol monitor) **PASS**.
- **Lesson:** Match `core_req_ready` capacity check to worst-case multi-packet emission (miss + victim = 2) and gate all request side effects strictly on valid && ready.

## F-008 — `v2`: Directory eviction/release `PUTACK` gaps, stale `VC_RESP` `INVACK` deadlock, and `nic` HoL blocking
- **Symptom:** `EVICT_INV_SHARERS` dropped `PUTM` dirty data/`PUTACK` and `PUTS` `PUTACK`, `DIR_INV_WAIT + PUTM` omitted `PUTACK`, stale `MSG_INVACK` at `VC_RESP` head deadlocked `MSG_UNBLOCK` in `DIR_MEM_WAIT`, and `nic` stalled all TX VCs when one VC ran out of credits.
- **Reproduction:** `tb_dir_unit` T5–T7 and `tb_nic_vc` (hold `VC_RESP` at 0 credits while sending `VC_REQ`).
- **Root cause:** Missing `PUTM`/`PUTS` arms in `EVICT_INV_SHARERS`, missing `PUTACK` in `DIR_INV_WAIT`/`DIR_E`/`DIR_M`, missing stale `INVACK` drain on `VC_RESP`, and un-gated `nic` VC arbitration.
- **Resolution:** Added full `PUTS`/`PUTM` handling + `PUTACK` across transient & late states, drained stale `INVACK` + cleared `dup_mask` in `DIR_MEM_WAIT`/non-matching transient states (`dir_ctrl.sv`), and gated `nic` TX VC selection on `tx_credit_q[vc] != 0` (`nic.sv`).
- **Verification:** `tb_dir_unit` (T1–T7, `0` failures) and `tb_nic_vc` (`NIC_VC PASS`) **PASS**.
- **Lesson:** Any shared VC (such as `VC_RESP` carrying `INVACK` + `UNBLOCK` + `DATA`) must never leave an obsolete packet un-poppable at head-of-queue.

## F-009 — `v2` Post-`opt_design` Vivado LUT bloat (`61,182 -> 61,095`, `114.84%`) over ZedBoard 53,200 budget
- **Symptom:** Importing `v2` RTL into Vivado `2024.2` produced `61,182` Slice LUTs pre-opt (`115.00%`) and `61,095` Slice LUTs (`114.84%`: `48,775` Logic LUTs + `12,320` LUTRAMs, `26,859` FFs) in `post_opt_utilization.rpt` (`-87` LUTs delta — failing XC7Z020 fit by `+7,895` LUTs vs V4's `47,870`).
- **Reproduction:** Run Vivado `synth_design` + `opt_design` on unoptimized `v2` `fpga_top` where `u_mux.l1_rsp_ready` is wired to `u_l1.noc_rsp_ready` and `u_l1.{rx_oflow_o,tx_oflow_o,abort_o}` feed `led[2]`.
- **Root cause:** In V4 (`47,870` LUTs), tying `l1_rsp_ready = 1'b1` and leaving L1 overflow outputs disconnected let Vivado propagate `SELF_TEST=0` (`req_valid=0`) on Tiles 1–3 and trim `u_l1` from `~5,592` LUTs down to `~325` LUTs/tile (`~15.8k` LUT savings). Once `v2` connected `noc_rsp_ready` into `u_mux` and `rx_oflow -> led[2]`, Vivado retained full ~5.5k-LUT active L1 instances across all 3 idle tiles (`~+13k–15k` LUTs) that `opt_design` could not sweep (`-87` LUTs).
- **Resolution:** (1) Parameterized `CORE_EN` on `l1_mesi_ctrl` / `cpu_tile` and `L1_ACTIVE` on `mesh_top` (`4'b1111` default for sim; `4'b0001` in `fpga_top`), giving Tiles 1–3 a tiny ~35-FF compliant passive NoC `INV`/`FWD` responder; (2) pruned unused `MSRC × VC` `RAM32M` banks in `intra_tile_mux.sv` (`vc_used(s, v)`, saving `576` LUTRAMs across 4 tiles); (3) folded `fpga_mem.sv` `was_written_q` `LUT2` muxes into synchronous BRAM read FF (`-2,048` LUTs across 4 tiles); (4) narrowed `dir_ctrl.sv` & `l1_mesi_ctrl.sv` internal line queues/slots to `LADDR_W=26` (`rxq_meta_ram` `39b->33b`) + precomputed shared comparator/bitmask wires + factored `do_bank_rd/wr` (`01_DECISION_LOG.md` §E–H).
- **Verification:** `scripts/sv_audit.py` **PASS**; Verilator `--lint-only -Wall` (`fpga_top`, `mesh_top`, `single_tile_top`, all 5 formal tops) **0 warnings**; `tb/independent` **7/7** unit suites, `MODE=239`, `MODE=255`, **10/10** random seeds, `sim_verilator`, `sim_fpga_verilator`, `single_tile` sims **ALL PASS**; `tsx` model **14/14 PASS**; **Vivado `v.2024.2` measured (`all_reports_40b48dfb.txt`)**: `tb_fpga_top` **PASSED** (`2875 ns`), post-synth `46,257` LUTs (`86.95%`), final routed **`44,368 / 53,200` Slice LUTs (`83.40%`: `35,926` logic + `8,442` LUTRAM)**, `22,067` FFs (`20.74%`), `122/140` BRAM, **ALL timing constraints MET (`WNS = +0.809 ns`, `WHS = +0.012 ns`, `WPWS = +3.000 ns`, `0/143,286` fail)**, `0.581 W` (`31.7 °C`), `0` DRC errors.
- **Lesson:** Do not rely on fragile downstream dead-code constant sweeping across active interfaces (`ready`/`led`); parameterize idle tile roles (`CORE_EN=0`) explicitly and prune unused mux VCs/width bits in RTL.

## F-010 — Formal harness `PINMISSING`, `read -sv` SV-2012 import limit, & global `-DFORMAL_ROUTER` leak
- **Symptom:** Running Verilator `-Wall -DFORMAL_ROUTER` with `$RTL_2X2` triggers `PINMISSING` on `cpu_tile.u_router` (`wb_*` ports); `read -sv` / `yosys 0.23` aborts on SV-2012 `module foo import tile_pkg::*; #(...)`; global `-DFORMAL_ROUTER` in `mesh_2x2.sby` leaked `wb_*` ports into `cpu_tile.sv`.
- **Reproduction:** Run `sby -f formal/mesh_2x2.sby` or pass `-DFORMAL_ROUTER` while compiling `cpu_tile.sv`.
- **Root cause:** `` `ifdef FORMAL_ROUTER `` whitebox ports on `router.sv` are bound only by standalone `formal_router_top.sv`, not `cpu_tile.sv`; Yosys `read -sv` does not support SV-2012 header `import pkg::*;` (requires `read_slang`).
- **Resolution:** Switched `formal/mesh_2x2.sby` and `single_tile/formal/single_tile.sby` to per-task `read_slang -j 1` with `-DFORMAL_ROUTER` scoped strictly to `prove_router:` (see `docs/FORMAL_FIX_REPORT.md`).
- **Verification:** All 5 formal tops pass `verilator --lint-only -Wall` (`0` errors, `0` warnings) AND `yowasp-yosys 0.72` `read_slang -j 1` elaboration (`0` errors, `0` warnings); `reset_sync.sv` (2×2 & 1×1) **PASSED** BMC `depth 10`; `formal_l1_hs_top` (2×2 & 1×1) **PASSED** BMC `depth 16`, **unbounded k-induction**, and all 4 covers with `cvc5 1.0.3`.
- **Lesson:** Scope whitebox formal defines strictly to the module-level harness that binds them and use `read_slang` with modern bit-vector solvers (`cvc5`/`bitwuzla`/`boolector`).

## F-011 — `100 MHz` PL clock & unconstrained `led[2]` OBUF pad skew caused `-6.624 ns` setup WNS in V4
- **Symptom:** V4 `impl_1` achieved `fpga_top.bit` and met hold (`WHS = +0.029 ns`), but failed `100 MHz` setup (`WNS = -6.624 ns`, worst path `u_mux/ovf_nic_q_reg[0] -> led[2]` `OBUF` with `2.000 ns` output delay).
- **Reproduction:** `imp_reports_b34e98b0.txt` on 100 MHz constraint (`Fmax ~60.15 MHz`).
- **Root cause:** High slice density (`96.17%` in V4) plus `5.563 ns` uncompensated clock/route skew to async human-visible LED pad `U22`.
- **Resolution:** Added `MMCME2_BASE` (`100 MHz Y9 -> 50.000 MHz` `clk_core` under `ifdef SYNTHESIS`, `/2` behavioral divider in sim) in `rtl/mesh/fpga_top.sv` and `set_false_path -to [get_ports {led[*]}]` in `syn/fpga/design.xdc` (Decision `I`).
- **Verification:** `tb_fpga_top` and `tb_reset_leds` **PASS** with `led=1010` and injected fault `led=1100`; timing closure confirmed ready for local `make synth_vivado`.
- **Lesson:** Divide FPGA fabric clocks when `Fmax ~60 MHz` satisfies workload and mark human-visible diagnostic LEDs false-path in XDC.

## F-012 — Formal `read_slang` blockers in `l1_mesi_ctrl`, `router`, `dir_ctrl`, and `formal_l1_hs_top`
- **Symptom:** Even under `yowasp-yosys 0.72` (`read_slang`), `l1_mesi_ctrl.sv` aborted with `ERROR: unsupported language feature`, `router.sv` emitted `comb_arb.k[31]` logic loop warnings + incomplete `wb_vc_inv_ok`/`wb_link_inv_ok` invariants, `dir_ctrl.sv` emitted false combinational loop warnings on `b_lru_evict.vic_meta`, and `formal_l1_hs_top.sv` left `core_evict_valid` unconstrained.
- **Reproduction:** Run `read_slang -j 1 -DFORMAL` on `formal_l1_hs_top`, `formal_router_top`, and `formal_mesh_2x2_top` in `cdac_project_fix_v2/`.
- **Root cause:** `task automatic emit_msg(inout ...)` (10 `inout` args) is rejected by `read_slang`; uninitialized `comb_arb` loop indices and nested `b_lru_evict` block-local variables create false Yosys `$procmux` loops; `wb_link_inv_ok` missed `!pkt_vld` and `wb_vc_inv_ok` omitted `mem[idx]` `HDR_HEAD`/`HDR_LEN` framing checks; `formal_l1_hs_top.sv` missed `assume (core_evict_valid == 1'b0);`.
- **Resolution:** Replaced `emit_msg` with scoped `` `EMIT_MSG `` macro (2×2 & 1×1 `l1_mesi_ctrl.sv`), initialized `comb_arb` indices & tightened `wb_link_inv_ok` (2×2 & 1×1 `router.sv`), added `FORMAL_ROUTER`-only `wb_slot_head`/`wb_slot_len` framing walk (2×2 `router.sv`), hoisted `vic_meta`/`vic_word`/`vic_tag`/`vic_dirty` to top of `always_comb` (`dir_ctrl.sv`), and constrained `core_evict_valid == 1'b0` in both `formal_l1_hs_top.sv` harnesses (`docs/FORMAL_FIX_REPORT.md`).
- **Verification:** `formal_mesh_2x2_top` `read_slang` + `prep` + `check -assert`: `0 errors, 0 warnings, 0 problems`; `prove_l1_hs` (2×2 & 1×1) **unbounded k-induction `PASSED`** + `depth 16` BMC + 4/4 covers (`cvc5 1.0.3`); full functional regression (`sv_audit`, `lint`, `noc2x2.test.ts` `14/14`, `tb/independent` `7/7`, `MODE=239`/`255`, `10/10` seeds, `4/4` system SV TBs) **ALL PASS**.
- **Lesson:** Avoid `task automatic` with many `inout` ports and nested block-local `logic` declarations inside `always_comb` to stay cleanly compatible with both Vivado and Yosys `read_slang`.

---

# Part II — `docs/project-report-full` ledger (`P-`)

## P-001: L1_TAG_W computed as 26 b instead of 24 b

**Symptom**: `L1_TAG_W = ADDR_W - L1_SET_LO` evaluates to 32-6=26, but WP §3.6 states the stored L1 tag is addr[31:8] = 24 bits.

**Reproduction**: Read `rtl/pkg/tile_pkg.sv` line 42. The comment says "24 always" but the expression yields 26 because `L1_SET_LO = 6` is the low bit of the *index*, not one past the high bit.

**Root cause**: The L1 set index occupies bits [7:6] (two bits). The tag starts at bit 8, so width = ADDR_W - (L1_SET_HI + 1) = 32 - 8 = 24. Using `L1_SET_LO` instead of `L1_SET_HI + 1` double-counted the index bits.

**Resolution**: Changed expression to `ADDR_W - (L1_SET_HI + 1)` where `L1_SET_HI = 7`. Comment updated to `// 24 always: stored tag = addr[31:8]`.

**Verification**: `verilator --lint-only -Wno-UNUSEDPARAM -Wno-DECLFILENAME rtl/pkg/tile_pkg.sv` exits 0 clean after the fix.

**Lesson**: When deriving a field width from an address map, use the *high* bit position of the excluded field plus 1, not the low bit position.

## P-002: WP Appendix C VC ID row cited wrong invariant (I3 instead of I2)

**Symptom**: Appendix C header-flit table row [43:42] reads "formal invariant I3" for the VC check. I3 is the credit invariant. The VC check is I2.

**Reproduction**: `grep "43:42" white_papers/final/FINAL_whitepaper_v3.0.md` shows "formal invariant I3". §5.3 line 648 of the WP lists: "I1 XY path; I2 flit.VC==class(flit.msg); I3 credit invariant".

**Root cause**: Copy-paste error when writing the Appendix C table; I3 was used where I2 was intended.

**Resolution**: Changed "invariant I3" to "invariant I2" in that row only. Re-rendered `diagrams_rendered.html` via `scripts/build_diagrams_html.py`. Updated `cross-check-snapshot/`.

**Verification**: `grep "43:42" white_papers/final/FINAL_whitepaper_v3.0.md` now reads "formal invariant I2"; package gate (live, post-B5) `python3 scripts/verify_patch_set.py --dir white_papers/final --build-script scripts/build_diagrams_html.py` → RESULT: PASS 131/131, exit 0.

**Lesson**: Invariant cross-references must be checked against the numbered list in §5.3 at the time of writing, not assumed from memory.

## P-003: Concurrent owner eviction breaks per-cycle sharer equality (old A2.2, ruling B5)

**Symptom**: A BMC counterexample (depth 128) and a directed test both reach the same ordering: the owner of a line evicts while a forward to another tile is outstanding. The directory exits `DIR_FWD_WAIT` and commits a sharer set that still names the owner, although the owner has already released the line. The old A2.2 wording ("sharers equal the S-mask exactly, no stale bits") fails at that instant: `u_sva.a2_2` fails at step 48 with `dir_state=DIR_S, sharers=0001` while the named tile holds no S copy.

**Reproduction**: `tb_rtl_evidence/sby_k128/l1_dir/engine_0/trace.vcd` decoded by `/tmp/opencode/parse_trace.py` (fails at t = 470, trace ends #490); directed test `tb_rtl_evidence/directed_owner_evict/` (2 orderings); `grep -n "a2_2" tb_rtl_evidence/sby_k128/l1_dir/logfile.txt` → `failed assertion fml_l1_dir.u_sva.a2_2 at sva_l1_dir.sv:74.5-75.65 step 48`.

**Root cause**: Three-way VC reasoning: the owner's release `PUTS` travels on VC0, the requester's `UNBLOCK` on VC2, and no FIFO order relates messages on different virtual channels. The directory can absorb the `UNBLOCK` first, exit `DIR_FWD_WAIT`, and commit a sharer set that still includes the owner while the `PUTS` is in flight. The transient is inherent to an asynchronous release notification, not an RTL defect: the directory absorbs the `PUTS`, clears the bit and self-corrects, and data integrity is unaffected. The old A2.2 wording assumed instantaneous message delivery and is therefore unachievable per cycle.

**Resolution**: Ruling B5 (applied to the spec package; `white_papers/final/`): A2.2 becomes two clauses under one assertion ID — A2.2a "no missing bits" (strict: `DIR_S` ⟹ every tile holding the line in S has its bit set) and A2.2b "bounded extra bits" (a stale bit only while that tile's `PUTS`/`PUTM` is in flight, cleared within T = 64). The committed set on the `DIR_FWD_WAIT` exit excludes a tile that has already released the line (B5.3); the vector is a conservative superset, never a subset (B5.2); no RTL change for the Case-C bookkeeping lag (B5.4). Rejected alternatives: routing `PUTS` on VC1 (breaks invariant I2, VC = class) and adding `PUTACK` to S-state evictions (extra round trip, deadlock risk).

**Verification**: Directed test: 2 orderings, golden `TESTS=2 PASS=2` in `tb_rtl_evidence/directed_owner_evict/evidence/`. Negative control `dir_ctrl_mut.sv` (line 314 `sharers_d = sharers & ~(1 << req_tile)` drops a *missing* bit): `PASS=0 FAIL=2` with the fault present in the log (`A2_2A_FAIL t=24 missing=0001`) — the control asserts the fault is present, not that the symptom is absent. Depth-128 trace decode (T4.5): state path `DIR_I → MEM_WAIT(80) → DIR_E(260) → FWD_WAIT(270) → DIR_S(470) → INV_WAIT(480)`; exactly one forward (`FWD_GETS s0->d1 vc1` at t=280, target tile in `EI_A`, i.e. evicting, not mid-miss); **zero INV messages in the whole trace** — so for this trace the answer to the WP §12 item 12 question is "no hazard observed, transient only". Package gate 131/131, docs gate 47/47.

**Review finding (recorded with this entry)**: A2.2a is **vacuously true in a mid-miss window** — when no tile holds the line in S (every candidate tile mid-miss, `L1_IM_D`/`L1_SM_D`), both sides of the implication hold trivially, so sharer accuracy does not constrain the directory in that window. The related question — may the directory send an INV or FWD to a tile with an outstanding miss on the same line (Lemma L1)? — is **open as WP §12 item 12** and is not covered by B5. The K=64 BMC run with assertions live (Task 0) must report its evidence before B5 can be closed; B5 stays open until then.

**Lesson**: A per-cycle equality property over messages that cross clock/VC boundaries encodes a delivery assumption the hardware does not guarantee; state it one-sided (never a missing bit) and bound the other side by the message flight time.

## P-004: Concurrent-upgrade race sends a same-line INV to a mid-miss tile (ruling B6)

**Symptom**: The concurrent-upgrade race — two sharers of one line upgrade at the same time — makes the directory issue an INV to a tile that is itself mid-miss (`L1_SM_D`) on that line. §3.3 rule 6 and Lemma L1 (§4.6) both declared a same-line message impossible, so the §4.6 deadlock-freedom proof rested on a false premise. This answers WP §12 item 12's open question ("may the directory send an INV to a tile with an outstanding miss on the same line?") with **yes**.

**Reproduction**: `tb_rtl_evidence/directed_upgrade_race/` — Phase A: tile 1 `GETS` → `DIR_E` owner=1. Phase B: tile 0 `GETS` → `DIR_S`, sharers=0b11 (both S). Phase C: both stores issued in the same cycle → both S-store-hits send `GETM` → the directory pops one, enters `DIR_INV_WAIT`, and sends INV to the other sharer — which is in `L1_SM_D`. Golden log (`golden_run.log`): `B6_1 t=8 INV delivered to tile 0 in SM_D (mid-miss) dir_state=INV_WAIT`.

**Root cause**: The directory excludes only the *requester* (`req_tile`) from the INV sweep. In the race the second sharer has already sent its own `GETM` and is waiting in `SM_D`, so it receives a same-line INV while its miss is open. The old premise ("a same-line INV cannot occur") was false; the race is inherent to two concurrent upgrades.

**Resolution**: Ruling B6 (WP row AH): a same-line INV in `IS_D`/`IM_D`/`SM_D` **aborts the outstanding miss** — the L1 invalidates its copy, answers INVACK immediately, and re-issues the access once it holds the line again; deferral is forbidden (it deadlocks against the one-outstanding-transaction-per-bank directory). Lemma L1 restated to "no same-line message is *serviced*", with the abort as the single exception. RTL: `rtl/l1/l1_mesi_ctrl.sv` gains the abort path (same-state self-edge per Appendix A row 1007 — no new FSM state) plus the `abort_o` observability port (v4 Task 1). Formal harness: `env_unblk_installed` assumption (UNBLOCK from the requester implies its L1 is in `{S,E,M}` — the real L1 never sends UNBLOCK before DATA install; v4 Task 0).

**Verification**: v4 Task 0 — BMC K=64 with assertions live (32 assertions + 4 assumptions, live count 36 `$check`). v4 Task 3 — golden directed run: B6.1 (INV reaches the mid-miss tile, t=8), B6.2 (`abort_o` t=10, INVACK t=11). Negative control `l1_mesi_ctrl_defer_inv.sv` (same-name replacement that holds a same-line INV during a miss): B6.1 passes — the fault is present — and B6.2 fails with `DEFER-INV FAULT PRESENT`, i.e. the control asserts the fault is present, not that the symptom is absent. Lint 6/6.

**Follow-on finding (recorded with this entry)**: the same test shows B6.3 (both stores complete) **failing on golden RTL**: the directory stalls in `DIR_INV_WAIT` with `rxq` head = the second tile's `GETM` while the `INVACK` sits behind it (`RXQ cnt=2 head_msg=GETM`), because `DIR_INV_WAIT` pops only `INVACK`/`PUTS`/`PUTM`/`UNBLOCK` and the slice's rxq is arrival-ordered. WP §3.5 line 287 fixes VC arbitration **inside the router** (RESP > INV > FWD > REQ), but the directory controller's per-VC RX pop order is not specified, and the directed slice's round-robin merge does not model it. Escalated as a challenge in the v4 report §8 — not fixed here (a FAIL is data). **Resolved by ruling B7.1 — see P-005**: the per-VC receive path landed in v5, and the golden rerun completes (B6.3 both stores: tile1 t=28, tile0 t=61; B6.4 exactly one M).

**Lesson**: When a spec declares an event impossible, build the directed test that creates the event before trusting any proof that depends on it; and check that the testbench's interconnect model carries the ordering properties the real fabric has (per-VC priority), or the test will find the model's deadlock instead of the design's.

## P-005: Directory receive path was arrival-ordered — a queued GETM head-blocks the INVACK (ruling B7)

**Symptom**: With ruling B6's abort implemented, the directed upgrade-race test still stalls: the directory sits in `DIR_INV_WAIT` with the mailbox diagnostic `RXQ cnt=2 head_msg=GETM` — the second tile's `GETM` at the head, the `INVACK` behind it — while `DIR_INV_WAIT` pops only `INVACK`/`PUTS`/`PUTM`/`UNBLOCK`. Neither store completes and zero tiles end in M. The verification team's reference model reproduced the same state, independently confirming a deadlock witness rather than a transient stall.

**Reproduction**: `cd tb_rtl_evidence/directed_upgrade_race && make` on post-B6 RTL (v4): `B6_1 t=8` (INV to the mid-miss tile), `B6_2 abort t=10 / INVACK t=11`, then the stall — `RXQ rd=2 wr=0 cnt=2 head_msg=GETM inv_mask=0b0 pending_req=1`, `final_dir=INV_WAIT`, both L1s `SM_D` at timeout (v4 `golden_run.log`).

**Root cause**: A genuine specification gap: WP §3.5 fixed the class priority **RESP > INV > FWD > REQ inside the router** (§3.5 item 1) and said nothing about the **directory controller's receive path**, so a single arrival-ordered directory queue was specification-conformant as written — and deadlock-prone: while a transient is open the directory pops only the messages it accepts, so any request that arrived before the required response (here `GETM` ahead of `INVACK`) head-of-line blocks the message that must complete the transient.

**Resolution**: Ruling B7.1 (WP §3.5, ledger row AI): the home tile's receive path holds **one queue per VC** and pops them by the same class priority as the fabric, so a response is never head-of-line blocked behind an earlier request; the transient's own expected message class still wins within its transient (the FSM still pops only what it accepts, so `DIR_INV_WAIT` sees its `INVACK` first among acceptable messages). RTL: `rtl/directory/dir_ctrl.sv` — the single arrival-ordered mailbox becomes four per-VC queues (`rxq_* [4][RXQ_DEPTH]`, depth 4 each), push classified by `msg_to_vc()` at publish, and a fixed-priority combinational arbiter selects `h_vc` (RESP > INV > FWD > REQ); the FSM accept sets are unchanged and per-VC FIFO ordering (I4) holds inside each queue. Ruling B7.2 (completion/decline of the abandoned request) required no further change: the tile accepts the stale grant — the parked access is re-driven by the DATA-install path — so the directory's transient always exits. WP §12 item 13 (bounded progress under repeated aborts) was recorded **open** by B7 — ruling **B8** (§4.6 Lemma L2, FIFO re-issue ordering: a re-issued access is a new request, enqueued at the back) **closes** it.

**Verification**: v5 Task 3.6 — golden rerun after B7.1: B6.1 (t=8) and B6.2 (abort t=10, INVACK t=11) unchanged; **B6.3 now passes** — both stores complete within the 600-cycle window (tile1 t=28, tile0 t=61); **B6.4** exactly one M (`l1_0=M l1_1=I`, `final_dir=M sharers=1`); at the end all four VC queues are empty (`vc_cnt[REQ,FWD,RESP,INV]=[0,0,0,0]`). Negative control unchanged: the defer-INV mutant is still caught — B6.1 passes (fault present) and B6.2 fails `DEFER-INV FAULT PRESENT` (`mutant_run.log`). Surrounding gates after the mailbox change: lint 6/6, directed owner-evict 2/2, F2–F8 8/8, mutation matrix 9/9, package gate 133/133.

**Lesson**: a priority discipline stated for one component (the router) leaves every other component's ordering unspecified — and any component whose pop set depends on its state needs class-priority arbitration across its input queues, or a state-dependent pop set becomes a head-of-line deadlock.

## P-006: The Unauthorised Unconditional Pop Broke 11 Regression Suites — and the Driver Reported a False PASS

**Symptom**: after the first Phase D attempt added `pop = 1'b1` at the top of every directory state, eleven regression suites failed, yet the regression driver printed `REGRESSION: PASS`.

**Reproduction**: run the regression on the unauthorised RTL (`bda5d2e` / `c85e675`): `dir_array` 1/4, `dir_evict` 0/5, `l1_tile_mux joint` 3/4, `dfw_dup` 0/1, `b10_putm` 2/3, `owner_evict` 1/2, `upgrade_race` 0/1, `vc0_fifo` 0/1, `fml_l1_dir` 1/6, `joint_direct` 6/7, `joint_mem` 5/6, `f2_f8` 3/8.

**Root cause**: two independent faults. (1) The RTL fault: an unconditional pop consumes messages the FSM is not ready to act on — silent data consumption. (2) The harness fault: the driver captured the exit code of `grep` (the last command in its pipeline), not of `make`, so a green `grep` masked a failed build.

**Resolution**: the unconditional pop was reverted (`5679870`) and the authorised drop-on-arrival fix was implemented instead (ADR-002, `3e60bae`). The driver was rewritten to read each suite's `TESTS=` line and to report a failure when a suite's line is missing.

**Verification**: after the revert every suite returned to green (`dir_array` 4/4, `dir_evict` 5/5, `fml_l1_dir` 6/6, `f2_f8` 8/8, …), the authorised fix's own suite went red-first `** TESTS=4 PASS=1 FAIL=3 SKIP=0 **` → green `** TESTS=4 PASS=4 FAIL=0 SKIP=0 **`, and the 29-suite regression reported `REGRESSION: PASS` only when it was true.

**Lesson**: a green regression summary is a claim about the driver as much as about the design; capture the build's exit status, and never ship an RTL change that the ruling did not authorise.

## P-007: A Stale UNBLOCK Head-of-Line Blocked the Whole VC_RESP Mailbox

**Symptom**: in `DIR_E` (and `DIR_S`, `DIR_M`, `DIR_MEM_WAIT`, `DIR_FWD_WAIT`, `DIR_INV_WAIT`, `DIR_EVICT`) an incoming `MSG_UNBLOCK` was treated as "stale, no-op": it was enqueued but never popped. Because the pop arbitration is fixed-priority `RESP > INV > FWD > REQ`, the stale UNBLOCK occupied VC_RESP and blocked every other message on that VC; a later `DIR_MEM_WAIT` then waited forever for a matching UNBLOCK that could never be reached.

**Reproduction**: the committed bench could not even reach the wart — T1 deadlocked before injecting the stale UNBLOCK, T2 waited on `bank_rsp_rdata != 0` against an uninitialised mock memory, and T4 never set `test_pass`. The bench was corrected (`03b1529`) to drive the full grant protocol; against the unreworked RTL it then failed 3 of 4 tests.

**Root cause**: the directory had no notion of "this UNBLOCK is not a grant acknowledgement". A grant ack is only meaningful while a grant is outstanding (`DIR_MEM_WAIT`/`DIR_FWD_WAIT`/`DIR_INV_WAIT`) **and** from the requester of the line being granted; every other UNBLOCK is noise that must never enter the queue.

**Resolution**: `unblock_is_stale()` decides at the RX arrival point (`rtl/directory/dir_ctrl.sv`); the mailbox push is gated by `!rx_unblock_stale`, so the stale UNBLOCK never occupies VC_RESP. Drop on arrival: no state change, no bank write, no message emitted, no FSM pop. No port-list change.

**Verification**: `tb_rtl_evidence/directed_stale_unblock/` — red-first `** TESTS=4 PASS=1 FAIL=3 SKIP=0 **` against the unreworked RTL, green `** TESTS=4 PASS=4 FAIL=0 SKIP=0 **` after the fix; the 29-suite regression green; FROZEN 3/3; the gate 137/137.

**Lesson**: a queue that mixes "expected" and "unexpected" messages needs the expectation decided at the boundary, not at the consumer — a consumer that cannot pop a message must be prevented from receiving it.

## P-008: The DMA Tile's L1-lite Never Released an Evicted Line

**Symptom**: T5 of the F1 suite failed with `the evicted line was not released (dir state=2, owner=15) — the directory would still forward to the DMA tile that dropped the line`. The directory keeps tracking the DMA tile's copy (WP §3.11 sharer bit), so a line the L1-lite dropped must be released or the directory forwards to a tile that no longer holds it.

**Reproduction**: `make -C tb_rtl_evidence/directed_dma_write` against the pre-fix engine — `** TESTS=5 PASS=4 FAIL=1 SKIP=0 **`, with the T5 assertion quoted above.

**Root cause**: the two-slot TX push in the L1-lite advanced the write pointer with `tx_wr + 2'b1`, which is `+1`, not `+2`. The pointer therefore stayed one slot behind and the queued PUTS overwrote the slot that had just been written — the release was corrupted before it left the tile.

**Resolution**: the pointer arithmetic was corrected so the second slot is written without losing the first.

**Verification**: the same suite went green — `** TESTS=5 PASS=5 FAIL=0 SKIP=0 **` — and T5 now discriminates the release (it fails again if the release is removed, which was confirmed red-first before the fix).

**Lesson**: a two-slot queue written in one cycle is two independent writes; `x + 2'd1` is not `x + 2` in any width, and a pointer bug that still "works" for one entry hides until the second entry is pushed.

## P-009: The New DMA Mesh Tile Failed Four Lint Rules

**Symptom**: the standalone lint of the F2 modules reported `FAIL - 71/75`: a `DEFPARAM` (the `dma_tile` instance was parameterised with `defparam`), five `PINCONNECTEMPTY` (the engine's unused direct request/ack path was left unconnected), and two `WIDTHTRUNC` (`mesh_top`'s `len_mismatch` connection and the shim's body-flit counter).

**Reproduction**: `python3 /tmp/opencode/f52/lint_f2.py .` → `[FAIL] CR01 …`, `[FAIL] CR02 … disallowed: ['WIDTHTRUNC']`, `[FAIL] CR03 …`.

**Root cause**: three separate authoring errors. (1) Icarus 13 cannot parse a parameter override list for a module whose header carries an `import` declaration **and** more than one parameter, so `defparam` was used to work around the tool. (2) Unconnected instance pins were left empty instead of being tied to constants and sunk through the house `_unused_ok` pattern. (3) The DMA tile's `len_mismatch` was declared as a single bit while the CPU tile's is per-VC (`[NUM_VCS-1:0]`), and the shim's body-flit counter was 4 bits wide while the flit header's LEN field is 6 bits.

**Resolution**: the `defparam` trio became a legal parameter override list; the unused direct path now goes to named wires that the `_unused_ok` sink consumes; `len_mismatch` became per-VC in the DMA tile, matching the CPU tile; the counter became 6 bits.

**Verification**: `RESULT: PASS - 75/75 coding-rule checks passed`; the Verilator allow-list stayed UNUSEDSIGNAL/UNUSEDPARAM only (no widening); `iverilog -g2012 -DSYNTHESIS` on the 4×4 configuration exits 0.

**Lesson**: when a tool rejects the obvious syntax, find the legal form rather than reaching for a non-portable escape hatch, and keep a new module's ports type-identical to the module it replaces.

## P-010: The 4×4 Bench Asserted Three Wrong Expectations

**Symptom**: the F2 bench failed 5 of 5 tests against the first 4×4 implementation even though the implementation followed WP §3.6 and the router's own XY rule. Three of the failures were the bench's fault, not the RTL's.

**Reproduction**: `make -C tb_rtl_evidence/directed_mesh_4x4` against the pre-F2 RTL → `** TESTS=5 PASS=0 FAIL=5 SKIP=0 **`; the same failures persisted against the implementation until the expectations were corrected.

**Root cause**: (1) A hop was named by its **sender**; the router's credit-return pulse is registered on the tile that **captured** the flit, so the capture is observable at either end of a link. (2) The bench assumed the Y move came first; the router is XY = **X first**, so the DMA at (3,3) reaches tile 0 as 15 → 11 → 7 → 3 → 2 → 1 → 0, and the response VC carries both the DATA/ACK (home → DMA) and the DMA's UNBLOCK (DMA → home, along the request's route). (3) The bench assumed a DMA read invalidates the other sharers; WP §3.11 makes a DMA read a **GETS**, which does not invalidate.

**Resolution**: the three expectations were corrected in the bench and documented in its docstrings; the implementation was not changed for any of them. The invalidation sweep is exercised instead by a far writer's GETM, which invalidates T5, T10 and the DMA tile six hops away (the DMA answers with an INVACK).

**Verification**: `** TESTS=5 PASS=5 FAIL=0 SKIP=0 **` (T1 17360 ns, T2 5840 ns, T3 4140 ns, T4 10300 ns, T5 7070 ns), and the neighbouring suites stay green (`mesh_2x2` 5/5, `dma_4x4` 3/3, `dma_write` 5/5, `stale_unblock` 4/4, `cpu_tile` 4/4, `fpga_top` 5/5).

**Lesson**: when a red-first test fails against a spec-derived implementation, decide first **which** of the two is wrong — and never edit a spec-derived implementation to satisfy a hand-written expectation.

## P-011: Synthesis found the XC7Z020 budget exceeded by 13.9x

**Found:** 2026-12-08 (Vivado 2026.1 synthesis round)

**Symptom**: Synthesis completes (rc=0 after the fpga_mem BRAM fix) but utilization is 277,324 LUTs (target ≤ 20,000, device 53,200) and WNS is −111.769 ns (target ≥ 0, achieved ~8 MHz).

**Reproduction**: `source /mnt/Code/vivado/2026.1/Vivado/settings64.sh && vivado -mode batch -source syn/fpga/synth.tcl` (part `xc7z020clg484-1`); read `syn/fpga/reports/utilization_summary.rpt` and `syn/fpga/reports/timing.rpt`.

**Root cause**: the design's buffering architecture (per-source, per-VC FIFOs, wide 512-bit data paths through multi-ported muxes) is sized for a larger device. Per-module breakdown: dir_ctrl 85k, intra_tile_mux 53.7k, l1_mesi_ctrl 45.3k, l2_ctrl 38.7k, router 35.8k LUTs.

**Resolution**: not fixed in this round. Three paths (C = simulation deliverable, recommended; A = re-architect, 4-6 weeks; B = bigger FPGA, does not fix timing) documented in `syn/fpga/SYNTHESIS_NOTES.md` and the project report (§5-7).

**Verification**: the synthesis numbers are reproducible via `syn/fpga/synth.tcl`; the RTL is unchanged from the 137/137 verified state.

**Lesson**: synthesis is a verification level, not a build step. Running it at the end of a 10-phase simulation-verified project answered the "does it fit?" question that no amount of simulation can answer.
