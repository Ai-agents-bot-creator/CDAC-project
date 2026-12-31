# Project repo location

The repository is self-contained: all paths below are relative to the repository root, which is
the parent of this `docs/` directory. The absolute root differs per machine and checkout.

| Item | Path |
|---|---|
| Repository root | the directory containing `rtl/`, `tb/`, `docs/` and `white_papers/` |
| Spec package | `white_papers/final/` — `FINAL_whitepaper_v3.0.md`, `SPEC_SHEET.md`, `SLICE_16_1.md`, `WORK_BREAKDOWN_16.md` |
| Working RTL | `rtl/` |
| Frozen RTL manifest | `rtl/FROZEN.md5` (MD5; accident detection, not tamper resistance) |
| Formal evidence | `tb_rtl_evidence/` (the live `sby_k64/` harness, directed suites) and `formal_history/` (pre-B6 runs) |
| Docs suite (gated) | `docs/` |
| FPGA constraints | `syn/fpga/` |

## Gates

Run from the repository root:

- docs checker: `python scripts/check_docs.py --docs docs --wp white_papers/final/FINAL_whitepaper_v3.0.md --build-order docs/BUILD_ORDER.csv` → 47/47
- package gate: `python scripts/verify_patch_set.py` → 137 checks, 0 failures. (The J1/J2 self-consistency messages printed a legacy "134" until commit 34d4f45 removed the hardcoded subtraction; they now compare the quoted 137 to the count actually run.)

## Historical locations

These locations were used on earlier machines and are no longer authoritative. They are recorded
for provenance only; files are not guaranteed to exist there. Absolute paths differ per machine
and checkout, so none is recorded here.

- Repository root: the checkout this docs suite lives in (the parent of `docs/`).
- Clean-room verification copy: an external checkout of the clean-room verification stream (not part of this repository).
- Pristine pre-B5 baseline (sha256 `6816243d78ef9165`): `white_papers/final/FINAL_whitepaper_v3.0.md` in that external copy.
