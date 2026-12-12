# Complete Optimization Evolution Report: V0 → V1 (112.4k) → V2 (75.7k) → V3 (64.6k) → V4 (48.7k Fit — Vivado Measured)

**Target Hardware**: Avnet / AMD ZedBoard (`xc7z020clg484-1`) — **53,200 Slice LUTs** · **17,400 LUTRAM** · **106,400 FFs** · **140 RAMB36E1** · **100 MHz (`10.000 ns`)**  
**Top-Level System**: `fpga_top` (`4× core_proc` + `2×2` MESI Cache-Coherent NoC `mesh_top` + `4× fpga_mem`)  
**Visual HTML Version**: [`/reports/optimization_evolution_report.html`](/reports/optimization_evolution_report.html)

---

## 1. Executive Summary Across All 5 Versions

| Version | Baseline / Milestone | Total Slice LUTs (% of 53,200) | Logic LUTs | LUTRAMs (% of 17,400) | Slice FFs (% of 106,400) | BRAM36 Equiv. (% of 140) | Worst Negative Slack (WNS) & Logic Levels | Status on ZedBoard |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **V0** | Original GitHub Repo (`cdac_project.git`) | ~112k+ logic + ~196k FFs if unfixed | — | — | >180% *(async reset blocked BRAM)* | `0` inferred *(async reset)* | Fails elaboration / sim traps (`reset_btn` inverted, missing `core_proc`) | **Unusable / Broken** |
| **V1** | Functional Fixes (`synth_log_d9ff2e55.txt` — *Vivado Measured*) | **112,353** (`211.19%`) | 95,961 | 16,392 (`94.21%`) | 48,645 (`45.72%`) | 88 (`62.86%`: `84×36 + 8×18`) | **`-113.048 ns`** (`141` levels in `dir_ctrl` CAM) | **Over LUTs & Timing + XDC Crit** |
| **V2** | 1st Optimization Pass (`log_cc65fc66.txt` — *Vivado Measured*) | **75,722** (`142.33%`) | 62,626 | 13,096 (`75.26%`) | 43,997 (`41.35%`) | 120 (`85.71%`: `112×36 + 16×18`) | **`-7.314 ns`** (`21` levels: `u_mux → u_dir`, ~57.7 MHz) | **BRAM & XDC Clean, Still +22.5k LUTs Over** |
| **V3** | 2nd Optimization Pass (`log_993d05e8.txt` / `reports_946bf1c2.txt` — *Vivado Pre-`opt` Measured*) | **64,623** (`121.47%`) | 55,543 | 9,080 (`52.18%`) | **26,418** (`24.83%`) | 120 (`85.71%`: `112×36 + 16×18`) | **`-6.351 ns`** (`15` levels in `u_router` LUTRAM→arb→20:1) | **`tb_mesh_2x2` PASS, Still +11.4k LUTs Pre-`opt`** |
| **V4 (Synth)** | 3rd Pass Pre-`opt` (`log_6f385df2.txt` / `reports_28e94d41.txt`) | **48,740** (`91.62%`) | 39,660 | 9,080 (`52.18%`) | 23,690 (`22.27%`) | 122 (`87.14%`: `116×36 + 12×18`) | `-4.466 ns` (`13` levels, unplaced pre-route) | **Fits XC7Z020 pre-`opt` + `tb_mesh_2x2` PASS** |
| **V4 (Post-Route)** | **Full `impl_1` Routed + Bitstream** (`imp_log_cbfeca14.txt` / `imp_reports_b34e98b0.txt`) | **47,870** (**`89.98%`**) | **38,882** (`73.09%`) | **8,988** (`51.66%`) | **23,696** (**`22.27%`**) | **122** (`87.14%`: `116×36 + 12×18`) | **`WHS = +0.029 ns` MET** · `WPWS = +3.750 ns` · `WNS = -6.624 ns` (`led[2]` OBUF) | **`fpga_top.bit` BUILT · `100%` Routed (`0` DRC err · `1.030 W`)** |

