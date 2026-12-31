# 00 — Architecture & Microarchitecture Specification

> **Document Purpose**: Definitive technical specification and microarchitecture reference for the cache-coherent tiled multicore fabric, detailing cache hierarchies, coherence protocols, interconnect routing, and address mapping.
> **Writing Standard**: Formatted with explicit adherence to ~80% ASD-STE100 (Simplified Technical English) language standards — direct declarative phrasing, unambiguous numeric citations, and strict active-voice descriptions.
>
> **Lineage note (2026-12-31 sync):** Part I is the landed-RTL reference of record (`cdac_project_fix_v2` lineage); Part II is the white-paper-based specification (`docs/project-report-full` lineage). Where they differ, Part I describes what the committed RTL does and Part II describes what the white paper specifies — most visibly the router, which the landed RTL implements as **2-stage** (Decision `D`) while the WP describes **RC/VA/SA/ST**. `WP §n` citations in Part II are external and unchanged.

# Part I — Landed RTL reference

## 1. System overview

The design is a directory-based **MESI cache-coherent 2×2 tiled 2D mesh Network-on-Chip (NoC)** targeting the Avnet/AMD ZedBoard (`xc7z020clg484-1`), paired with a standalone **1×1 single-tile configuration** under `single_tile/` (`N=1, TILE_COUNT=1`). Every structural number below is derived from `rtl/pkg/tile_pkg.sv`, `rtl/mesh/mesh_top.sv`, `rtl/mesh/fpga_top.sv`, and `single_tile/rtl/single_tile_sys.sv`.

```text
   Tile 1 · (X=0, Y=1) Top-Left       Tile 3 · (X=1, Y=1) Top-Right
   PORT_MASK = 5'b01101 (L,N=0,S,E)   PORT_MASK = 5'b10101 (L,N=0,S,W)
   Home = 0x0800                      Home = 0x1800
          ▲                                  ▲
          │ S <-> N                          │ S <-> N
          ▼                                  ▼
   Tile 0 · (X=0, Y=0) Bottom-Left    Tile 2 · (X=1, Y=0) Bottom-Right
   PORT_MASK = 5'b01011 (L,N,S=0,E)   PORT_MASK = 5'b10011 (L,N,S=0,W)
   Home = 0x0000                      Home = 0x1000
```

Within each `cpu_tile`, a processor interface (`core_proc` in `fpga_top`, or external testbench drivers on `mesh_top`) connects to a private **L1 MESI controller** (`l1_mesi_ctrl`), which shares local tile services through an **intra-tile mux** (`intra_tile_mux`) with a **Home Directory controller** (`dir_ctrl`), a **2-stage XY wormhole router** (`router`), a **credit-based NIC** (`nic`), an **L2 cache controller + single-port BRAM bank** (`l2_ctrl` + `l2_bank`), and an **L2-to-backing-memory adapter** (`l2_mem_adapter` -> `fpga_mem`). See [`01_DECISION_LOG.md`](01_DECISION_LOG.md) for settled architectural rulings (`A`–`M`).

---

## 2. Cache hierarchy

Source: `rtl/pkg/tile_pkg.sv`, `rtl/l1/l1_mesi_ctrl.sv`, `rtl/l2/l2_bank.sv`, `rtl/l2/l2_mem_adapter.sv`, `rtl/mesh/fpga_mem.sv`.

