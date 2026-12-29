@echo off
setlocal enabledelayedexpansion
REM scripts/run_questa_cov.bat
REM Turnkey Windows cmd QuestaSim 2024.1 multi-TB coverage flow for cdac_project_fix_v2.
REM Automatically cds into cdac_project_fix_v2\, wraps noc_func_cov bind in a module so
REM QuestaSim always elaborates it, runs all 12 simulation targets, checks
REM A_INVACK/PASSED/FAILED/FATAL across every log, saves all diagnostics to
REM cov_reports\run_summary.log, keeps the window open with pause, and writes SEPARATE
REM raw (covhtml_raw) and waived (covhtml_final) reports.
REM
REM Usage: Double-click or run from anywhere:
REM   cdac_project_fix_v2\scripts\run_questa_cov.bat

cd /d "%~dp0.."
echo === Working dir: %CD% ===

if not exist ucdb mkdir ucdb
if not exist cov_reports mkdir cov_reports
if exist ucdb\*.ucdb del /q ucdb\*.ucdb
if exist cov_reports\vcover_cmds.log del /q cov_reports\vcover_cmds.log
if exist cov_reports\run_summary.log del /q cov_reports\run_summary.log
if exist covhtml_raw rmdir /s /q covhtml_raw
if exist covhtml_final rmdir /s /q covhtml_final
if exist work_cov rmdir /s /q work_cov
vlib work_cov || goto :fail

echo === [1/5] Compiling 2x2 RTL (-cover bcesft) ===
vlog -sv -work work_cov -svinputport=compat -cover bcesft ^
  rtl/pkg/tile_pkg.sv ^
  rtl/prim/reset_sync.sv ^
  rtl/core/core_proc.sv ^
  rtl/l1/l1_mesi_ctrl.sv ^
  rtl/l2/l2_bank.sv ^
  rtl/l2/l2_ctrl.sv ^
  rtl/l2/l2_mem_adapter.sv ^
  rtl/directory/dir_ctrl.sv ^
  rtl/nic/nic.sv ^
  rtl/router/router.sv ^
  rtl/tile/home_decode.sv ^
  rtl/tile/intra_tile_mux.sv ^
  rtl/tile/cpu_tile.sv ^
  rtl/mesh/fpga_mem.sv ^
  rtl/mesh/mesh_top.sv ^
  rtl/mesh/fpga_top.sv > cov_reports\compile_rtl.log 2>&1 || goto :fail_rtl

echo === [2/5] Compiling noc_func_cov bind wrapper and all 11 SV testbenches ===
> cov_reports\noc_func_cov_bind.sv echo module noc_func_cov_bind_top;
>> cov_reports\noc_func_cov_bind.sv echo   bind mesh_top noc_func_cov u_noc_func_cov (.*);
>> cov_reports\noc_func_cov_bind.sv echo endmodule
vlog -sv -work work_cov -svinputport=compat tb/sv/noc_func_cov.sv cov_reports\noc_func_cov_bind.sv > cov_reports\compile_fcov.log 2>&1 || goto :fail_fcov

vlog -sv -work work_cov -svinputport=compat ^
  tb/sv/tb_mesh_2x2.sv ^
  tb/sv/tb_mesh_cov_extra.sv ^
  tb/sv/tb_fpga_top.sv ^
  tb/independent/tb_independent.sv ^
  tb/independent/tb_router_age.sv ^
  tb/independent/tb_mux_prio.sv ^
  tb/independent/tb_nic_vc.sv ^
  tb/independent/tb_dir_unit.sv ^
  tb/independent/tb_l1_victim.sv ^
  tb/independent/tb_wb_guard.sv ^
  tb/independent/tb_reset_leds.sv > cov_reports\compile_tb.log 2>&1 || goto :fail_tb

echo === [3/5] Running all 12 simulation targets ===
REM Mesh-level TBs elaborate noc_func_cov_bind_top alongside the TB top so cg_tile_coh_T0..T3 are always collected.
call :run_tb tb_mesh_2x2       ucdb\tb_mesh_2x2.ucdb       ""                           "work_cov.noc_func_cov_bind_top"
call :run_tb tb_mesh_cov_extra ucdb\tb_mesh_cov_extra.ucdb ""                           "work_cov.noc_func_cov_bind_top"
call :run_tb tb_fpga_top       ucdb\tb_fpga_top.ucdb       ""                           "work_cov.noc_func_cov_bind_top"
call :run_tb tb_independent    ucdb\tb_indep_s1.ucdb       "+SEED=1 +OPS=1000 +MODE=255" "work_cov.noc_func_cov_bind_top"
call :run_tb tb_independent    ucdb\tb_indep_s2.ucdb       "+SEED=2 +OPS=1000 +MODE=255" "work_cov.noc_func_cov_bind_top"
call :run_tb tb_router_age     ucdb\tb_router_age.ucdb     ""                           ""
call :run_tb tb_mux_prio       ucdb\tb_mux_prio.ucdb       ""                           ""
call :run_tb tb_nic_vc         ucdb\tb_nic_vc.ucdb         ""                           ""
call :run_tb tb_dir_unit       ucdb\tb_dir_unit.ucdb       ""                           "-suppress 7061"
call :run_tb tb_l1_victim      ucdb\tb_l1_victim.ucdb      ""                           ""
call :run_tb tb_wb_guard       ucdb\tb_wb_guard.ucdb       ""                           ""
call :run_tb tb_reset_leds     ucdb\tb_reset_leds.ucdb     ""                           ""

