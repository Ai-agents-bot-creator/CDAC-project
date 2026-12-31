# 07 — Physical Design & FPGA Implementation

> **Document Purpose**: Hardware synthesis and physical implementation specification for FPGA emulation on the Xilinx Zynq-7000 (ZedBoard), defining clocking, reset, IO budgets, and static timing constraints.
> **Writing Standard**: Formatted with explicit adherence to ~80% ASD-STE100 (Simplified Technical English) language standards — precise numerical budgets, concise constraint statements, and unambiguous implementation parameters.
>
> **Lineage note (2026-12-31 sync):** sections 1–7 carry the measured `cdac_project_fix_v2` closure figures; the design-intent budgets at the end are the `docs/project-report-full` lineage and were written before post-route measurement. Where the two disagree on a target, both are preserved.

## 1. Device and board

- **Target Device:** AMD / Xilinx Zynq-7000 `xc7z020clg484-1` (Speed Grade `-1`, Avnet ZedBoard).
- **Available PL Silicon (`xc7z020clg484-1`):** `53,200` Slice LUTs (`17,400` LUTRAM SLICEM), `106,400` Slice Flip-Flops, `140` `RAMB36E1` (`280` `RAMB18E1`), `220` `DSP48E1`.
- **Emulation Topology:** 2×2 mesh (4 CPU tiles, all corner positions with unused ports tied off).
- **Two Physical Build Targets:**
  - **2×2 Mesh (`fpga_top`, `syn/fpga/`):** `L1_ACTIVE = 4'b0001`, `DMA_EN = 1'b0`, `MEM_LINES = 256` per tile.
  - **Standalone 1×1 (`single_tile_top`, `single_tile/syn/fpga/`):** Minimal single-tile slice (`~30/140 RAMB36E1 = 21.4%` BRAM, `< 25%` of 2×2 logic) guaranteed to fit with large timing/area slack.

---

## 2. Clock and reset strategy