| Parameter / Structure | Value | Source |
|---|---|---|
| Cache line size (`LINE_BYTES` / `LINE_BITS`) | `64` bytes / `512` bits (8 × 64-bit flit payload) | `rtl/pkg/tile_pkg.sv` |
| L1 geometry (`L1_SETS` × `L1_WAYS`) | `4` sets × `4` ways = `16` lines (`1,024` bytes/tile), 3-bit tree-PLRU (`PLRU_BITS = 3`) | `rtl/pkg/tile_pkg.sv`, `rtl/l1/l1_mesi_ctrl.sv` |
| L1 data storage | `16 × 512` unreset Distributed LUTRAM (`way_data_ram`) | `rtl/l1/l1_mesi_ctrl.sv` |
| L2 geometry (`L2_SETS` × `L2_WAYS`) | `8` sets × `4` ways = `32` lines (`2,048` bytes/tile), tree-PLRU | `rtl/pkg/tile_pkg.sv`, `rtl/l2/l2_bank.sv` |
| L2 data storage | Single-port `READ_FIRST` Block RAM (`(* ram_style = "block" *)`) + FF tag/valid/dirty arrays | `rtl/l2/l2_bank.sv` |
| L2 inclusion policy | **MOESI/MESI-compatible non-inclusive backing store with dirty recall**: Home L2 holds cached copies & services `dir_ctrl` reads/writes; clean/dirty L2 victims evict via `l2_mem_adapter` to `fpga_mem` (`256 × 512b` BRAM/tile) | `rtl/l2/l2_mem_adapter.sv`, `rtl/mesh/fpga_mem.sv` |
| Directory table geometry | `8` sets × `4` ways = `32` tracked lines/tile, 3-bit tree-PLRU (`DIR_ENTRY_W = 32`, `DIR_USED_W = 10` active bits) | `rtl/directory/dir_ctrl.sv`, `rtl/pkg/tile_pkg.sv` |
| Active L1 specialization (`CORE_EN`) | Parameter `L1_ACTIVE[t]` on `mesh_top` (`4'b1111` default for simulation; `4'b0001` in `fpga_top` so Tile 0 is active and Tiles 1–3 use passive NoC responder/drainer L1s; see Decision `E`) | `rtl/mesh/mesh_top.sv`, `rtl/mesh/fpga_top.sv`, `rtl/l1/l1_mesi_ctrl.sv` |

---

## 3. Coherence protocol

Source: `rtl/pkg/tile_pkg.sv`, `rtl/l1/l1_mesi_ctrl.sv`, `rtl/directory/dir_ctrl.sv`.

### 3.1 L1 and Directory States

- **L1 MESI states (`l1_state_t`, 4-bit):** Stable `{L1_I (0), L1_S (1), L1_E (2), L1_M (3)}` and transient `{L1_IS_D (4), L1_IM_D (5), L1_SM_D (6), L1_EI_A (7), L1_MI_A (8)}`.
- **Directory states (`dir_state_t`, 3-bit saturated):** Stable `{DIR_I (000), DIR_S (001), DIR_E (010), DIR_M (011)}` and transient `{DIR_MEM_WAIT (100), DIR_FWD_WAIT (101), DIR_INV_WAIT (110), DIR_EVICT (111)}`.
- **Directory eviction sub-states (`evict_sub_t`, 2-bit):** `{EVICT_NONE, EVICT_INV_SHARERS, EVICT_RECALL_OWNER, EVICT_WRITE_BACK}`.

### 3.2 Message Set, Virtual Channels, and Flit Lengths

| Encoding | Message | VC Assignment (`msg_to_vc`) | Flit Length (`msg_to_len`) | Direction |
|---|---|---|---|---|
| `4'b0000` | `MSG_GETS` | `VC_REQ (0)` | `1` flit | L1 -> Home Dir |
| `4'b0001` | `MSG_GETM` | `VC_REQ (0)` | `1` flit | L1 -> Home Dir |
| `4'b0010` | `MSG_PUTS` | `VC_REQ (0)` | `1` flit | L1 -> Home Dir |
| `4'b0011` | `MSG_PUTM` | `VC_REQ (0)` | `9` flits (header + 8 × 64b body) | L1 -> Home Dir |
| `4'b0100` | `MSG_UNBLOCK` | `VC_RESP (2)` | `1` flit | L1 -> Home Dir |
| `4'b0101` | `MSG_INV` | `VC_INV (3)` | `1` flit | Home Dir -> Sharer L1 |
| `4'b0110` | `MSG_INVACK` | `VC_RESP (2)` | `1` flit | Sharer L1 -> Home Dir |
| `4'b0111` | `MSG_DATA` | `VC_RESP (2)` | `9` flits | Home Dir -> Requestor L1 |
| `4'b1000` | `MSG_FWD_GETS` | `VC_FWD (1)` | `1` flit | Home Dir -> Owner L1 |
| `4'b1001` | `MSG_FWD_GETM` | `VC_FWD (1)` | `1` flit | Home Dir -> Owner L1 |
| `4'b1010` | `MSG_DATAFWD` | `VC_RESP (2)` | `9` flits | Owner L1 -> Requestor L1 |
| `4'b1011` | `MSG_PUTACK` | `VC_RESP (2)` | `1` flit | Home Dir -> Evicting L1 |
| `4'b1100` | `MSG_DMA_WRITE` | `VC_REQ (0)` | `9` flits | Gated (`DMA_EN=0`) |
| `4'b1101` | `MSG_DMA_ACK` | `VC_RESP (2)` | `1` flit | Gated (`DMA_EN=0`) |