echo === [4/5] Merging available UCDBs into ucdb\merged_all.ucdb (RAW UNWAIVED) ===
set UCDB_LIST=
for %%F in (ucdb\tb_*.ucdb) do (
  set UCDB_LIST=!UCDB_LIST! %%F
)
if "!UCDB_LIST!"=="" goto :fail_no_ucdb
vcover merge -strip 0 ucdb\merged_all.ucdb !UCDB_LIST! > cov_reports\merge.log 2>&1 || goto :fail_merge

echo --- vcover raw reports --- >> cov_reports\vcover_cmds.log
vcover report -du=* -codeAll -cvg -output cov_reports\raw_merged_summary.txt ucdb\merged_all.ucdb >> cov_reports\vcover_cmds.log 2>&1
vcover report -details -du=* -codeAll -output cov_reports\raw_merged_details.txt ucdb\merged_all.ucdb >> cov_reports\vcover_cmds.log 2>&1
vcover report -cvg -details -output cov_reports\functional_cov_summary.txt ucdb\merged_all.ucdb >> cov_reports\vcover_cmds.log 2>&1
vcover report -html -details -output covhtml_raw ucdb\merged_all.ucdb >> cov_reports\vcover_cmds.log 2>&1

echo === [5/5] Applying audited Bucket-B exclusions into ucdb\merged_waived.ucdb ===
vsim -c -viewcov ucdb/merged_all.ucdb -do "do scripts/questa_cov_exclusions.do; coverage save ucdb/merged_waived.ucdb; quit -f" > cov_reports\waive.log 2>&1 || goto :fail_waive

echo --- vcover waived reports --- >> cov_reports\vcover_cmds.log
vcover report -du=* -codeAll -cvg -output cov_reports\final_waived_summary.txt ucdb\merged_waived.ucdb >> cov_reports\vcover_cmds.log 2>&1
vcover report -details -du=* -codeAll -output cov_reports\final_waived_details.txt ucdb\merged_waived.ucdb >> cov_reports\vcover_cmds.log 2>&1
vcover report -html -details -output covhtml_final ucdb\merged_waived.ucdb >> cov_reports\vcover_cmds.log 2>&1

(
  echo === UCDB FILES GENERATED ===
  dir /b /-p ucdb\tb_*.ucdb
  echo.
  echo === REPORT FILE SIZES ===
  for %%R in (cov_reports\raw_merged_summary.txt cov_reports\raw_merged_details.txt cov_reports\functional_cov_summary.txt cov_reports\final_waived_summary.txt cov_reports\final_waived_details.txt cov_reports\waive.log cov_reports\vcover_cmds.log) do (
    if exist "%%R" (
      echo   %%R : %%~zR bytes
    ) else (
      echo   %%R : MISSING
    )
  )
  echo.
  echo === ASSERTION / PASS-FAIL SUMMARY ===
  findstr /i /c:"A_INVACK" /c:"PASSED" /c:"FAILED" /c:"FATAL" /c:"vsim-" cov_reports\sim_*.log
  echo.
  echo === MERGE LOG ===
  type cov_reports\merge.log
  echo.
  echo === WAIVE / EXCLUSION LOG ===
  type cov_reports\waive.log
  echo.
  echo === VCOVER CMD LOG ===
  type cov_reports\vcover_cmds.log
) > cov_reports\run_summary.log 2>&1

type cov_reports\run_summary.log
echo.
echo === RAW MERGED SUMMARY (cov_reports\raw_merged_summary.txt) ===
type cov_reports\raw_merged_summary.txt
echo.
echo === WAIVED MERGED SUMMARY (cov_reports\final_waived_summary.txt) ===
type cov_reports\final_waived_summary.txt
echo.
echo DONE! Full console summary saved to: cov_reports\run_summary.log
echo HTML reports: covhtml_raw\index.html (RAW) and covhtml_final\index.html (WAIVED)
echo Functional covergroup details: cov_reports\functional_cov_summary.txt
if not defined NO_PAUSE pause
exit /b 0

:run_tb
set TOP=%~1
set UCDB=%~2
set PLUS=%~3
set EXTRA=%~4
set UCDB_TCL=!UCDB:\=/!
for %%B in ("%UCDB%") do set LOGNAME=%%~nB
echo   - Running %TOP% %PLUS% %EXTRA%
vsim -c -coverage -voptargs="+acc" work_cov.%TOP% %EXTRA% %PLUS% -do "coverage save -onexit !UCDB_TCL!; run -all; quit -f" > "cov_reports\sim_%LOGNAME%.log" 2>&1
if not exist "%UCDB%" (
  echo [WARN] Missing %UCDB% - check cov_reports\sim_%LOGNAME%.log
) else (
  echo [OK]   Saved %UCDB%
)
exit /b 0

:fail_no_ucdb
echo [ERROR] Zero UCDB files were saved. Check cov_reports\sim_*.log.
if not defined NO_PAUSE pause
exit /b 1
:fail_rtl
echo [ERROR] RTL compile failed:
type cov_reports\compile_rtl.log
if not defined NO_PAUSE pause
exit /b 1
:fail_fcov
echo [ERROR] noc_func_cov compile failed:
type cov_reports\compile_fcov.log
if not defined NO_PAUSE pause
exit /b 1
:fail_tb
echo [ERROR] TB compile failed:
type cov_reports\compile_tb.log
if not defined NO_PAUSE pause
exit /b 1
:fail_merge
echo [ERROR] vcover merge failed:
type cov_reports\merge.log
if not defined NO_PAUSE pause
exit /b 1
:fail_waive
echo [ERROR] Exclusion step failed:
type cov_reports\waive.log
if not defined NO_PAUSE pause
exit /b 1
:fail
echo [ERROR] Setup failed.
if not defined NO_PAUSE pause
exit /b 1
