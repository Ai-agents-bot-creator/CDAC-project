# 05 — Data Safety & IP Boundaries

> **Document Purpose**: Security and intellectual property protocol defining confidentiality boundaries, licensing compliance, third-party library rules, and sensitive data protection.
> **Writing Standard**: Formatted with explicit adherence to ~80% ASD-STE100 (Simplified Technical English) language standards — imperative procedural statements, clear prohibitions, and unambiguous legal/technical terms.

## Proprietary IP & Confidentiality
- **Source of Truth**: Based on academic reference specifications, custom SystemVerilog RTL, and formal assertions.
- **Third-Party IP**: No closed-source, encrypted, or NDA-encumbered IP macros are included.
- **Project-authored RTL & verification collateral:** All SystemVerilog modules under `rtl/`, `single_tile/rtl/`, `formal/`, `single_tile/formal/`, `tb/`, and the TypeScript golden model (`src/`) derive from the `cdac_project` (`fix/functional-correctness` -> `v2`) codebase and contain no encrypted or restricted commercial third-party soft-IP cores.
- **Vendor primitives:** `rtl/mesh/fpga_top.sv` and `single_tile/rtl/single_tile_top.sv` instantiate AMD/Xilinx `MMCME2_BASE` and `BUFG` primitives strictly inside `` `ifdef SYNTHESIS `` guards; simulation uses pure SystemVerilog behavioral dividers so open-source tools (Verilator, Yosys, Icarus) do not redistribute or compile proprietary Xilinx UNISIM sources.
- **Constraints scope:** `syn/fpga/zedboard_board.xdc` and `syn/fpga/design.xdc` contain only board pin assignments (`Y9`, `P16`, `T22/T21/U22/U21`) and standard SDC timing declarations.
- **Target Libraries**:
  - FPGA: AMD Xilinx 7-Series / Zynq-7000 primitive libraries (RAMB36E1, LUT, FF).
  - ASIC (Future Scope): Open-source Skywater 130nm (`sky130_fd_sd_hd`).

## Environment & Secrets Management
- No local hardcoded absolute secrets, credentials, or private keys shall be committed into git.
- Build and simulation logs with machine-specific telemetry must remain out of release branches.
- **Zero credentials in version control:** No API keys, OAuth client secrets, private SSH/signing keys, Vivado license files (`.lic`), FlexLM host IDs, or personal workstation passwords may ever be committed anywhere inside `cdac_project_fix_v2/`.
- **Runtime configuration:** Any environment secrets required by host tooling or preview servers must be supplied outside git via container/host environment variables and never embedded in RTL, Tcl, XDC, or Markdown documentation.

## Licensing
- Project codebase and custom verification environment licensed under Apache-2.0. The license text is in `LICENSE` at the repository root.

## Personal and licence data
- **Board & vendor material:** Reference board pinout metadata (`Avnet ZedBoard XC7Z020-CLG484-1`) is limited to publicly documented package pins and `LVCMOS33`/`LVCMOS18` I/O standards (`zedboard_board.xdc`). No licensed Xilinx IP catalog `.xci` blobs or `.lic` serials are checked in.
- **Report logs & user paths:** Uploaded Vivado build reports in `public/assets/aistudio/` or `temp_vivado/` are read-only historical reference artifacts; newly generated reports must avoid embedding personal usernames, machine serial numbers, or credential tokens.

## Repository hygiene
- **Tracked sources:** `rtl/`, `single_tile/rtl/`, `formal/`, `single_tile/formal/`, `tb/`, `syn/`, `scripts/`, `src/`, `docs/`, and `hw-design-docs/`.
- **Generated artifacts cleaned before commit:** Verilator C++ object trees (`sim_build*`, `sim_build_verilator_*`), Icarus `.vvp` binaries, Vivado checkpoints/bitstreams (`build_zedboard/`, `build_zedboard_1x1/`, `*.jou`, `*.log`), SymbiYosys scratch directories (`formal/mesh_2x2_*`, `single_tile/formal/single_tile_*`), and `cocotb` `sim_build`/`results.xml` must be removed via `make clean`, `make -C tb/independent clean`, and `make -C single_tile clean`.
- **Structural gate:** `python3 scripts/sv_audit.py` and `python3 hw-design-docs/scripts/check_docs.py --docs docs` must pass with exit code `0` before handoff.