### 3.3 Core <-> L1 Handshake and RX Backpressure Rules

- `core_req_ready = is_stable(state) && !vic_valid && !core_evict_valid && !rx_pending && (tx_free >= 3'd2)` ensures miss-with-victim (which emits 2 TX packets) never overflows the 4-entry TX queue (Decision `K`).
- `l1_mesi_ctrl.noc_rsp_ready = rx_active || !rx_pending` (registered flip-flop signal wired to `intra_tile_mux.l1_rsp_ready`) stalls RX packet headers cleanly whenever `rx_pending` awaits dispatch without introducing a combinational ready loop (Decision `J`).

---

## 4. Interconnect

Source: `rtl/router/router.sv`, `rtl/nic/nic.sv`, `rtl/tile/intra_tile_mux.sv`, `rtl/pkg/tile_pkg.sv`.

- **Topology & Routing:** 2×2 2D mesh (`N=2`), `NUM_PORTS=5` (`0=LOCAL, 1=N, 2=S, 3=E, 4=W`), dimension-ordered **XY routing** (`route_for_dest` checks X delta first, then Y delta). Edge ports pruned statically via `PORT_MASK` (`3` active ports per corner tile).
- **Virtual Channels:** `NUM_VCS = 4` (`VC_REQ=0, VC_FWD=1, VC_RESP=2, VC_INV=3`), `VC_DEPTH = 4` flits per input VC FIFO (`CREDIT_W = 4`, 64-bit flits in distributed LUTRAM).
- **Router Microarchitecture (2-stage):** Stage 1 stores incoming flits into per-(port, VC) `4×64` LUTRAMs while capturing `{route, is_long, len_m1}` into push-time registers (`in_slot_*`) to keep LUTRAM reads off the arbitration critical path (Decision `D`). Stage 2 arbitrates across eligible head flits and drives the registered link output stage (`out_valid`/`out_flit`/`out_vc`). Whole-packet atomicity is enforced by `link_rem` down-counting remaining body flits so 9-flit packets never interleave mid-packet.
- **Arbitration & Fairness:** Router aging (`AGE_W = 3`, `AGE_THRESH = 5`) tracks waiting VC head age and selects the **oldest aged VC** (breaking ties by VC class) to prevent starvation (Decision `B`). `intra_tile_mux` arbitrates local sinks strictly in `VC_RESP > VC_INV > VC_FWD > VC_REQ` order (Decision `C`), pruning unused `MSRC × VC` banks via `vc_used(s, v)` (Decision `F`). `nic` arbitrates TX VCs gated on `tx_credit_q[vc] != 0` to eliminate head-of-line blocking on credit-starved VCs.

---

## 5. Address map and tags

Source: `rtl/pkg/tile_pkg.sv`, `rtl/tile/home_decode.sv`.

```text
31                 13 12   11 10    8 7   6 5        0
+--------------------+-------+-------+-----+----------+
|       Tag_hi       | Home  | L2Set |L1Set|  Offset  |
|      [31:13]       |[12:11]|[10:8] |[7:6]|  [5:0]   |
+--------------------+-------+-------+-----+----------+
```

| Field / Width | 2×2 Mesh (`N=2`, `TILE_COUNT=4`) | 1×1 Single-Tile (`single_tile/rtl/tile_pkg.sv`, `N=1`) |
|---|---|---|
| Byte Offset (`OFFSET_W`) | `addr[5:0]` (`6` b -> `64` B line) | `addr[5:0]` (`6` b -> `64` B line) |
| L1 Set Index (`L1_SET_W`) | `addr[7:6]` (`2` b -> `4` sets × `4` ways) | `addr[7:6]` (`2` b -> `4` sets × `4` ways) |
| L2 Set Index (`L2_SET_W`) | `addr[10:8]` (`3` b -> `8` sets × `4` ways) | `addr[10:8]` (`3` b -> `8` sets × `4` ways) |
| Home Tile ID (`TILE_ID_W`) | `addr[12:11]` (`2` b: Tiles `0..3` at `+0x000/+0x800/+0x1000/+0x1800`) | Constant Tile `0` (`TILE_ID_W = 1`, `HOME_HI` not decoded across peers) |
| L1 Tag (`L1_TAG_W`) | `addr[31:8]` (`24` b) | `addr[31:8]` (`24` b) |
| L2 Non-contiguous Tag (`L2_ADDR_TAG_W`) | `{addr[31:13], addr[7:6]}` (`21` b) | `{addr[31:12], addr[7:6]}` (scoped to `1×1` package) |
| Internal Line Address (`LADDR_W`) | `addr[31:6]` (`26` b used internally in `l1_mesi_ctrl` & `dir_ctrl` queues; external/TB-probed `dline`/`v_addr` kept `32` b) | `addr[31:6]` (`26` b internal) |
| Header Flit (`FLIT_W = 64`) | `[63:56] DEST`, `[55:48] SRC`, `[47:44] MSG`, `[43:42] VC`, `[41] HEAD`, `[40] TAIL`, `[39] WE`, `[38] EXCL`, `[37:32] LEN`, `[31:0] ADDR` | Identical 64-bit flit format |

