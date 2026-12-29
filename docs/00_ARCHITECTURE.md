# 00 — Architecture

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