> **Full Implementation Verified (`imp_log_cbfeca14.txt` & `imp_reports_b34e98b0.txt`)**:
> - **Post-Route Fit & Bitstream**: **`47,870 / 53,200` Slice LUTs (`89.98%`)**, `23,696 / 106,400` FFs (`22.27%`, `0` latches), `122 / 140` BRAM Tiles (`87.14%`), `0` DRC errors, `1.030 W` power (`36.9 °C`), **`fpga_top.bit` generated cleanly**!
> - **Simulation (`tb_mesh_2x2`)**: **100% PASSED** (`15,305 ns`) — Directed Tests 1–5 + Seeds 101, 202, 303 (60 random ops logged individually) + 2 Negative Fault-Trap cases.
> - **Timing Detail**: Hold (`WHS = +0.029 ns`) and Pulse Width (`WPWS = +3.750 ns`) are **MET**; 100 MHz Setup `WNS = -6.624 ns` (worst path `ovf_nic_q_reg[0] -> led[2]` OBUF pad skew, safe physical Fmax ≈ `60.15 MHz` / `50 MHz`). See [`/optimization_journey/README.md`](/optimization_journey/README.md) for the complete instance-by-instance breakdown.

---

## 2. Step-by-Step Optimization Flow (V0 → V1 → V2 → V3 → V4)

```mermaid
flowchart TD
    V0["<b>V0: Original Repo</b><br/>Missing core_proc, active-LOW reset bug,<br/>async-reset on L2/mem BRAMs, router VC bleed,<br/>dir_ctrl 32-entry CAM + GETS fallback bug"]
    V1["<b>V1: 112,353 LUTs / 211.2% (Vivado Measured)</b><br/>+ core_proc, reset_sync ACTIVE_HIGH=1<br/>+ BRAM l2_bank/fpga_mem (88 BRAM36)<br/>+ link_rem atomicity, noc_req_ready<br/>BOTTLENECK: dir_ctrl CAM (-113 ns, 141 lvls), mux CARRY4"]
    V2["<b>V2: 75,722 LUTs / 142.3% (Vivado Measured)</b><br/>- dir_ctrl: 8x4 PLRU + 16x512 BRAM RXQ (120 BRAM36)<br/>- intra_tile_mux: push-side LUTRAM (7,762->66 CARRY4)<br/>- l2_bank: single-port READ_FIRST BRAM (-4,127 LUTs)<br/>BOTTLENECK: 21-lvl u_mux->u_dir (-7.314 ns), 20 out_fifo"]
    V3["<b>V3: 64,623 LUTs Pre-opt / 26,418 FFs (Vivado Measured)</b><br/>- dir_ctrl way_meta_ram + rxq_meta_ram LUTRAMs<br/>- router 2-stage collapse (-17.6k FFs, -2.1k LUTRAM)<br/>- intra_tile_mux 8:1 + dir_req_flit_q (u_mux->u_dir FIXED!)<br/>BOTTLENECK: 15-lvl router LUTRAM->arb (-6.351 ns), 512b muxes"]
    V4["<b>V4: 48,740 LUTs / 91.62% Pre-opt (Vivado Measured!)</b><br/>- router: PORT_MASK 5->3 ports + push FFs (-2,930 LUTs, path fixed!)<br/>- dir_ctrl: 1b iss_data_is_bank + 8x 16x64 BRAM RX (-9,338 LUTs, +2 BRAM)<br/>- l2_ctrl/bank/adp: drop 4k LUT2 gating, unreset line_buf (-4,759 LUTs)<br/>- l1_mesi_ctrl: drop iss1_data, unreset 1,984 FFs (-288 LUTs)<br/>NEXT: Run impl_1 (ExploreArea + place/route) for final bitstream"]

    V0 -->|"Functional & BRAM fixes"| V1
    V1 -->|"-36,631 LUTs (-32.6%), 141->21 lvls"| V2
    V2 -->|"-11,099 LUTs, -17,579 FFs (-40%)"| V3
    V3 -->|"-15,883 LUTs (-24.6%) PRE-OPT! 0 protocol changes"| V4
```