---

## 6. Scope

- **Explicitly IN scope:**
  - Full 2×2 cache-coherent tiled NoC (`mesh_top` + 4 × `cpu_tile`), ZedBoard FPGA top wrapper (`fpga_top` with `MMCME2_BASE` 100->50 MHz, `reset_sync`, 4 × `core_proc`, 4 × `fpga_mem`, and `led[3:0]` status/fault diagnostics), standalone 1×1 project (`single_tile/`), formal SVA property suites (`formal/`, `single_tile/formal/`), Verilator/cocotb/independent testbenches (`tb/`), and the interactive TypeScript golden model workbench (`src/`).
- **Explicitly OUT of scope:**
  - **General-purpose processor cores:** `core_proc.sv` is a lightweight bus-functional self-test/stimulus adapter (`43` LUTs total on `fpga_top`) driving the LLD Core-L1 handshake (`CORE_LOAD`/`STORE`/`FLUSH`), **not** a pipelined RISC-V/ARM CPU core. Resource budgets reflect cache/coherence/NoC silicon only.
  - **DMA engine:** Gated off via `DMA_EN = 1'b0` in both 2×2 and 1×1 builds (`MSG_DMA_WRITE`/`MSG_DMA_ACK` reserved/assert-checked).
  - **Tiles 1–3 active L1 workload in `fpga_top`:** `fpga_top` sets `L1_ACTIVE = 4'b0001` (`CORE_EN = 0` on Tiles 1–3) because only `g_core[0]` runs the hardware self-test (`SELF_TEST=1`) while `g_core[1..3]` are tied idle (`SELF_TEST=0`). Full 4-tile active L1 execution remains default (`L1_ACTIVE = 4'b1111`) for `mesh_top` simulation and multi-core SoC integration.

---

## 7. Module map

Build order bottom-up (package -> primitives -> leaf blocks -> tile -> mesh/board top):

| Module | Parent | Build Order | Owning Spec / File |
|---|---|---|---|
| `tile_pkg` | Shared package | `01` | `rtl/pkg/tile_pkg.sv` (`single_tile/rtl/tile_pkg.sv`) |
| `reset_sync` | `fpga_top` / `single_tile_top` | `02` | `rtl/prim/reset_sync.sv` |
| `home_decode` | `intra_tile_mux` | `03` | `rtl/tile/home_decode.sv` |
| `core_proc` | `fpga_top` / `single_tile_sys` | `04` | `rtl/core/core_proc.sv` |
| `l2_bank` | `l2_ctrl` | `05` | `rtl/l2/l2_bank.sv` |
| `l2_ctrl` | `cpu_tile` | `06` | `rtl/l2/l2_ctrl.sv` |
| `l2_mem_adapter` | `cpu_tile` | `07` | `rtl/l2/l2_mem_adapter.sv` |
| `l1_mesi_ctrl` | `cpu_tile` | `08` | `rtl/l1/l1_mesi_ctrl.sv` |
| `dir_ctrl` | `cpu_tile` | `09` | `rtl/directory/dir_ctrl.sv` |
| `intra_tile_mux` | `cpu_tile` | `10` | `rtl/tile/intra_tile_mux.sv` |
| `nic` | `cpu_tile` | `11` | `rtl/nic/nic.sv` |
| `router` | `cpu_tile` | `12` | `rtl/router/router.sv` |
| `cpu_tile` | `mesh_top` / `single_tile_sys` | `13` | `rtl/tile/cpu_tile.sv` |
| `fpga_mem` | `fpga_top` / `single_tile_sys` | `14` | `rtl/mesh/fpga_mem.sv` |
| `mesh_top` | `fpga_top` | `15` | `rtl/mesh/mesh_top.sv` |
| `fpga_top` | Board top (2×2) | `16` | `rtl/mesh/fpga_top.sv` |
| `single_tile_sys` | `single_tile_top` (1×1) | `15 (1×1)` | `single_tile/rtl/single_tile_sys.sv` |
| `single_tile_top` | Board top (1×1) | `16 (1×1)` | `single_tile/rtl/single_tile_top.sv` |

