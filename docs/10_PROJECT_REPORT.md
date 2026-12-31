# Cache-Coherent Tiled Multicore — Project Report

> **Document Purpose**: The full engineering report of the project: what was built,
> the decisions behind it, how it was verified, what the results are, and what is still open.
> **Writing Standard**: ~80% ASD-STE100 (Simplified Technical English) — direct active voice,
> short declarative sentences, every number traceable to a source.

---

## 1. Executive summary

This project is a **cache-coherent tiled multicore fabric** written in SystemVerilog and
parameterised by mesh size: a 2×2 configuration (4 CPU tiles) for the FPGA target and a 4×4
configuration (15 CPU tiles + 1 gated DMA tile) for simulation. Each tile holds a private MESI L1
cache, a distributed L2 bank with its 32-entry directory, an intra-tile mux, a NIC, a 5-port
wormhole router, and a per-tile backing memory. The mesh is a 2D network-on-chip with
deterministic XY routing and credit-based flow control over four virtual channels. Sixteen RTL
modules are landed (see §2).

**Verification result.** The specification-package gate passes **137/137**. The directed
regression runs **31 suite-runs, all green** in the working tree (30 in a clean `git archive HEAD`
— one suite is another stream's untracked bench), with only two documented expected negative
controls failing. The mutation matrix is **20/20 killed**. Both the docs gate (47/47) and the
package gate run in **CI** on every push and pull request.

**FPGA status — reported honestly.** Synthesis now completes on the ZedBoard part
(XC7Z020, Vivado 2026.1) after one RTL restructure, but the design **does not fit**:
277,324 LUTs against a device capacity of 53,200 and a WP target of ≤ 20,000 (13.9× the
target, 5.2× the device), 344,774 registers, and **timing fails** with WNS −111.769 ns —
an achieved frequency of about 8 MHz against the 100 MHz target. BRAM (30 of 140) and
DSP (0) are within budget. The design is therefore, at this scope, a **simulation-verified
model** of a fabric sized for a larger device.

**Recommendation.** Treat the project as a **simulation deliverable** (Path C). Fitting the
XC7Z020 is a re-architecture (Path A, estimated at 4–6 weeks), not a tuning exercise. A bigger
FPGA (Path B) alone does not fix the timing: the critical path is about 12× the target period.
See §5 and §7, and `syn/fpga/SYNTHESIS_NOTES.md` for the raw evidence.

---

## 2. Architecture

### Block diagram

The full diagrams are in `white_papers/final/Diagrams/` (`LLD_2x2_mesh.md`,
`tile_datapath_lld_fixed.mmd`, `microarchitecture/`). The hierarchy, in text:

```
fpga_top (ZedBoard wrapper: clk/rst, LEDs, on-chip self-test)
└── mesh_top  (N x N mesh, TILE_ID = N*X + Y, corner tie-offs per WP 3.6)
    └── cpu_tile [N*N]           (one per tile; identical except TILE_ID)
        ├── l1_mesi_ctrl        (L1 MESI FSM + tag/data array)
        ├── intra_tile_mux      (per-source, per-VC packet-atomic mux)
        ├── home_decode         (intra-tile home decode)
        ├── dir_ctrl            (directory FSM + 32-entry array + DTR)
        ├── l2_ctrl  ── l2_bank (L2 controller owning the bank)
        ├── l2_mem_adapter      (bank <-> memory channel)
        ├── nic                 (packetiser / depacketiser, credits)
        └── router              (5-port wormhole, XY, 4 VCs)
    └── dma_mesh_tile           (4x4 only, slot T15: router + TX shim + dma_tile)
```

### Tile composition

| Module | Role | Notes |
|---|---|---|
| `l1_mesi_ctrl` | Private L1: MESI FSM, tag/data array, forward release | 4 sets × 4 ways × 64 B |
| `dir_ctrl` | Home directory: FSM, 32-entry array, DTR, the DMA service | one per tile |
| `l2_bank` | L2 data/tag storage | 8 sets × 4 ways × 64 B |
| `l2_ctrl` | L2 controller + Directory Transaction Record | owns the bank |
| `l2_mem_adapter` | Bank port ↔ memory channel, victim write-back | rd/wr collision fixed (§6) |
| `intra_tile_mux` | packet-atomic routing between 3 sources and 4 VC lanes | 36-flit FIFO per (source, VC) |
| `home_decode` | decides local vs remote for a request | the mux's only routing input |
| `nic` | flit packetisation, per-VC credits, RX reassembly | |
| `router` | 5-port wormhole, 4-stage RC/VA/SA/ST | XY = X first, then Y |
| `mem_tap` | behavioural backing store | **simulation only** |
| `fpga_mem` | BRAM-backed per-tile memory | the FPGA build |
| `mesh_top` | N×N mesh, TILE_ID, tie-offs | 2×2 and 4×4 |
| `dma_tile` | DMA engine + register file + L1-lite | gated, 4×4 only |
| `dma_mesh_tile` | the DMA as a mesh slot | gated, 4×4 only |
| `fpga_top` | ZedBoard wrapper | 2×2 build |
| `tile_pkg` | all widths, enums, helpers | frozen |

### Memory hierarchy

- **L1 (private)**: 4 sets × 4 ways × 64 B = 1 KB per tile; write-back, write-allocate;
  tree-PLRU.
- **L2 (distributed)**: 8 sets × 4 ways × 64 B = 2 KB per CPU tile (8 KB total at 2×2, 30 KB
  at 4×4 with 15 banks). Per-line word `{valid, address tag, dirty}`: 23 bits at 2×2,
  21 bits at 4×4 (WP §3.6).
- **Directory**: 32 entries per bank; packed 32-bit word `[pad | Valid | Sharers | Owner | State]`
  (10 bits used at 2×2, 24 at 4×4) plus the resident line address as the tag.
- **Address decomposition** (WP §3.6): offset `[5:0]`, L1 set `[7:6]`, L2 set `[10:8]`,
  home `[12:11]` (2×2) / `[14:11]` (4×4).
- **Backing memory**: `mem_tap` (simulation) or `fpga_mem` (FPGA), behind the same channel.

### Protocol

Directory-based MESI. Four stable L1 states (I/S/E/M) plus five transient states; four stable
directory states (I/S/E/M) plus four transient states (MEM_WAIT, FWD_WAIT, INV_WAIT, EVICT).
Four virtual channels per port, assigned by the message class at the source and **never
altered by a router** (invariant I2/I6): VC0 REQ, VC1 FWD, VC2 RESP, VC3 INV. Flow control is
credit-based (4-bit counters, FIFO depth 4). The directory receive path is per-VC and pops by
class priority RESP > INV > FWD > REQ (ruling B7).

### Mesh topology

2D mesh, `TILE_ID = N·X + Y` (X west→east, Y south→north), N port = +Y, S = −Y, E = +X,
W = −X. Corner tie-offs follow WP §3.6 exactly (2×2: T0:N,E / T1:S,E / T2:N,W / T3:S,W;
4×4: T0:N,E / T3:S,E / T12:N,W / T15:S,W, edges tied as the coordinate rule requires). The DMA
tile is the 16th slot (T15) of the 4×4.

Specification sources: WP §3.2 (tile), §3.5 (NoC), §3.6 (addressing and mesh), §3.8 (flits),
§3.11 (DMA). This report cites them and does not re-derive them.

---

## 3. Design decisions

One entry per ruling; the full records are in `docs/01_DECISION_LOG.md` and WP §13.

- **B1 — Age escape 5 rounds, port-granular arbiter.** Class priority alone starves the REQ
  class under sustained higher-class load. The age escape at 5 rounds, combined with a
  port-granular (not VC-granular) output round-robin, bounds service at 5 + 3 + 5 = 13 rounds.
  The threshold is 5, not 8: the tighter value is proven sufficient. Consequence: every router
  carries the age counters and the escape path.
- **B2 — Conflict eviction is not deferred.** A full-set miss releases its victim on VC0
  *before* the miss request leaves the tile. Since both messages use VC0, per-VC FIFO order
  preserves release-before-miss and no second transient or MSHR is needed. Consequence: the L1
  FSM keeps a victim sub-state inside the miss transient.
- **B5 — A2.2 split into two clauses.** A2.2a (no missing sharer bits) is strict; A2.2b allows
  an extra bit only while that tile's release is in flight, bounded by T = 64. Reason: a
  per-cycle equality over messages crossing VCs encodes a delivery assumption the hardware
  does not guarantee. No RTL change.
- **B6 — Same-line INV aborts an outstanding miss.** The L1 invalidates, answers INVACK
  immediately and re-issues; deferral would deadlock the one-outstanding-transaction directory.
  Lemma L1 was restated to "no same-line message is serviced". Consequence: the harness needs
  `env_unblk_installed` (see §4).
- **B7 — The directory receive path is per-VC.** A single arrival-ordered mailbox let a queued
  GETM head-of-line block the INVACK that had to complete a transient. Four per-VC queues with
  class-priority arbitration fix it. Consequence: the RX mailbox of `dir_ctrl` is 4 queues.
- **B8 — Re-issue is FIFO.** A re-issued request enters at the *back* of the line's VC0 queue,
  so the oldest pending request is never invalidated by a concurrent upgrade; each round
  retires at least one request. No backoff or ticket needed. RTL status: the accept path only,
  so the re-issue ordering is not exercised in RTL (a documented open item).
- **B9 — Bank arbitration is round-robin.** Per-source FIFOs of depth 4 with round-robin
  selection; the `BANK_ARB_TAP_FIRST` priority parameter was removed because it starved CPU
  requests under tap load. Consequence: `l2_ctrl` carries the `rr_ptr`.
- **B10 / D1 / D3.** `Valid` stays 1 in `DIR_I` after an owner PUTM (the line remains resident;
  it clears only on the eviction path) and the A2.4/A2.7 wording and the 5-round age threshold
  were recorded accordingly in the ledger.

**The Phase D rework (dir_ctrl unfreeze #1).** A stale UNBLOCK was enqueued into VC_RESP and
never popped, blocking every other VC. The first attempt (an unconditional pop in every state)
was unauthorised and broke 11 suites; it was reverted. The ruling's option (a) landed instead:
a stale UNBLOCK is **dropped on arrival** and never enters the mailbox. This was an explicit
supervisor-authorised unfreeze of `dir_ctrl.sv` (hash bumped in the same commit).

**Phase F1: the DMA_WRITE service (dir_ctrl unfreeze #2).** The directory serves a DMA_WRITE
exactly as it serves a GETM (`POP_DMA`), with no new port and no new state, and answers
`DMA_ACK`; on a FWD_WAIT the owner's write-back reaches the bank *before* the DMA's inline data.
The DMA's read is a GETS through its own L1-lite (clean only), and the L1-lite releases evicted
lines. Another explicitly authorised unfreeze.

**The synthesis round's RTL fixes.** `ram_style` attributes were added to the two arrays that
have a registered read (`l2_bank.way_data`, `fpga_mem.mem`). Synthesis then failed on
`fpga_mem`, whose read register lived in an async-reset block; the read register was moved out
of the reset block (the valid bit stays reset). `fpga_mem.sv` is not frozen, so no unfreeze was
needed. No other RTL changed.

**Rejected alternatives.** (1) An unconditional directory pop for the stale UNBLOCK (silent
data consumption; measured: 11 suites broke). (2) Routing PUTS on VC1 or adding PUTACK to
S-state evictions for B5 (breaks the VC = class invariant; adds a round trip). (3) Porting the
big cache arrays into LUTRAM to save BRAM (they are already flops/BRAM; the LUT cost is the
logic, not the arrays). (4) The mesh_top port-list refactor (deferred until the FPGA path is
decided).

---

## 4. Verification methodology

**Directed suites (31 suite-runs).** Every new RTL step was test-first: a red-first suite was
committed against the pre-step RTL and failed, then the implementation turned it green. The
suites live under `tb_rtl_evidence/`, `tb/directed/`, `tb/smoke/` and `tb_self_test/`. The two
`f1_forward` failures are documented **expected negative controls** (the bench asserts that a
mutated RTL is detected), not defects.

**Mutation matrix (20/20 killed).** Four RTL variants × five tests (baseline, the two negative
controls, the upgrade race and the VC0 FIFO-order case) = 20 expected outcomes; all 20 match.
This is the proof that the tests are not vacuous: each mutant is killed by a specific test.

**Formal.** The SVA harness (`tb_rtl_evidence/sby_k64/`) binds the WP §5.2 assertion set to
`l1_mesi_ctrl` + `dir_ctrl`. The last executed run has **36 `$check` cells (32 asserts + 4
assumes)**; the declared set after step 5.2 is **38 (33 asserts + 5 assumes)**. The historical
K=128 run **failed** on `a2_2` at step 48; the root cause was a harness assumption gap (the
environment could drive UNBLOCK from a mid-miss tile), which B6's `env_unblk_installed`
assumption addresses. The pre-B6 run is preserved in `formal_history/sby_k128_2026-11-06_pre_B6/`
with an explanation. **The re-run is deferred to the college machine** (no `sby`/`yosys`/
`boolector` on this host), so no current formal verdict is claimed.

**Independent verification.** A separate verification stream wrote its own benches in
`tb_verification/` (not part of this package). Its results against this RTL: the F1 DMA bench
4/4 and the F2 mesh bench 5/5. The F2 bench wires 16 real `router` instances itself, so it
validates the router's XY routing and the topology wiring, **not** the `mesh_top` wrapper.
It was not re-run in this round.

**CI.** `.github/workflows/ci.yml` runs the package gate, the docs gate and both lint passes on
every push and pull request (Ubuntu runner, pinned Verilator 5.054 and Icarus 13.0). The cocotb
suites are deliberately not in CI (they need the pinned toolchain and take long).

**The specification-package gate (137 checks).** `scripts/verify_patch_set.py` checks the white
paper, the HLDs, the spec sheet, the diagrams and the work breakdown against each other: every
invariant, ruling, ledger row and count. The S2a/S2b checks read the committed `.md` diagram
sources (not a derived HTML), so the gate cannot pass on a stale render. The docs gate
(`scripts/check_docs.py`, 47 checks) checks the ten-file documentation suite.

---

## 5. Results

### Verification

| Item | Result |
|---|---|
| Specification-package gate | **PASS 137/137** (working tree and clean archive) |
| Directed suite-runs | **31 green** (plus 2 documented expected negative controls) |
| Mutation matrix | **20/20 killed** |
| Docs gate | **PASS 47/47** |
| Lint | 52/52 (Verilator set) + 58/58 (full canonical set) + 50/50 + 25/25 (standalone module passes) |
| FROZEN manifest | 3/3 OK |
| CI | green on every pushed branch; e.g. [run 47895145002](https://github.com/dkolhe21/cdac_project/actions/runs/47895145002) |

### Synthesis (XC7Z020, Vivado 2026.1, `fpga_top`, 2×2, 100 MHz)

| Resource | Used | Available | WP target | Status |
|---|---|---|---|---|
| CLB LUTs | 277,324 | 53,200 | ≤ 20,000 | **FAIL** (13.9× the target, 5.2× the device) |
| CLB Registers | 344,774 | 106,400 | — | **FAIL** (3.2× the device) |
| BRAM Tiles | 30 | 140 | ≤ 48 | PASS |
| DSPs | 0 | 220 | 0 | PASS |
| WNS | −111.769 ns | ≥ 0 | ≥ 0 | **FAIL** (~8 MHz) |
| TNS | −1,550,304 ns | 0 | 0 | **FAIL** |
| Failing endpoints | 237,176 | 0 | 0 | **FAIL** |

Per-module LUT breakdown (sums over the four tiles):

| Module | LUTs | Share | FFs |
|---|---|---|---|
| `dir_ctrl` | 85,043 | 30.7 % | 57,852 |
| `intra_tile_mux` | 53,721 | 19.4 % | 104,490 |
| `l1_mesi_ctrl` | 45,257 | 16.3 % | 13,555 |
| `l2_ctrl` (+ bank) | 38,663 | 13.9 % | 90,170 |
| `router` | 35,786 | 12.9 % | 36,440 |
| `l2_mem_adapter` | 12,365 | 4.5 % | 30,315 |
| `nic` | 3,328 | 1.2 % | 6,512 |
| `fpga_mem` | 1,296 | 0.5 % | 1,028 (30 BRAM) |

**Interpretation.** No single-module fix exists: even removing the largest module
(`dir_ctrl`, 85 k) leaves 192 k LUTs, still 9.6× the target and 3.6× the device. The overflow is
architectural: buffering and wide datapaths sized for a larger device. The report also shows
`LUTRAMs = 0` and `SRLs = 0` — no array went to distributed RAM and no FIFO to shift registers.

**What is NOT a valid fix.**
- *Synthesis attributes*: they are already added; the arrays infer correctly. The LUTs are
  logic, not memory mapping.
- *A bigger FPGA alone*: WNS −111.8 ns means the critical path is ~12× the target period.
  Even the largest Zynq-7000 (XC7Z100, 277 k LUTs) would have zero LUT headroom, and the
  timing failure is a pipelining problem, not a capacity problem.
- *A different part package*: the board XDC pin LOCs only exist on CLG484; `clg400` in WP §6.1
  is an erratum (§7).

---

## 6. The 10-phase narrative

| Phase | What happened |
|---|---|
| **A — Inventory** | The repo was surveyed: 42 paths categorised, the frozen RTL identified, the branches mapped. |
| **B — Docs stream** | Six commits reconciled the specification package with the gate: S2a/S2b read `.md` sources, ledger rows AM/AN added, stale renders removed, the slice count matched. |
| **C — College-formal** | The `college-formal` branch was reconciled with `main` and **kept separate** by the supervisor's ruling (no merge, no cherry-pick). It is now stale relative to the D and F1 unfreezes. |
| **D — Stale UNBLOCK** | The wart was fixed by drop-on-arrival (unfreeze #1). The first attempt was unauthorised and broke 11 suites; it was reverted and redone per the ruling. The bench itself had to be fixed first — it never exercised the wart. |
| **E — Vivado** | Deferred: no Vivado on the host at that time. No bitstream, no board bring-up. |
| **F1 — DMA_WRITE coherence** | The directory's DMA service (as a GETM, `DMA_ACK`, bank-first ordering), the DMA L1-lite and release (unfreeze #2). Red-first 0/4, then 5/5. |
| **F2 — 4×4 mesh** | `mesh_top` generalised to the coordinate rule; the DMA as the 16th slot; `dma_mesh_tile`. Red-first 0/5, then 5/5 after **three bench expectations were corrected** (a hop is named by its receiver; XY is X first; a DMA read is a GETS). |
| **G — Final acceptance** | The full regression, the five lint passes, FROZEN, the gate in both trees, the synthesis elaborations, and the final report; then the docs-hygiene branch (README, LICENSE, `formal_history/`, duplicates) and the three review fixes below. |
| **Synthesis round** | Vivado 2026.1 was found on the host. The fpga_mem BRAM fix landed; the design synthesizes but is 5× the device and fails timing. Documented, not fixed. |
| **This docs round** | The full report, the README status, the synthesis notes' path recommendation and the problem-log entry. |

**Review-driven fixes along the way.** (1) The `l2_mem_adapter` read/write collision: a
writeback overlapping a fill read drove both channels; the write was gated by `!mem_rd` and the
busy bit with it (red-first cocotb reproducer, 10/10). (2) The verifier's `_CHECKS_BEYOND_QUOTE`
masking: a hardcoded −3 made J1/J2 compare a stale 134 to a computed 134; the subtraction was
removed and the docs quote 137. (3) The duplicate scripts (`build_diagrams_html_v2.py`,
`verify_patch_set_v2.py`) were removed.

---

## 7. Limitations and future work

- **FPGA fit**: 13.9× over the LUT target. Either re-architect (Path A, an estimated 4–6 weeks:
  FIFO depth 36→8, VCs 4→2, possibly a narrower bus, then re-baseline every suite and re-prove
  the deadlock lemmas) or ship as a simulation deliverable (Path C).
- **Timing**: WNS −111.8 ns at 100 MHz. Any FPGA path needs pipelining, which is a
  re-architecture, not a pin or attribute change.
- **Formal**: the K=64 re-run is deferred to the college machine. The `college-formal` branch is
  stale (its `dir_ctrl.sv` predates the Phase D and F1 unfreezes) and must be rebased first.
- **Interface refactor**: the large `mesh_top` port list is real debt; deferred until the FPGA
  path is decided.
- **Board bring-up**: needs a physical ZedBoard. Simulation verification is not hardware
  verification.
- **Known WP errata** (flagged, not edited): §6.1 states the part as `xc7z020clg400-1` while the
  ZedBoard is `xc7z020clg484-1` (the board XDC pin LOCs only exist on CLG484), and the
  "LUT ≤ 20,000" budget is not achieved at the current scope (§5).

---

## 8. Appendices

### A — Evidence index

| What | Where |
|---|---|
| Full verification log | `audit/REPORT.md` (branch `chore/audit-folder`; root `REPORT.md` before it) |
| Questions and rulings | `audit/QUESTIONS.md` |
| Directed suites | `tb_rtl_evidence/directed_*`, `tb/directed`, `tb/smoke`, `tb_self_test/l1_dir` |
| Formal harness and history | `tb_rtl_evidence/sby_k64/`, `formal_history/` |
| Synthesis script, reports, notes | `syn/fpga/synth.tcl`, `syn/fpga/reports/`, `syn/fpga/SYNTHESIS_NOTES.md` |
| CI runs | https://github.com/dkolhe21/cdac_project/actions |
| Specification package | `white_papers/final/` |

### B — Commit hashes (the key commits)

| Phase | Commit(s) |
|---|---|
| B docs stream | `6d0e75a`, `9649008`, `424861e`, `e5ae7fa`, `1a155f0`, `62f64cc` |
| D stale-UNBLOCK | `3e60bae` (rework), `03b1529` (bench fix), `5679870` (revert of the unauthorised attempt) |
| F1 DMA_WRITE | `05b083a` (RTL), `a1418c0` (report) |
| F2 4×4 mesh | `048a84f` (red-first suite), `48d741c` (RTL) |
| G final acceptance | `6319982` |
| Docs-hygiene branch | `9ee42c2`, `a7de279`, `50cb839`, `a7050b2`, `89fa72a` |
| Review fixes | `e81c9c4` (adapter), `34d4f45` (verifier), `027ae8d`+`726b2e3`+`c38e7fe`+`cc7d271` (CI) |
| Merges into main | `0f985ec`, `5e10b9b` |
| Synthesis round | `ca36598` (attributes), `f5f8039` (synth.tcl), `450d3fc` (fpga_mem BRAM fix), `f5a8bf7` (diagnosis), `0c849ed` (reports) |
| Audit folder | `56bc529` |

### C — Glossary

| Term | Meaning |
|---|---|
| MESI | The four stable cache states: Modified, Exclusive, Shared, Invalid |
| VC | Virtual channel — an independent buffer/lane per message class |
| NoC | Network on chip |
| BRAM | Block RAM, the FPGA's dedicated memory blocks |
| LUT | Look-up table, the FPGA's basic logic element |
| WNS | Worst Negative Slack — the worst setup-timing margin; negative means the design misses the clock period |
| TNS | Total Negative Slack — the sum of all setup violations |
| WHS | Worst Hold Slack |
| BMC | Bounded model checking (a formal method) |
| DTR | Directory Transaction Record — the directory's pending-operation register |
| Red-first | The test is written and shown failing before the RTL is implemented |