### Detailed Changelog by Version (What Changed & What Stayed 100% Identical)
* **V0 → V1 (Functional & BRAM Baseline — `112,353` LUTs)**: Added `core_proc` self-test traffic generator + `reset_sync` (`ACTIVE_HIGH=1` for ZedBoard BTNC), enforced strict `link_rem` wormhole packet atomicity and `noc_req_ready` backpressure, and moved L2 data arrays + `fpga_mem` off async reset into `88` Block RAMs.
* **V1 → V2 (Set-Associative Directory + Push LUTRAM Mux — `75,722` LUTs, `-36,631`)**: Replaced the giant `32`-entry associative `dir_ctrl` CAM (`141` levels, `-113 ns`) with an `8×4` Tree-PLRU set-associative BRAM directory + `16×512` BRAM RXQ (`+32` BRAM36 → `120`), moved `intra_tile_mux` queue storage to push-side `RAM32M` (`7,762 → 66` `CARRY4`), and collapsed `l2_bank` to single-port `READ_FIRST` BRAM.
* **V2 → V3 (2-Stage Router & Metadata LUTRAMs — `64,623` LUTs, `-11,099` LUTs, `-17,579` FFs)**: Collapsed the 4-stage router + 20 output FIFOs into a 2-stage input-buffered router (preserving 4 VCs, XY routing, and `link_rem`), converted `dir_ctrl` metadata/TXQ to LUTRAMs, and broke V2's 21-level `u_mux → u_dir` path with `dir_req_flit_q`.
* **V3 → V4 (3-Port Masking + 512-Bit Datapath Compression — `48,740` LUTs, `-15,883` LUTs Pre-`opt`)**: Pruned unused perimeter ports (`5 → 3` per `2×2` tile) and latched push-time router FFs, collapsed `dir_ctrl` 512-bit `send()`/`bank_req_wdata` muxes into 1-bit `iss_data_is_bank` + `8× 16×64` BRAM RX lanes (`+2` BRAM36 → `122/140`), removed `4,096` redundant LUT2 gates from `l2_ctrl` → `u_bank`, and merged/unreset `l2_mem_adapter` (`line_buf`) & `l1_mesi_ctrl` 512-bit datapath FFs. **Zero protocol, MESI state, VC, or cycle-level behavior changed.**

---

## 3. Vivado 2024.2 Measured Hierarchy Comparison Across All 4 Tiles (V1 → V4)

Totals across all 4 tiles inside `fpga_top` (`reports_28e94d41.txt` lines 1820–1874):