---

# Part II — White-paper specification (`docs/project-report-full` lineage)

**Status**: describes the landed RTL on branch `rtl-build` at commit `6319982` (Phase G final acceptance). Every number below cites the specification source it came from; the RTL is the implementation of record and the two are checked against each other by the doc gate (`scripts/check_docs.py`) and the package gate (`scripts/verify_patch_set.py`).

## A. Scope (WP)

This document covers the coherence fabric only: L1/L2 caches, directory, NIC, router, mem_tap, and the integration tiles. Processor-core RTL is **out of scope** (WP §1.4). Stimulus is provided via JTAG testbench bridge on FPGA and cocotb directed tests in simulation.

**Configurations in scope**:
- **2×2** (4 CPU tiles) — ZedBoard XC7Z020 FPGA target @ 100 MHz. The committed FPGA build.
- **4×4** (15 CPU tiles + 1 DMA tile) — simulation configuration. The DMA tile is gated on the Week-8 gate (Ruling B4) and is **not** part of the 2×2 FPGA build.

**Out of scope, explicitly**:
- Processor cores, instruction/data memories, CSRs, performance counters (WP §1.4). The core is an external stimulus source at the `cpu_tile` `core_req`/`core_rsp` port.
- The DMA tile is **not claimed as a project contribution** — WP §1.3 withdraws it: a primary contribution cannot simultaneously be "under evaluation" and "droppable". The DMA track is a gated extension evaluated on the 4×4 configuration only.
- The 4×4 configuration is **simulated only**: it has no placement, routing, bitstream or board bring-up (Phase E is deferred to the college machine).

## B. Module map (WP dependency order)

Sixteen modules are landed under `rtl/`. The build order is the dependency order (the machine-readable form is `docs/BUILD_ORDER.csv`; the human-readable form is `docs/BUILD_ORDER.md`).

| Module | File | Build # | Description | Status |
|---|---|---|---|---|
| `tile_pkg` | `rtl/pkg/tile_pkg.sv` | 0 | Single-source-of-truth parameter package | Done (frozen) |
| `l2_bank` | `rtl/l2/l2_bank.sv` | 1 | 8×4 tag+data SRAM; {valid,tag,dirty} per line; tree-PLRU | Done (frozen) |
| `l2_ctrl` | `rtl/l2/l2_ctrl.sv` | 2 | L2 bank controller + DTR; per-source FIFOs, round-robin source arbitration (B9) | Done |
| `l1_mesi_ctrl` | `rtl/l1/l1_mesi_ctrl.sv` | 3 | L1 MESI FSM; 9 states; forward release; conflict eviction | Done (frozen) |
| `dir_ctrl` | `rtl/directory/dir_ctrl.sv` | 4 | Directory FSM; 8 states; 32-entry array; DTR; the DMA service | Done (unfrozen twice by supervisor authorisation) |
| `nic` | `rtl/nic/nic.sv` | 5 | Network interface; flit packetizer / depacketizer; credit mgr | Done |
| `router` | `rtl/router/router.sv` | 6 | 5-port wormhole router; XY routing; 4 VCs; 5-round age escape | Done |
| `mem_tap` | `rtl/mem_tap/mem_tap.sv` | 7 | Behavioural backing store for the tile's home slice; **simulation only** | Done |
| `intra_tile_mux` | `rtl/tile/intra_tile_mux.sv` | 8 | Packet-atomic intra-tile arbitration bus | Done |
| `home_decode` | `rtl/tile/home_decode.sv` | 9 | Intra-tile home decode — the only routing input to the mux | Done |
| `cpu_tile` | `rtl/tile/cpu_tile.sv` | 10 | Full CPU tile integrator (L1, mux, dir, L2, NIC, router) | Done |
| `mesh_top` | `rtl/mesh/mesh_top.sv` | 11 | N×N mesh instantiation with TILE_ID and the corner tie-offs | Done (2×2 and 4×4) |
| `dma_tile` | `rtl/dma/dma_tile.sv` | 12 | **Gated 4×4 only** — DMA engine + register file + L1-lite | Done (gated) |
| `dma_mesh_tile` | `rtl/dma/dma_mesh_tile.sv` | 13 | **Gated 4×4 only** — the DMA engine as a mesh slot (router + TX shim FIFO) | Done (gated) |
| `fpga_mem` | `rtl/mesh/fpga_mem.sv` | 14 | The FPGA build's per-tile BRAM-backed main memory | Done |
| `fpga_top` | `rtl/mesh/fpga_top.sv` | 15 | ZedBoard XC7Z020 wrapper; clock/reset; on-chip self-test | Done (synthesis deferred) |

