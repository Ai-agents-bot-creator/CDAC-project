# 08 — Portfolio Bio & Interview Talking Points

> **Document Purpose**: Professional career narrative, technical resume synthesis, and defensible interview talking points covering all architectural, verification, and hardware design achievements.
> **Writing Standard**: Formatted with explicit adherence to ~80% ASD-STE100 (Simplified Technical English) language standards — direct active voice, quantifiable metrics, concise technical terms, and zero unverifiable assertions.

## Project Headline
**Cache-Coherent Tiled Multicore on a 2D Mesh Network-on-Chip (SystemVerilog & Formal Verification)**

## 1. One-paragraph narrative

Designed, debugged, and hardware-optimized a directory-based **MESI cache-coherent 2×2 tiled 2D mesh Network-on-Chip (NoC)** targeting the Avnet/AMD ZedBoard (`xc7z020clg484-1`), alongside a standalone `1×1` single-tile build slice (`single_tile/`) and a cycle-accurate TypeScript golden model (`src/simulation/`). Across five measured iterations (`V0 -> V4 -> v2 -> Milestone 5`) documented in [`03_CHANGELOG.md`](03_CHANGELOG.md) and [`07_PHYSICAL_DESIGN.md`](07_PHYSICAL_DESIGN.md), I transformed an un-fittable `112,353`-LUT (`211.19%`), `-113.048 ns` failing baseline into a routed `44,368`-LUT (`83.40%`) ZedBoard bitstream with `+0.809 ns` setup slack, `0.581 W` total power, and `0` timing/DRC errors—closing hard `v2` coherence and RX-backpressure deadlock races while eliminating an intermediate `+13.2k`-LUT Vivado synthesis regression (`61,095` post-opt LUTs) via explicit passive-tile specialization, VC bank pruning, synchronous BRAM zeroing, and 26-bit internal line addressing.

## Core Narrative

Designed and verified a parameterisable, scalable multicore architecture integrating private L1 caches, a distributed shared L2 cache, and a distributed directory MESI coherence protocol interconnected by a packet-switched 2D mesh on FPGA and simulation targets.

## 2. What I built

- **Cache-Coherent 2×2 Mesh & 1×1 Tile RTL (`00_ARCHITECTURE.md`):** 16 synthesizable SystemVerilog modules spanning a 4-way Tree-PLRU L1 MESI controller (`l1_mesi_ctrl`), 8×4 Tree-PLRU home directory (`dir_ctrl`), 2-stage wormhole XY mesh router (`router`) with `PORT_MASK` boundary pruning and oldest-age VC arbitration, credit-based `nic` with per-VC starvation-free arbitration, `1W+1R` `RAM32M` `intra_tile_mux`, single-port BRAM `l2_bank`, and write-back-guarded `l2_mem_adapter`.
- **Verification & Formal Infrastructure (`06_VERIFICATION_PLAN.md`):** Upgraded `tb_independent.sv` with Ready/Valid protocol stability assertions and 4-tile concurrent contention (`MODE=255`, `10/10` random seeds passing), plus `7/7` targeted unit testbenches (`tb_dir_unit`, `tb_l1_victim`, `tb_nic_vc`, `tb_router_age`, `tb_mux_prio`, `tb_wb_guard`, `tb_reset_leds`), `4/4` Verilator top/system testbenches, `14/14` `tsx` golden-model tests, and 5 Verilator-clean `-DFORMAL` SVA harnesses.
- **ZedBoard FPGA Closure Flow (`07_PHYSICAL_DESIGN.md`):** Authored space-safe Vivado batch Tcl flows, `zedboard_board.xdc`/`design.xdc`, active-HIGH `BTNC` `reset_sync`, and `MMCME2_BASE` (`100 -> 50 MHz`) clock division.
- **Architecture & Verification Documentation Suite:** Authored the 12-document architecture and verification suite conforming to ~80% ASD-STE100 (Simplified Technical English), removing ambiguity from hardware requirements, formal lemma statements, problem-log field chains, and executive deliverables.

## 3. Hard problems solved

