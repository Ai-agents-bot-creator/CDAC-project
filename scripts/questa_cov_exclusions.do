# scripts/questa_cov_exclusions.do
# Justified QuestaSim 2024.1 structural exclusions for cdac_project_fix_v2.
#
# POLICY:
#   - ONLY individually justified Bucket-B items (elaboration-time constant functions,
#     permanently tied-off compatibility ports, disabled-by-parameter features, unused
#     reserved enum encodings, constant/alignment bit toggles, and impossible/reset FSM
#     edges) are excluded.
#   - Real coverable protocol states (DIR_EVICT, EVICT_INV_SHARERS, EVICT_RECALL_OWNER,
#     EVICT_WRITE_BACK, EVICT_NONE, L2 wr_evict, MSG_PUTS, mem_addr[17:16], etc.) are
#     NEVER excluded here.
#   - Raw unwaived reports are always saved separately in ucdb/merged_all.ucdb and
#     cov_reports/raw_merged_*.txt + covhtml_raw/.
#
# FIX: Added onerror {resume} so any single unmatched item is logged to waive.log
#      instead of silently aborting all remaining exclusions (previously line 23
#      `-togglenode DMA_EN` aborted lines 24-128!).
# FIX: Removed nonexistent nodes (`DMA_EN` parameter, `l_in_valid[*]` unpacked array,
#      and already-100%-covered `home_decode.dest_tile`).
# FIX: Replaced unquoted `g_tile[*]` (which Tcl evaluated as invalid command "*")
#      with explicit `TILE_SCOPES` list using escaped `\[$t\]` indices, matching
#      QuestaSim 2024.1's exact UCDB hierarchy.

onerror {puts "EXCLUSION_WARN: command failed — continuing remaining exclusions"; resume}

# Build exact cpu_tile instance paths for all 4 mesh-level TBs (4 tiles each)
set TILE_SCOPES [list]
foreach tb {tb_mesh_2x2 tb_mesh_cov_extra tb_independent} {
    for {set t 0} {$t < 4} {incr t} {
        lappend TILE_SCOPES "/$tb/dut/g_tile\[$t\]/u_cpu_tile"
    }
}
for {set t 0} {$t < 4} {incr t} {
    lappend TILE_SCOPES "/tb_fpga_top/dut/u_mesh/g_tile\[$t\]/u_cpu_tile"
}

# ----------------------------------------------------------------------------
# 1. work.mesh_top — elaboration-time constant helper functions (peer_of/opp_of)
#    Called strictly from `localparam` inside `for (genvar ...)` loops.
# ----------------------------------------------------------------------------
coverage exclude -du mesh_top -linerange 49-72 -code bcs

# ----------------------------------------------------------------------------
# 2. work.cpu_tile — u_nic RX path tied off (cpu_tile routes LOCAL flits to u_mux)
#    NOTE: work.nic RX is still tested standalone by tb_nic_vc!
# ----------------------------------------------------------------------------
foreach s $TILE_SCOPES {
    coverage exclude -scope "$s/u_nic" -linerange 171-188 -code bces
    coverage exclude -scope "$s/u_nic" -linerange 194-195 -code bcs
    coverage exclude -scope "$s/u_nic" -linerange 275-340 -code bcest
}

# cpu_tile.sv:490 fatal overflow OR tree (stays 0 in all non-faulty runs)
coverage exclude -du cpu_tile -linerange 490-490 -code ce
coverage exclude -du cpu_tile -togglenode rx_oflow

# nic.sv:231-234 tautological TX header self-check: mk_hdr() sets HDR_VC to msg_to_vc(m),
# so (tx_push_flit[HDR_VC] != msg_to_vc(tx_push_flit[HDR_MSG])) is mathematically unreachable.
coverage exclude -du nic -linerange 231-234 -code bs

# ----------------------------------------------------------------------------
# 3. work.l2_ctrl — legacy l1_req_* and dtr_set_valid/dtr_clear tied to 0 in cpu_tile
#    l2_ctrl is instantiated ONLY inside cpu_tile (no standalone TB), so -du l2_ctrl
#    is exact and ensures exclusions apply in both instance and DU reports.
#    With l1_q_cnt == 0 permanently, rr_ptr starts at 0 and can only move
#    0 -> 2 (ARB_REM+1) -> 0 (ARB_TAP+1), so case 2'd1 (lines 184-188) is also
#    structurally unreachable. With default BANK_LATENCY=1 (LAT=1), lines 250-252
#    (for i = LAT-1; i > 0) never execute.
# ----------------------------------------------------------------------------
coverage exclude -du l2_ctrl -linerange 116-116 -code bs
coverage exclude -du l2_ctrl -linerange 140-147 -code bces
coverage exclude -du l2_ctrl -linerange 180-180 -code bces
coverage exclude -du l2_ctrl -linerange 184-188 -code bces
coverage exclude -du l2_ctrl -linerange 191-191 -code bces
coverage exclude -du l2_ctrl -linerange 250-252 -code bs
coverage exclude -du l2_ctrl -linerange 277-285 -code bces