## C. System overview (WP)

- **Architecture**: Cache-Coherent Tiled Multicore on a 2D Mesh Network-on-Chip (NoC).
- **Configurations**:
  - **2×2 (4 CPU Tiles)**: Target for ZedBoard XC7Z020 FPGA implementation @ 100 MHz (10 ns clock).
  - **4×4 (15 CPU Tiles + 1 DMA Tile)**: Simulation configuration (WP §3.11, ruling B4).
- **Topology**: 2D Mesh with XY deterministic wormhole packet routing.
- **Flit Format**: 64-bit flit; 1-flit control packets, 9-flit cache-line packets (1 header + 8 data flits).
- **Line Granularity**: 64 Bytes (512 bits) per cache line.

## D. Mesh geometry and tile mapping (WP §3.6)

The mesh is defined by **coordinates**, not by a hand-written peer table:

| Rule | Value | Source |
|---|---|---|
| Tile identity | `TILE_ID = N·X + Y` | WP §3.6 |
| X axis | west → east, `X = TILE_ID / N` | WP §3.6 |
| Y axis | south → north, `Y = TILE_ID % N` | WP §3.6 |
| N port | +Y (north) | WP §3.6 |
| S port | −Y (south) | WP §3.6 |
| E port | +X (east) | WP §3.6 |
| W port | −X (west) | WP §3.6 |
| Route order | **X first, then Y** (dimension order) | `rtl/router/router.sv` (XY route) |
| Home field (2×2) | `addr[12:11]` | WP §3.6 |
| Home field (4×4) | `addr[14:11]` | WP §3.6 |
| L2 set / L1 set | `addr[10:8]` / `addr[7:6]` | WP §3.6 |

The formula reproduces the normative 2×2 corner table exactly (T0:N,E / T1:S,E / T2:N,W / T3:S,W) and extends it to the 4×4:

| Corner (4×4) | Coordinates | Active ports | Tie-off |
|---|---|---|---|
| T0 | (0,0) | N, E | S, W |
| T3 | (0,3) | S, E | N, W |
| T12 | (3,0) | N, W | S, E |
| T15 | (3,3) — the DMA slot | S, W | N, E |
| T1, T2 | (0,1), (0,2) | — | W |
| T4, T8 | (1,0), (2,0) | — | S |
| T7, T11 | (1,3), (2,3) | — | N |
| T13, T14 | (3,1), (3,2) | — | E |

A tied-off port is observable: its `in_valid` is 0 and its `out_ready` is 0, so the router can never put a flit on it and its per-VC output credit stays at 4.

## E. Coherence & memory hierarchy (WP)

- **Coherence Protocol**: Directory-based MESI (4 stable L1 states + 5 transient states; 4 stable directory states + 4 transient states).
- **L1 Cache (Private)**:
  - 1 KB per tile (4 sets × 4 ways × 64 B).
  - Write-back, write-allocate.
  - Tree-PLRU replacement (3 bits/set).