- **141-Level Directory CAM & Carry-Chain Explosion (`02_PROBLEM_LOG.md §F-002, §F-003`):** Rebuilt `dir_ctrl` from a `40,834`-LUT fully associative CAM (`-113.048 ns`) into an `8×4` Tree-PLRU lookup with `8 × 16×64` Block RAM RX lanes (`9,212` LUTs), and partitioned `intra_tile_mux` into `1W+1R` `RAM32M` banks (`CARRY4` cut `-99.1%`: `7,762 -> 66`), trading modest spare `RAMB36E1` blocks (`88 -> 122 / 140`) for >30k LUT savings.
- **Head-of-Line `VC_RESP` & L1 RX Backpressure Races (`02_PROBLEM_LOG.md §F-006–F-008`):** Replaced tied-high `l1_rsp_ready = 1'b1` with a flip-flop-backed `noc_rsp_ready` (avoiding combinational ready loops while eliminating `rx_oflow`), matched `core_req_ready` (`tx_free >= 2`) to worst-case miss+victim bursts, gated `nic` VC arbitration on live credits, and drained obsolete `INVACK`s on shared `VC_RESP` ahead of `MSG_UNBLOCK` instead of inflating router area with a 5th VC.
- **Vivado `opt_design` Passive-L1 Regression (`02_PROBLEM_LOG.md §F-009`):** Diagnosed why adding `noc_rsp_ready` and `rx_oflow -> led[2]` jumped LUTs from `47,870` (`V4`) to `61,095` (`-87` `opt_design` delta): wired overflow/ready paths blocked Vivado's implicit `SELF_TEST=0` constant sweep on Tiles 1–3. Solved deterministically with `CORE_EN = L1_ACTIVE[t]`, `vc_used(s, v)` bank pruning, synchronous `fpga_mem` BRAM read zeroing (`2,320 -> 272` LUTs), and `LADDR_W=26` internal directory queues (`01_DECISION_LOG.md §E–H`), driving final routed utilization down to **`44,368` LUTs (`83.40%`)** (`-16,727` vs unoptimized `v2`, `-3,502` below V4) with **`WNS = +0.809 ns`**, **`WHS = +0.012 ns`**, and **`0.581 W`** power.
- **Concurrent-eviction sharer accuracy and same-line INV abort (`02_PROBLEM_LOG.md §P-003, §P-004`):** Resolved the per-cycle sharer-equality violation during concurrent owner eviction and the same-line invalidation sent to a mid-miss tile during a concurrent upgrade, under Rulings B5 and B6.

## 4. Interview talking points

### Measured implementation outcomes
- **Why `opt_design` only removed `87` LUTs on `61,182 -> 61,095`:** Explain how downstream observability (`noc_rsp_ready` into `intra_tile_mux` + `rx_oflow` into `led[2]`) anchors otherwise-dead FSM state on idle tiles, and why explicit parameterization (`CORE_EN=0`) beats relying on fragile synthesis constant propagation (`01_DECISION_LOG.md §E`).
- **Breaking combinational loops in cache coherence handshakes:** Walk through why `noc_rsp_ready = rx_active || !rx_pending` (pure FF output) breaks combinational `valid <-> ready` loops across the L1/MUX boundary (`01_DECISION_LOG.md §J`) while maintaining single-cycle drain.
- **Closing Xilinx 7-Series LUTRAM & BRAM inference:** Contrast async-reset `if (!rst_n)` FF explosion (`196k+` FFs) vs. unreset `always_ff @(posedge clk)` BRAM/LUTRAM patterns with lightweight FF valid/written guards (`02_PROBLEM_LOG.md §F-001`, `01_DECISION_LOG.md §G`).
- **Deadlock avoidance on shared virtual channels:** Explain protocol-level `VC_RESP` sharing (`INVACK` + `UNBLOCK` + `DATA`) and how draining stale `INVACK`s in `DIR_MEM_WAIT` restores forward progress without spending `+25%` router LUTRAM on an extra VC (`01_DECISION_LOG.md §L`).

### Protocol and microarchitecture depth
- **Coherence Protocol Nuance (MESI with Forward Releases & Transient Resolving):**
  - Implemented a 9-state L1 controller and an 8-state directory controller featuring single-exit transient rules (`UNBLOCK`).
  - Integrated forward release paths (`FWD_GETS`/`FWD_GETM`) routing clean/dirty data (`DATAFWD`) through the home bank prior to requester delivery to preserve strict cache inclusion and ordering.
  - Handled complex race conditions (e.g., evict-during-forward, evict-during-invalidate) using defensive `INVACK`s and idempotent bit-clearing sharer tracking.
- **Three-Layer Deadlock Freedom Guarantee:**
  - Eliminated protocol and network deadlocks without speculative buffering.
  - Proved mathematically and verified formally: Layer 1 (dimension-order XY routing + strict virtual channel preservation), Layer 2 (acyclic message-class hierarchy across 4 VCs: REQ → FWD → RESP / INV), Layer 3 (credit-based flow control bounding FIFO buffers to ≤ depth).
- **Router Microarchitecture & Fair Arbitration:**
  - Designed a 4-stage pipelined 5-port wormhole router (RC/VA/SA/ST).
  - Solved request starvation via an age-escape counter mechanism (5-round threshold) combined with port-granular round-robin output arbitration, yielding a mathematically provable 13-round worst-case latency bound.
- **Rigorous Verification Integration:**
  - Bound a 42-property SystemVerilog Assertion (SVA) suite non-invasively to RTL instances for formal safety analysis (SymbiYosys BMC, $K=64$).
  - Built a transaction-level shadow reference model in Python (`pyuvm`/`cocotb`) validating end-to-end data value integrity against the hardware test harness across a 238-term coverage cross.
- **Hardware Implementation & FPGA Target:**
  - Targeted ZedBoard XC7Z020 FPGA, constrained in `syn/fpga/*.xdc`, with measured post-route closure at `44,368` LUTs (`83.40%`) and `WNS = +0.809 ns`.
- **Aerospace & Industrial Documentation Rigor (~80% ASD-STE100 Compliance):**
  - Authored an exhaustive 12-document architecture and verification suite strictly conforming to ~80% ASD-STE100 (Simplified Technical English) format.