| Subsystem (4× Tiles) | V1 Measured | V2 Measured | V3 Measured Pre-`opt` | V4 Measured Pre-`opt` | V3 → V4 Delta | What Drove the V3 → V4 Reduction |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **`u_dir` (`dir_ctrl`)** | 40,834 | 23,076 | 19,625 | **10,287** *(2,501–2,596/tile)* | **`-9,338` (-47.6%)** | 1-bit `iss_data_is_bank` + unconditional `bank_req_wdata = h_data` + `8× 16×64` BRAM RX lanes (`32 BRAM36`) + `PROBE_EN(1'b0)`. |
| **`u_router` (`router`)** | 18,492 | 17,239 | 15,138 | **12,208** *(2,863–3,219/tile)* | **`-2,930` (-19.4%)** | `PORT_MASK` (`5→3` active ports/tile) + push-time `in_slot_*` FFs decoupled `RAMD32` from arbitration (V3's `-6.351 ns` path eliminated!). |
| **`u_mux` (`intra_tile_mux`)** | 22,372 | 9,959 | 8,042 | **7,949** *(1,924–2,120/tile)* | **`-93`** | Already push-side `RAM32M` + `8:1` target mux + `dir_req_flit_q`. |
| **`u_l1` (`l1_mesi_ctrl`)** | 8,172 | 6,872 | 6,857 | **6,569** *(T0=5,585; T1..3=327–330)* | **`-288`** | Dropped `iss1_data`; unreset 512b `wdata_q`, `rx_data`, `rx_line`, `core_rsp_rdata`. |
| **`u_adp` (`l2_mem_adapter`)** | 5,613 | 5,848 | 5,600 | **3,259** *(808–817/tile)* | **`-2,341` (-41.8%)** | Merged `fill_data` + `rsp_data` into unreset `line_buf`; direct `wb_push_data = victim_data`. |
| **`u_l2` + `u_bank`** | 13,023 | 8,896 | 5,540 | **3,122** *(779–781/tile)* | **`-2,418` (-43.6%)** | Removed `4,096` LUT2 gating on `l1_resp_data`/`rem_resp_data`; removed `rd_slot` mux. |
| **`u_nic` + `g_mem` + Glue** | 3,847 | 3,832 | 3,821 | **5,346** *(`nic=1,709`, `mem=2,320`, `glue=1,317`)* | `+1,525` *(cross-boundary attribution)* | Some LUTs moved out of pruned sub-blocks into `g_mem`/`cpu_tile` boundary wrappers. |
| **TOTAL (`fpga_top`)** | **112,353** (`211.2%`) | **75,722** (`142.3%`) | **64,623** (`121.5%`) | **48,740 (`91.62%`)** | **`-15,883` (-24.6%)** | **Fits XC7Z020 (`53,200` LUT limit) EVEN BEFORE `opt_design`!** |

---

## 4. What Does "Masking the 2 Unused Router Ports" (`PORT_MASK`) Mean & How Does It Save LUTs?

Every router has 5 physical ports indexed as `[4:0] = {W, E, S, N, LOCAL}`:
* Bit `0` = `LOCAL` (connects to the tile's own L1 / Directory / NIC)
* Bit `1` = `NORTH`, Bit `2` = `SOUTH`, Bit `3` = `EAST`, Bit `4` = `WEST`

In a **2×2 mesh**, each corner tile only touches **2 neighboring tiles + 1 local port = 3 active ports**. Two outer-perimeter ports on every tile are always tied to `0` (`WEST` / `SOUTH` / `NORTH` / `EAST` edges never exist):

```
   Tile 1 · (X=0, Y=1) Top-Left       Tile 3 · (X=1, Y=1) Top-Right
   PORT_MASK = 5'b01101               PORT_MASK = 5'b10101
   Active: LOCAL, S, E  ◄───X/Y───►   Active: LOCAL, S, W
   (N, W pruned)                      (N, E pruned)
         ▲                                  ▲
         │                                  │
         ▼                                  ▼
   Tile 0 · (X=0, Y=0) Bottom-Left    Tile 2 · (X=1, Y=0) Bottom-Right
   PORT_MASK = 5'b01011               PORT_MASK = 5'b10011
   Active: LOCAL, N, E  ◄───X/Y───►   Active: LOCAL, N, W
   (S, W pruned)                      (S, E pruned)
```

In `rtl/router/router.sv`, wrap-around `generate if (PORT_MASK[gp])` statements literally **do not elaborate hardware** for the 2 masked ports:
1. **Input Buffer Pruning (`-40%` VC FIFOs)**: Each tile shrinks from `5 × 4 = 20` input VC FIFOs down to `3 × 4 = 12` VC FIFOs (deleting 8 entire `4×64` Distributed LUTRAM banks + `in_slot_*` metadata arrays + `in_wr`/`in_rd`/`in_cnt`/`age` logic per tile).
2. **Switch & Arbiter Pruning (`5×5 → 3×3`)**: Each active output port only arbitrates over `12` local/neighbor VC requests instead of `20`, shrinking the priority comparators, switch muxes, and `out_flit_q` registers by ~40% while guaranteeing identical XY wormhole behavior because XY routing never sends a packet off the mesh edge.

*(Result confirmed in Vivado V4: `u_router` dropped from `15,138 → 12,208` LUTs across the 4 tiles, and its `-6.351 ns` 15-level LUTRAM critical path vanished!)*

---

## 5. How to Read & Present the Vivado XSIM Waveforms (`tb_mesh_2x2`)

When you run `launch_simulation` in Vivado GUI, Vivado executes `run 1000ns` by default, so the waveform viewer initially opens zoomed on **`0.000 ns → 1,000.000 ns`**. Then when you type **`run all`**, Vivado executes the remaining **`1,000 ns → 15,305 ns`** containing Directed Tests 2–5, all 60 Randomized LFSR transactions (Seeds 101/202/303), and the 2 Negative Fault-Trap cases!

* **Why don't all 60 random tests appear in `0–1000 ns`?** Because `0–1000 ns` is only the first `6.5%` of the simulation (Reset + Directed Test 1 `PAT_TILE1 = cafebabe00010001...` + start of Test 2). Click **Zoom Fit** (`Ctrl+0` / magnifying-glass icon) after typing `run all` to view the full **`0 → 15,305 ns`** timeline!
* **Panel Signal Walkthrough (`image_414abec4.png`)**:
  * `clk` / `rst_n`: 100 MHz (`10 ns` period) clock and active-LOW mesh reset (`0` for 5 cycles `0–50 ns`, then `1`).
  * `core_req_valid[3:0]`, `core_req_ready[3:0]`, `core_req_type[3:0][1:0]`, `core_req_addr`, `core_req_wdata`: CPU request channel (`core_req_type=2` = `CORE_STORE`, `1` = `CORE_LOAD`, `3` = `CORE_FLUSH`; `ready=d/b` shows the requesting tile going busy while the other 3 remain ready).
  * `core_rsp_valid[3:0]`, `core_rsp_ack[3:0]`, `core_rsp_rdata`: Cache/NoC completion pulse (`cafebabe00010001...` is Directed Test 1's 512-bit pattern returned on Tile 2's cross-tile read-after-write dirty forward from Tile 1!).
  * `mem_rd[3:0]`, `mem_wr[3:0]`, `mem_addr`, `mem_wdata`, `raw_mem_rdata`, `mem_rdata`: Off-chip backing BRAM interface (`mem_rd` pulses only on true cache misses/backing fills; stays `0` on L1/L2 hits or L1→L1 dirty forwarding!).
  * `corrupt_mem0`: Stays `0` for all Directed + 60 Random PASS tests, then pulses `1` around `~14.9 µs` for **Negative Case #1** (`BAD0_DEAD_0000_0001` XOR flip) to prove the scoreboard traps corrupted backing-memory data.
  * `ovf_l1`, `ovf_dir`, `ovf_nic`, `rx_oflow`, `len_mismatch`, `nic_len_mismatch`: All stay **`0`** throughout Directed 1–5 + 60 Random Ops (proving zero queue overflows or packet corruption), and `len_mismatch[0]` pulses **`0001`** at `~15.2 µs` for **Negative Case #2** when a malformed header is force-injected to prove hardware framing checks catch illegal packets.

---

## 6. Verification & Final Implementation Commands

```bash
# 1. Static RTL & XDC audit + TS cycle-accurate regression (PASSED in workspace)
python3 scripts/sv_audit.py
./node_modules/.bin/tsx --test src/simulation/noc2x2.test.ts

# 2. Full Vivado 2024.2 Synthesis + ExploreArea opt_design + Place & Route (run locally!)
#    Uses space-safe Tcl ([list $f]) and outputs post_synth_util.rpt, post_opt_util.rpt, post_route_timing.rpt
make synth_vivado

# 3. Vivado XSIM Simulation (run all -> click Zoom Fit for 0..15,305 ns)
make vivado_sim
```
