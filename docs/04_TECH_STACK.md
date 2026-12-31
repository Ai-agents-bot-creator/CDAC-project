# 04 — Tech Stack & Dependencies

> **Document Purpose**: Authoritative inventory of development languages, synthesis toolchains, formal solvers, simulation engines, licenses, and version-pinning rationales for the project.
> **Writing Standard**: Formatted with explicit adherence to ~80% ASD-STE100 (Simplified Technical English) language standards — concise tabular taxonomy, technical accuracy, and clear active descriptions.

## Toolchain inventory

| Layer | Tool | Version | Purpose |
|---|---|---|---|
| Design language | SystemVerilog (IEEE 1800-2012) | SV-2012 | Used for all synthesizable RTL (`rtl/`, `single_tile/rtl/`) and formal/SV testbenches; **not** used for host software or golden-model UI (`src/`). |
| Simulation (Primary) | Verilator | `5.006` (`Debian 5.006-3`) | Used for `--binary --timing --public-flat-rw` execution of `tb_independent` (`10/10` seeds), 7 unit TBs, `tb_mesh_2x2`, `tb_fpga_top`, `tb_single_tile`, and `tb_single_tile_top`; **not** used for post-route Xilinx UNISIM timing simulation (`vivado_sim`). |
| Simulation (Legacy) | Icarus Verilog (`iverilog` / `vvp`) | `11.0` | Retained in `Makefile` for workstation Icarus >= 12/13 setups; **not** used for CI in this container because Icarus `11.0` lacks SV-2012 unpacked array / `void'()` / package elaboration support. |
| Simulation (Python) | `cocotb` | Offline (`tb/cocotb/`) | Used for coroutine-based `test_mesh_2x2.py`, `test_fpga_top.py`, and `test_single_tile_cocotb.py` against `ref_model.py`; **not** pre-installed in this container. |
| Lint / CDC / Static Audit | Verilator `--lint-only -Wall` + `scripts/sv_audit.py` | Verilator `5.006` + Python `3` | Used to enforce zero `-Wall` / `UNOPTFLAT` / `UNUSEDSIGNAL` warnings and structural BRAM/LUTRAM/XDC/port invariants across all 32 RTL + 5 formal files; **not** a physical STA sign-off tool. |
| Formal | Yosys + `yosys-smtbmc` + `z3` (in-container) / SymbiYosys (`sby`, local) | Yosys `0.23`, Z3 `4.8.12` (local `sby` + YosysHQ `>= 0.36`) | Yosys + Z3 proves `reset_sync.sv` BMC/k-induction directly in-container, while Verilator `-Wall -DFORMAL` validates all 5 formal harnesses; full-mesh `formal/mesh_2x2.sby` & `single_tile.sby` require local `sby` + YosysHQ (`>= 0.36`) supporting SV-2012 `import tile_pkg::*` and are **not** run on Yosys `0.23`. |
| Coverage | `tb_independent` phase bitmask + formal `cover` | `MODE=255` (`8` phases) | Used for directed corner cases, multi-seed randomized fault sweeps, and SVA `cover` reachability witnesses; **not** a commercial UCDB functional coverage aggregator. |
| Synthesis / P&R | AMD/Xilinx Vivado Design Suite | `v.2024.2` / `2026.1` (offline workstation) | Used via `syn/fpga/vivado_synth.tcl` for XC7Z020 `synth_design`, `opt_design`, `place_design`, `phys_opt_design`, `route_design`, STA, DRC, and `.bit` generation; **not** installed inside this Linux container. |
| FPGA programming | Vivado Hardware Manager (`write_bitstream` `.bit`) | `v.2024.2` / `2026.1` | Used to program ZedBoard (`xc7z020clg484-1`) over JTAG USB; **not** used in simulation (`tb_fpga_top` & `tb_reset_leds` verify board LED/reset behavior). |
| Reference model & UI | TypeScript (`tsx` + `node:test`) + React/Vite | `tsx` + Node `node:test` (`14/14` passing) | Used for `src/simulation/noc2x2.ts` deterministic cycle-accurate golden model tests and interactive browser NoC workbench; **not** mapped to FPGA hardware. |
| Doc gate | `hw-design-docs/scripts/check_docs.py` | Python `3` | Used to verify presence, skeletons, table alignment, problem-log chains, placeholder hygiene, and cross-links across `docs/`; **not** a replacement for engineering sign-off. |

## Licensing, rationale, and pin policy

| Tool / Dependency | Version / Target | Purpose / Scope | License | Why Chosen |
|---|---|---|---|---|
| **SystemVerilog** | IEEE 1800-2017 | RTL implementation and assertions (SVA) | Open Standard | Synthesis & verification standard |
| **Vivado** | 2026.1 | FPGA synthesis, implementation, timing closure | Proprietary (AMD Xilinx) | Targets ZedBoard XC7Z020 @ 100 MHz |
| **SymbiYosys (sby)** | Latest / Pinned | Formal verification (BMC K=64, k-induction k=16) | ISC License | Open-source formal model checking |
| **cocotb** | **2.1.0 (pinned)** | Python simulation harness; co-sim with iverilog | BSD | Proven with tb/smoke/ |
| **pyuvm** | Python 3.14 | Constrained-random & transaction reference model | Apache-2.0 | TLM reference verification |
| **Icarus Verilog** | **13.0 (stable, v13_0)** | Simulation backend for cocotb | GPL | Fast local simulation |
| **Verilator** | Present, not used | Linting only (`verilator --lint-only`) | LGPL | Not used for cocotb sim |

> **Pin notice**: cocotb is pinned to 2.1.0; iverilog to 13.0. Do not upgrade without re-running `tb/smoke/` and confirming green.
