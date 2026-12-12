<div align="center">

# ZedBoard 2x2 Cache-Coherent NoC

**FPGA-Optimized 2x2 MESI Cache-Coherent Multicore 2D Mesh Network-on-Chip**

[![Live Demo](https://img.shields.io/badge/GitHub%20Pages-Live%20Workbench-2ea44f?style=for-the-badge&logo=github)](https://ai-agents-bot-creator.github.io/CDAC-project/)
[![Target FPGA](https://img.shields.io/badge/Target-ZedBoard%20XC7Z020-blue?style=for-the-badge&logo=xilinx)](syn/fpga/zedboard_board.xdc)
[![Protocol](https://img.shields.io/badge/Coherence-MESI%20Directory-purple?style=for-the-badge)](rtl/directory/dir_ctrl.sv)
[![Topology](https://img.shields.io/badge/Topology-2x2%202D%20Mesh%20XY-orange?style=for-the-badge)](rtl/mesh/mesh_top.sv)

[**Open Interactive Workbench**](https://ai-agents-bot-creator.github.io/CDAC-project/)

</div>

---

## Overview

This repository contains the **RTL design, FPGA synthesis constraints, verification testbenches, and interactive cycle-accurate workbench** for a **2x2 MESI cache-coherent multicore 2D mesh NoC** targeting the **Xilinx ZedBoard (XC7Z020-CLG484-1)**.

The project combines:
- **SystemVerilog RTL** for a 4-tile (2x2) 2D mesh with XY wormhole routing, L1 MESI controllers, banked L2 cache, and distributed directory coherence.
- **FPGA Implementation & Timing Constraints** for Vivado and Yosys synthesis on ZedBoard.
- **Verification Suite** with SystemVerilog testbenches, Cocotb Python reference-model tests, and single-tile formal properties (SymbiYosys).
- **Interactive Web Workbench** (deployed on GitHub Pages) to explore the HLD block architecture, LLD packet tracer, memory map, RTL audit, and live 2x2 NoC simulation.

---

## Architecture Highlights

| Component | Description | Source |
| :--- | :--- | :--- |
| **Mesh Top** | 2x2 2D mesh interconnect with XY-routed 5-port routers | [`rtl/mesh/mesh_top.sv`](rtl/mesh/mesh_top.sv) |
| **FPGA Top** | ZedBoard wrapper with reset synchronizer and BRAM memory | [`rtl/mesh/fpga_top.sv`](rtl/mesh/fpga_top.sv) |
| **CPU Tile** | Core processor, L1 MESI cache, NIC, and intra-tile mux | [`rtl/tile/cpu_tile.sv`](rtl/tile/cpu_tile.sv) |
| **L1 Coherence** | 4-state MESI cache controller | [`rtl/l1/l1_mesi_ctrl.sv`](rtl/l1/l1_mesi_ctrl.sv) |
| **Directory** | Distributed coherence directory controller | [`rtl/directory/dir_ctrl.sv`](rtl/directory/dir_ctrl.sv) |
| **L2 Cache** | Banked L2 cache controller and memory adapter | [`rtl/l2/l2_ctrl.sv`](rtl/l2/l2_ctrl.sv) |
| **Router** | 5-port wormhole router with XY routing | [`rtl/router/router.sv`](rtl/router/router.sv) |

---

## Repository Structure

```text
├── rtl/                    # 2x2 Mesh SystemVerilog RTL (core, l1, l2, directory, router, nic, tile, mesh)
├── single_tile/            # Standalone single-tile RTL, synthesis, and testbenches
├── tb/                     # Verification testbenches
│   ├── sv/                 # SystemVerilog testbenches (tb_mesh_2x2.sv, tb_fpga_top.sv)
│   └── cocotb/             # Cocotb Python tests and reference model
├── syn/fpga/               # ZedBoard XC7Z020 XDC constraints, Vivado & Yosys synthesis scripts
├── docs/                   # Architecture comparisons, optimization & verification reports
├── scripts/                # RTL audit utilities (sv_audit.py)
├── src/                    # Interactive cycle-accurate NoC workbench (React + TypeScript + Vite)
├── public/                 # Static HTML reports & optimization journey assets
└── Makefile                # RTL simulation & verification targets
```

---

## Verification & Synthesis

- **RTL Audit:** Run `python scripts/sv_audit.py` to inspect SystemVerilog module structure and lint checks.
- **Simulation:** Use the root [`Makefile`](Makefile) or `tb/cocotb/Makefile` with Icarus Verilog / Verilator / Vivado XSim.
- **FPGA Synthesis:** Use [`syn/fpga/vivado_synth.tcl`](syn/fpga/vivado_synth.tcl) for Vivado or [`syn/fpga/yosys_synth.ys`](syn/fpga/yosys_synth.ys) for Yosys targeting `XC7Z020`.

---

## Documentation & Reports

- [Existing vs Proposed Architecture](docs/existing_vs_proposed.md)
- [Optimization Evolution Report](docs/results/optimization_evolution_report.md)
- [Resource Optimization Report](docs/results/resource_optimization_report.md)
- [Verification Outputs](docs/results/verification_outputs.md)
