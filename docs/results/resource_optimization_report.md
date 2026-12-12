# XC7Z020-CLG484-1 (ZedBoard) Resource Optimization Report — V0 → V4 (Vivado Measured) vs. Standalone 1×1

**Target Silicon**: Avnet/AMD ZedBoard (`xc7z020clg484-1`)  
**Available PL Resources**: **53,200 Slice LUTs** · **106,400 Flip-Flops (FFs)** · **140 RAMB36E1 (BRAM36)** · **220 DSP48E1**  
**Target Clock**: 100.000 MHz (`10.000 ns` period, `0.250 ns` clock uncertainty)

---

## 5-Way Comparison: V1 → V2 → V3 → V4 Synth → V4 Post-Route Routed (`fpga_top.bit`) vs. Standalone 1×1 (`/single_tile/`)

| Metric | ZedBoard Limit | V1 Measured (`synth_log_d9ff2e55.txt`) | V2 Measured (`log_cc65fc66.txt`) | V3 Measured Pre-`opt` (`log_993d05e8.txt`) | V4 Synth Pre-`opt` (`reports_28e94d41.txt`) | **V4 Post-Route Routed** (`imp_reports_b34e98b0.txt`) | Standalone 1×1 (`/single_tile/`) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Slice LUTs** | 53,200 | **112,353 (211.19%)** *(95,961 logic + 16,392 LUTRAM)* | **75,722 (142.33%)** *(62,626 logic + 13,096 LUTRAM)* | **64,623 (121.47%)** *(55,543 logic + 9,080 LUTRAM)* | **48,740 (91.62%)** *(39,660 logic + 9,080 LUTRAM)* | **47,870 (89.98%)** *(38,882 logic + 8,988 LUTRAM — **Bitstream Built!**)* | **< 25% of 2×2** (`30,521` Yosys RTLIL cells) |
| **Slice Flip-Flops** | 106,400 | **48,645 (45.72%)** | **43,997 (41.35%)** | **26,418 (24.83%)** | **23,690 (22.27%)** | **23,696 (22.27%)** *(0 latches)* | **~5,450 (~5.1%)** |
| **Block RAM (`RAMB36E1` eq.)** | 140 | **88 (62.86%)** *(84×36 + 8×18)* | **120 (85.71%)** *(112×36 + 16×18)* | **120 (85.71%)** *(112×36 + 16×18)* | **122 (87.14%)** *(116×36 + 12×18)* | **122 (87.14%)** *(116×36 + 12×18)* | **30 (21.4%)** *(Yosys verified: `15+15` RAMB18E1)* |
| **Critical Path / Timing** | `>= 0.000 ns` | **`-113.048 ns`** *(141 levels: `dir_ctrl` CAM)* | **`-7.314 ns`** *(21 levels: `u_mux → u_dir`)* | **`-6.351 ns`** *(15 levels: `u_router` LUTRAM→arb→20:1)* | **`-4.466 ns`** *(unplaced pre-route estimate)* | **Hold `+0.029 ns` MET · Setup `-6.624 ns`** *(worst path `led[2]` OBUF; safe Fmax ~`60.1 MHz`)* | **8×4 Tree-PLRU** (`10 CARRY4`, zero CAMs) |
| **Vivado Status / Bitstream** | 0 errors | `[Designutils 20-1307]` XDC bug | Clean XDC (0 critical warnings) | `tb_mesh_2x2` PASS · Clean XDC | `0` Synth Errors · `0` Crit Warnings | **`fpga_top.bit` Built · `100%` Routed · `0` DRC Errors · `1.030 W` (`36.9 °C`)** | Clean XDC & Yosys verified |

---

## Verified Post-Route Implementation Summary (`imp_log_cbfeca14.txt` & `imp_reports_b34e98b0.txt`)

1. **XC7Z020 Routed Fit & Bitstream (`47,870 / 53,200` LUTs = `89.98%`, `fpga_top.bit` Ready)**:
   - **`u_router` (4 tiles)**: `12,416` routed LUTs via `PORT_MASK` (`5→3` active ports/corner) + push-time `in_slot_*` FFs.
   - **`u_dir` (4 tiles)**: `9,212` routed LUTs (`32 RAMB36E1`) via `1`-bit `iss_data_is_bank` and `8× 16×64` BRAM RX lanes.
   - **`u_mux` (4 tiles)**: `8,104` routed LUTs (`RAM32M` + `8:1` target mux + `dir_req_flit_q`).
   - **`u_l1` (4 tiles)**: `6,563` routed LUTs (`T0=5,592` active self-test; `T1..T3=321–327` via `SELF_TEST=0`).
   - **`u_adp` (4 tiles)**: `3,209` routed LUTs (`28 RAMB36 + 4 RAMB18`).
   - **`u_l2` + `u_bank` (4 tiles)**: `3,110` routed LUTs (`28 RAMB36 + 4 RAMB18`).
2. **Power & Thermal**: **`1.030 W`** total (`0.899 W` Dynamic + `0.131 W` Static), Junction Temp **`36.9 °C`** (Ambient `25 °C`).
3. **Timing Transparency**: Hold (`WHS = +0.029 ns` across `154,874` endpoints) and Pulse Width (`WPWS = +3.750 ns`) are **MET**. Setup (`WNS = -6.624 ns` at `100 MHz`) is dominated by asynchronous debug `led[2]` OBUF pad skew; safe Fmax is `~60.15 MHz` (`50 MHz` recommended).

See [`/optimization_journey/README.md`](/optimization_journey/README.md) and [`/optimization_journey/index.html`](/optimization_journey/index.html) for the complete instance-by-instance matrix and diagrams.