- **L2 Bank (Shared, Distributed)**:
  - Static-NUCA distributed address interleaved across tiles.
  - 2 KB bank per CPU tile (8 sets × 4 ways × 64 B). Total L2: 8 KB (2×2), 30 KB (4×4, 15 CPU banks).
  - Write-back, write-allocate; Tree-PLRU replacement (3 bits/set).
  - Per-line word: `{valid, tag, dirty}` (23 bits at 2×2, 21 bits at 4×4).
  - **Bank Port Interface (R3 — frozen)**:
    - `req`: `valid`, `is_write`, `addr[31:0]`, `wdata[511:0]`, `wstrb[63:0]`, `source : bank_src_e`
    - `rsp`: `valid`, `rdata[511:0]`, `rstrb[63:0]`, `rlast`
    - `status`: `dtr_busy` (one transaction per bank, N4/N5)
    - `source` enum: `SRC_TAP` (mem_tap), `SRC_REMOTE` (NoC), `SRC_L1` (local L1) — R2 arbiter input
- **Directory**:
  - Separate full-map tracking array (32 entries per bank, 10 bits used @ 2×2, 24 bits used @ 4×4).
  - Directory Transaction Record (DTR) per bank tracks pending operations (5 codes) and evictions (4 sub-states).
- **Virtual Channels (4 VCs per port)**:
  - VC0: `REQ` (GETS, GETM, PUTS, PUTM, DMA_WRITE)
  - VC1: `FWD` (FWD_GETS, FWD_GETM)
  - VC2: `RESP` (DATA, DATAFWD, INVACK, UNBLOCK, PUTACK, DMA_ACK)
  - VC3: `INV` (INV)
  - Flow control: 4-bit credit counter (FIFO depth = 4 flits per VC).
- **Router Microarchitecture (as specified)**:
  - 5-port module (LOCAL, N, S, E, W).
  - 4-stage pipeline: Route Compute (RC) → VC Allocation (VA) → Switch Arbitration (SA) → Switch Traversal (ST).
  - Arbitration: RESP > INV > FWD > REQ with 5-round age-escape threshold, port-granular output round-robin (derived 13-round fairness bound).
  - *Implemented form:* the landed RTL collapses this to **2 stages** with push-time `in_slot_*` metadata (Decision `D`, Part I §4); the class priority and 5-round age escape are unchanged.

## F. The DMA tile as a coherence consumer (WP §3.11)

The DMA tile is a **structural variant** of a CPU tile, not an identical tile: a core-less DMA engine with two channels, a memory-mapped register file, an L1-lite cache (2 sets × 2 ways × 64 B), a NIC and a router. It has **no L2 bank, no directory and no memory tap**. It is a consumer of coherence: the directories of the other tiles track its copies exactly as they track an ordinary cache (WP §3.11).

| Property | Value | Source |
|---|---|---|
| Mesh slot | the **16th** tile of the 4×4 (T15); 15 CPU tiles + 1 DMA tile = 15 L2 banks | WP §3.11 |
| Home code of the DMA slot | **reserved / unmapped** — a request decoding to it is a protocol error (assertion A8.4) | WP §3.6 |
| Tile-local master port | the DMA's **register** port (the DMA has no core) | WP §3.11 (no core) |
| L1-lite | 2 sets × 2 ways × 64 B, **clean only** | WP §3.11 |
| DMA read | a **GETS** — it does not invalidate the other sharers | WP §3.11 |
| DMA write | a **DMA_WRITE** serviced with GETM semantics; the directory answers `DMA_ACK` | WP §3.11 |
| Ordering | the owner's write-back reaches the bank **before** the DMA's inline data | WP §3.11 |
| Eviction | the L1-lite **releases** an evicted line (PUTS) — the directory tracks the DMA tile's copy | WP §3.11 |
| Build gate | 4×4 simulation only; no DMA tile, no DMA home code and no DMA sharer arithmetic in the committed 2×2 build | Ruling B4 |

The DMA's NoC port is fire-and-forget while the router's LOCAL port is ready/valid, so `rtl/dma/dma_mesh_tile.sv` carries a **TX shim FIFO** (depth 64) between the engine and the router; the shim preserves the packet's VC per flit (the VC is taken from the header flit).

## G. L2 bank arbitration (R2 / R3 / B9)

The L2 bank serves three request sources: memory tap (fills/write-backs), remote NoC requests, and local L1 requests. The service order is **not fixed by the specification** (WP §12 item 9); **ruling B9** (WP §13 row AK) settles it: the arbitration is **per-source FIFOs of depth 4 with round-robin selection across sources**, and the `BANK_ARB_TAP_FIRST` priority parameter is **removed**. No source is preferentially served, including the tap. The implementation is `rtl/l2/l2_ctrl.sv` (`rr_ptr` round-robin over `ARB_L1`/`ARB_REMOTE`/`ARB_TAP`).