- **Board Oscillator (`clk_100mhz`):** Single-ended `100.000 MHz` (`10.000 ns` period, `0.250 ns` clock uncertainty) on Bank 13 pin `Y9` (`LVCMOS33`).
- **Fabric Clock (`clk_core` via `MMCME2_BASE`):** Under `` `ifdef SYNTHESIS `` in `rtl/mesh/fpga_top.sv` (`Decision I`), `u_mmcm` (`CLKFBOUT_MULT_F = 10.0`, `CLKIN1_PERIOD = 10.000`, `CLKOUT0_DIVIDE_F = 20.0`) converts `100 MHz` -> **`50.000 MHz` (`20.000 ns` period)** buffered via `BUFG`, resolving V4's `-6.624 ns` high-density `100 MHz` setup deficit (`Fmax ~60.15 MHz`) while preserving identical cycle-for-cycle protocol behavior. Simulation compiles a `/2` behavioral divider.
- **Reset Synchronizer (`reset_sync`):** Asynchronous active-HIGH push button `reset_btn` (`BTNC` pin `P16`, `LVCMOS18`) OR-combined with `~mmcm_locked` feeds a 2-FF `ASYNC_REG="TRUE"`, `SHREG_EXTRACT="NO"` synchronizer producing active-LOW `rst_n` (`syn/fpga/design.xdc`). `set_false_path -from [get_ports {reset_btn}]` exempts manual button timing.

---

## 3. IO budget and pin map

Source: `syn/fpga/zedboard_board.xdc` and `syn/fpga/design.xdc` (Total active IOs: **6 pins**):
- **`clk_100mhz` (`1` b, pin `Y9`, Bank 13 / `LVCMOS33`):** Primary `100 MHz` PL GCLK oscillator.
- **`reset_btn` (`1` b, pin `P16`, Bank 34 / `LVCMOS18`):** Active-HIGH `BTNC` manual reset (`false_path`).
- **`led[0]` (`1` b, pin `T22` / `LD0`, Bank 33 / `LVCMOS33`):** Heartbeat `hb_cnt[25]` (`~0.75 Hz` @ `50 MHz`, `false_path`).
- **`led[1]` (`1` b, pin `T21` / `LD1`, Bank 33 / `LVCMOS33`):** Tile 0 self-test PASS (`demo_done & chk_data & chk_miss & ~demo_fail`).
- **`led[2]` (`1` b, pin `U22` / `LD2`, Bank 33 / `LVCMOS33`):** Fault sticky trap (`demo_fail` OR `~mesh_healthy`).
- **`led[3]` (`1` b, pin `U21` / `LD3`, Bank 33 / `LVCMOS33`):** Legal 2×2 config (`~dma_config_error`, i.e., `1` when `DMA_EN=0`).

---

## 4. Resource budget

The table below separates **Target** from **Ceiling** and records exact **Vivado v.2024.2 measured results** (`all_reports_40b48dfb.txt`, routed `fpga_top` on `xc7z020clg484-1`) alongside prior baselines:

| Resource | Available (`XC7Z020`) | Target | Ceiling | Measured Progress (V1 -> V4 -> Unopt `v2` -> **Milestone 5 Routed**) |
|---|---|---|---|---|
| **Slice LUTs (Total)** | `53,200` | `<= 47,000` (`88.3%`) | `50,500` (`94.9%`) | V1: `112,353` -> V4: `47,870` -> Unopt `v2`: `61,095` -> **M5 Synth: `46,257` (`86.95%`) -> M5 Routed: `44,368` (`83.40%`)** |
| **Logic LUTs** | `53,200` | `<= 38,500` (`72.4%`) | `41,500` (`78.0%`) | V4: `38,882` -> Unopt `v2`: `48,775` -> **M5 Synth: `37,721` -> M5 Routed: `35,926` (`67.53%`)** |
| **LUTRAMs (`RAM32M`/`RAM32X1`)** | `17,400` | `<= 8,500` (`48.9%`) | `10,500` (`60.3%`) | V4: `8,988` -> Unopt `v2`: `12,320` -> **M5 Synth: `8,536` -> M5 Routed: `8,442` (`48.52%`)** |
| **Slice Flip-Flops** | `106,400` | `<= 24,000` (`22.6%`) | `35,000` (`32.9%`) | V4: `23,696` -> Unopt `v2`: `26,859` -> **M5 Synth: `22,047` -> M5 Routed: `22,067` (`20.74%`, `0` latches)** |
| **Block RAM (`RAMB36E1` eq.)** | `140` | `122` (`87.14%`) | `132` (`94.3%`) | **Measured Routed: `122` (`87.14%`: `116 RAMB36E1 + 12 RAMB18E1`, `100%` inferred)** |
| **DSP48E1** | `220` | `0` (`0%`) | `0` | **Measured Routed: `0`** |

### Measured Milestone 5 Routed Per-Module Breakdown (`final_hierarchical_utilization.rpt`)

- **`fpga_top` Total:** `44,368` LUTs (`35,926` logic + `8,442` LUTRAM), `22,067` FFs (`12,679 / 13,300` slices = `95.33%`), `116 RAMB36 + 12 RAMB18`, **`0.581 W` total power** (`0.460 W` dynamic, `0.121 W` static, junction temp `31.7 °C`, `final_power.rpt`), `0` DRC errors (`final_drc.rpt`).
- **`u_mesh / g_tile[0]` (`CORE_EN=1`, `SELF_TEST=1`):** `15,191` LUTs (`u_l1 = 5,390` LUTs / `1,371` FFs; `u_dir = 2,267`; `u_mux = 1,586`; `u_router = 3,441`; `u_adp = 1,047`; `u_l2+u_bank = 757`; `u_nic = 393`), `6,253` FFs, `22×36 + 2×18` BRAM.
- **`u_mesh / g_tile[1..3]` (`CORE_EN=0`, `SELF_TEST=0`):** `9,524`–`9,684` LUTs/tile (`u_l1 = 20–22` LUTs / `32` FFs; `u_dir = 2,263–2,267`; `u_mux = 1,410–1,422`; `u_router = 3,338–3,488`; `u_adp = 1,053–1,054`; `u_l2+u_bank = 740`; `u_nic = 391`), `4,913` FFs/tile.
- **`g_mem[0..3].u_mem` (`fpga_mem` 4×):** **`272` LUTs total (`68` LUTs × 4)** vs `2,320` in V4 (**`-2,048` LUTs exact**), `1,024` FFs (`256` × 4), `28×36 + 4×18` BRAM.
- **`g_core[0].u_core` + `u_rst_sync`:** `47` + `1` LUTs, `23` + `2` FFs.

*(Delta explanation: `61,095 -> 44,368` = **`-16,727` LUTs** total savings vs unoptimized `v2`, and **`-3,502` LUTs** below V4 `47,870`, with every `v1` + `v2` protocol fix preserved; see `02_PROBLEM_LOG.md §F-009`.)*

---

## 5. Timing target

- **Clock Period Target (`clk_core`):** `20.000 ns` (`50.000 MHz` derived from `100.000 MHz` `sys_clk_pin` via `MMCME2_BASE`, Decision `I`).
- **Constraints Authored (`syn/fpga/design.xdc`):** `create_clock -period 10.000` on `clk_100mhz`, `set_clock_uncertainty 0.250`, `set_false_path -from [get_ports {reset_btn}]`, `ASYNC_REG TRUE`/`SHREG_EXTRACT NO` on `u_rst_sync/rst_sync_*`, and `set_false_path -to [get_ports {led[*]}]`.
- **Measured Milestone 5 Routed Timing (`final_timing_summary.rpt`) — ALL USER CONSTRAINTS MET:**
  - **Setup (`clk_50m_unbuf`):** **`WNS = +0.809 ns`**, **`TNS = 0.000 ns`** (`0` failing endpoints of `143,286`; worst path `17` levels in `g_tile[0].u_l1`).
  - **Hold (`clk_50m_unbuf`):** **`WHS = +0.012 ns`**, **`THS = 0.000 ns`** (`0` failing endpoints of `143,286`).
  - **Pulse Width:** **`WPWS = +3.000 ns`**, **`TPWS = 0.000 ns`** (`0` failing endpoints of `38,861`).
  - **`**async_default**` Reset Recovery/Removal:** **`+4.760 ns` recovery / `+2.372 ns` removal** (`0` failing endpoints of `14,425`); `check_timing` reports `0` unconstrained internal endpoints and `0` combinational/latch loops.

---

## 6. Implementation flow

Defined in `syn/fpga/vivado_synth.tcl` (`make synth_vivado`):
1. `read_verilog -sv` (16 RTL files in `rtl/`) + `read_xdc` (`zedboard_board.xdc`, `design.xdc`).
2. `synth_design -top fpga_top -part xc7z020clg484-1 -flatten_hierarchy rebuilt` -> `post_synth_{util,ram,timing}.rpt`.
3. `opt_design -directive Explore` -> `post_opt_util.rpt`.
4. `place_design -directive Explore` -> `phys_opt_design -directive AggressiveExplore` -> `route_design -directive Explore` -> `phys_opt_design -directive AggressiveExplore`.
5. Sign-off reports (`post_route_{util,timing,drc,methodology}.rpt`) -> `write_bitstream -force build_zedboard/fpga_top_zedboard.bit`.

---

## 7. Fallbacks

Ordered fallback plan if a local `make synth_vivado` run still encounters fit or timing pressure:
1. **Timing fallback (if `50 MHz` has negative slack on tight routing):** Lower `u_mmcm` `CLKOUT0_DIVIDE_F` from `20.0` (`50 MHz`) to `25.0` (`40 MHz`, `1000 / 25`) — zero protocol change.
2. **Router/Mux LUTRAM fallback:** Reduce `VC_DEPTH` in `tile_pkg.sv`? **Not recommended** without re-verifying credit wrap-around; prefer lowering `fpga_mem` `MEM_LINES` (`256 -> 128`) or `dir_ctrl` `RXQ_DEPTH` (`16 -> 8`) first if BRAM/LUTs tighten.
3. **Standalone 1×1 physical build (`single_tile/`):** If a full 2×2 target requires external instrumentation/ILA overhead (`> 8k` Debug Hub LUTs), deploy `single_tile/syn/fpga/vivado_synth.tcl` (`~30/140 RAMB36E1 = 21.4%`, `< 25%` logic), leaving >75% of the XC7Z020 free for AXI/ILA cores.

---

## 8. Design-intent budgets & critical-path plan (`docs/project-report-full` lineage)

### Target platform
- **Device**: AMD Xilinx Zynq-7000 SoC (`XC7Z020-CLG484-1`) on ZedBoard.
- **Clock Frequency**: 100 MHz (Target Clock Period: 10.0 ns).
- **Emulation Topology**: 2×2 mesh (4 CPU Tiles, all corner positions with unused ports tied off).

### Synthesis & implementation constraints
- Target Toolchain: Vivado 2026.1 / pinned release.
- Static Timing Constraints:
  - Setup Uncertainty: 0.2 ns
  - Hold Uncertainty: 0.1 ns
  - I/O Delays: Max 2.0 ns / Min 0.5 ns
  - Reset Synchronizer: Declared false path in XDC.
  - Slack Requirements: WNS ≥ 0.0 ns, WHS ≥ 0.0 ns, WPWS ≥ 3.750 ns.
- Critical Path Optimization:
  1. Pipeline split between L2 tag compare and directory state lookup.
  2. Router 4-stage pipeline (RC/VA/SA/ST) separating arbitration from crossbar traversal.
  3. Registered decoder outputs on the NIC to cache boundaries.

### Resource budget (2×2 configuration, design intent)

| Resource | Target | Ceiling | Available | Notes |
|---|---|---|---|---|
| LUTs | < 20,000 | 40,000 | 53,200 | Coherence fabric only; no processor core |
| FFs | < 25,000 | 50,000 | 106,400 | |
| BRAM36 | 28 | 80 | 140 | Unconstrained at 2×2 — BRAM is not the binding resource |
| DSP48 | 0 | 0 | 220 | No arithmetic paths in coherence fabric |
| Power | — | 50 mW | — | Estimated on-chip core power |

- **Power**: ≤ 50 mW estimated on-chip core power.