# ----------------------------------------------------------------------------
# 4. work.l2_mem_adapter — impossible/reset FSM edges + defensive default/ovf
#    rem_req_valid gates on (state == S_IDLE), so S_*->S_REM_WAIT are impossible;
#    fills only exit to S_IDLE through S_INSTALL.
# ----------------------------------------------------------------------------
coverage exclude -du l2_mem_adapter -ftrans state {S_MEM_RD->S_REM_WAIT}
coverage exclude -du l2_mem_adapter -ftrans state {S_FILL_WAIT->S_REM_WAIT}
coverage exclude -du l2_mem_adapter -ftrans state {S_INSTALL->S_REM_WAIT}
coverage exclude -du l2_mem_adapter -ftrans state {S_MEM_RD->S_IDLE}
coverage exclude -du l2_mem_adapter -ftrans state {S_FILL_WAIT->S_IDLE}
# Defensive enum default (line 263) and fatal overflow sticky flag (line 266)
coverage exclude -du l2_mem_adapter -linerange 263-263 -code bs
coverage exclude -du l2_mem_adapter -linerange 266-266 -code bs

# ----------------------------------------------------------------------------
# 5. work.fpga_mem — constant mem_ready=1'b1 & 64B-aligned lower bits [5:0]
#    plus unused upper address bits [31:18] (mem_addr[17:16] toggled by tb_mesh_cov_extra).
#    Individual bit exclusions match QuestaSim UCDB node naming.
# ----------------------------------------------------------------------------
coverage exclude -du fpga_mem -togglenode mem_ready
for {set i 0} {$i <= 5} {incr i} {
    coverage exclude -du fpga_mem -togglenode "mem_addr\[$i\]"
}
for {set i 18} {$i <= 31} {incr i} {
    coverage exclude -du fpga_mem -togglenode "mem_addr\[$i\]"
}

# ----------------------------------------------------------------------------
# 6. work.dir_ctrl — disabled PROBE_EN=0 arm in cpu_tile, unused tx_oflow_o,
#    impossible evict_sub transitions, and fatal assertion error branches.
# ----------------------------------------------------------------------------
foreach s $TILE_SCOPES {
    coverage exclude -scope "$s/u_dir" -linerange 377-377 -code ce
}
coverage exclude -du dir_ctrl -togglenode tx_oflow_o
# evict_sub only enters EVICT_INV_SHARERS / EVICT_RECALL_OWNER from EVICT_NONE,
# and exits only to EVICT_WRITE_BACK or EVICT_NONE.
coverage exclude -du dir_ctrl -ftrans evict_sub {EVICT_INV_SHARERS->EVICT_RECALL_OWNER}
coverage exclude -du dir_ctrl -ftrans evict_sub {EVICT_WRITE_BACK->EVICT_INV_SHARERS}
coverage exclude -du dir_ctrl -ftrans evict_sub {EVICT_WRITE_BACK->EVICT_RECALL_OWNER}
coverage exclude -du dir_ctrl -ftrans evict_sub {EVICT_RECALL_OWNER->EVICT_INV_SHARERS}
# Fatal scoreboard / protocol assertions (must stay 0 in passing runs; assertions remain active!)
coverage exclude -du dir_ctrl -linerange 695-695 -code s
coverage exclude -du dir_ctrl -linerange 906-906 -code s
coverage exclude -du dir_ctrl -linerange 943-943 -code s
coverage exclude -du dir_ctrl -linerange 948-948 -code bs
coverage exclude -du dir_ctrl -linerange 1170-1173 -code bs
coverage exclude -du dir_ctrl -linerange 1233-1242 -code bs
coverage exclude -du dir_ctrl -linerange 1286-1286 -code bs
# decode_dir_state transient arms (stable entries only stored in way_meta_ram)
coverage exclude -du dir_ctrl -linerange 302-305 -code bs

# ----------------------------------------------------------------------------
# 7. work.l1_mesi_ctrl — legacy core_evict_valid=0 & unused R3 bank port in mesh
# ----------------------------------------------------------------------------
foreach s $TILE_SCOPES {
    coverage exclude -scope "$s/u_l1" -linerange 436-441 -code bces
    coverage exclude -scope "$s/u_l1" -togglenode core_evict_valid
    coverage exclude -scope "$s/u_l1" -togglenode bank_req_valid
    coverage exclude -scope "$s/u_l1" -togglenode abort_o
}

# ----------------------------------------------------------------------------
# 8. work.router — static tile_id (PORT_MASK-pruned tie-offs have no b/s bins)
# ----------------------------------------------------------------------------
coverage exclude -du router -togglenode tile_id

# ----------------------------------------------------------------------------
# 9. work.tile_pkg — unused DMA_EN=0 enum arm MSG_DMA_WRITE (line 189)
#    Lines 159, 162, 170 share a single source line with hit arms, so kept unwaived.
# ----------------------------------------------------------------------------
coverage exclude -du tile_pkg -linerange 189-189 -code bs

# ----------------------------------------------------------------------------
# 10. work.intra_tile_mux — elaboration-time constant function vc_used (line 148)
#     Called solely inside `generate for (genvar s = 0; s < NSRC)` condition.
# ----------------------------------------------------------------------------
coverage exclude -du intra_tile_mux -linerange 148-148 -code bs

puts "=== EXCLUSIONS COMPLETE ==="
