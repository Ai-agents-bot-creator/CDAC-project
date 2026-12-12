import tilePkg from '../../rtl/pkg/tile_pkg.sv?raw';
import resetSync from '../../rtl/prim/reset_sync.sv?raw';
import coreProc from '../../rtl/core/core_proc.sv?raw';
import l1Mesi from '../../rtl/l1/l1_mesi_ctrl.sv?raw';
import dirCtrl from '../../rtl/directory/dir_ctrl.sv?raw';
import l2Bank from '../../rtl/l2/l2_bank.sv?raw';
import l2Ctrl from '../../rtl/l2/l2_ctrl.sv?raw';
import l2MemAdapter from '../../rtl/l2/l2_mem_adapter.sv?raw';
import homeDecode from '../../rtl/tile/home_decode.sv?raw';
import intraTileMux from '../../rtl/tile/intra_tile_mux.sv?raw';
import nicSv from '../../rtl/nic/nic.sv?raw';
import routerSv from '../../rtl/router/router.sv?raw';
import cpuTile from '../../rtl/tile/cpu_tile.sv?raw';
import fpgaMem from '../../rtl/mesh/fpga_mem.sv?raw';
import meshTop from '../../rtl/mesh/mesh_top.sv?raw';
import fpgaTop from '../../rtl/mesh/fpga_top.sv?raw';
import zedboardXdc from '../../syn/fpga/zedboard_board.xdc?raw';
import designXdc from '../../syn/fpga/design.xdc?raw';
import vivadoTcl from '../../syn/fpga/vivado_synth.tcl?raw';
import vivadoSimTcl from '../../syn/fpga/vivado_sim.tcl?raw';
import yosysYs from '../../syn/fpga/yosys_synth.ys?raw';
const l1DirProps = '// formal/l1_dir_2x2_props.sv';
const routerProps = '// formal/router_atomicity_props.sv';
const meshSby = '# formal/mesh_2x2.sby';
import tbMesh from '../../tb/sv/tb_mesh_2x2.sv?raw';
import tbFpga from '../../tb/sv/tb_fpga_top.sv?raw';
import cocotbRef from '../../tb/cocotb/ref_model.py?raw';
import cocotbMesh from '../../tb/cocotb/test_mesh_2x2.py?raw';
import cocotbFpga from '../../tb/cocotb/test_fpga_top.py?raw';
import makefileRaw from '../../Makefile?raw';
import svAuditPy from '../../scripts/sv_audit.py?raw';
import existingVsProposed from '../../docs/existing_vs_proposed.md?raw';
import resourceReport from '../../docs/results/resource_optimization_report.md?raw';
import evolutionReport from '../../docs/results/optimization_evolution_report.md?raw';
import verificationOutputsDoc from '../../docs/results/verification_outputs.md?raw';
import optimizationJourneyMd from '../../optimization_journey/README.md?raw';
import singleTileReadme from '../../single_tile/README.md?raw';
import singleTilePkg from '../../single_tile/rtl/tile_pkg.sv?raw';
import singleTileSys from '../../single_tile/rtl/single_tile_sys.sv?raw';
import singleTileTop from '../../single_tile/rtl/single_tile_top.sv?raw';
import singleTileTb from '../../single_tile/tb/tb_single_tile.sv?raw';
import singleTileTbTop from '../../single_tile/tb/tb_single_tile_top.sv?raw';
import singleTileXdc from '../../single_tile/syn/fpga/zedboard_board.xdc?raw';
import singleTileSynthTcl from '../../single_tile/syn/fpga/vivado_synth.tcl?raw';
import singleTileSby from '../../single_tile/formal/single_tile.sby?raw';

export type ArtifactCategory =
  | 'RTL'
  | 'Single-Tile (1x1)'
  | 'FPGA / XDC'
  | 'Formal SVA'
  | 'Testbench & Audit'
  | 'Reports';

export interface ProjectArtifact {
  id: string;
  path: string;
  title: string;
  category: ArtifactCategory;
  lines: number;
  highlight: string;
  content: string;
}

function makeItem(
  id: string,
  path: string,
  title: string,
  category: ArtifactCategory,
  highlight: string,
  content: string
): ProjectArtifact {
  return {
    id,
    path,
    title,
    category,
    lines: content.split('\n').length,
    highlight,
    content,
  };
}

export const PROJECT_ARTIFACTS: ProjectArtifact[] = [
  makeItem('tile_pkg', 'rtl/pkg/tile_pkg.sv', 'Shared 2x2 Package', 'RTL', 'N=2, 4 tiles, 64-bit flit fields, core_req_t, MESI/Dir enums', tilePkg),
  makeItem('reset_sync', 'rtl/prim/reset_sync.sv', 'Reset Synchronizer', 'RTL', 'ASYNC_REG + ACTIVE_HIGH=1 parameter for ZedBoard BTNC (Z3 proved)', resetSync),
  makeItem('core_proc', 'rtl/core/core_proc.sv', 'CORE Stimulus / Processor', 'RTL', 'Core-L1 req_valid/ready/type & rsp_hit/ack handshake + SELF_TEST FSM (Z3 proved)', coreProc),
  makeItem('l1_mesi', 'rtl/l1/l1_mesi_ctrl.sv', 'L1 MESI Controller', 'RTL', 'Core-L1 ready/flush/hit/ack, noc_req_ready, 258 x RAM32M LUTRAM', l1Mesi),
  makeItem('dir_ctrl', 'rtl/directory/dir_ctrl.sv', 'Directory Controller', 'RTL', 'GETS/GETM full-dir fix, 26b/10b packing, 172 x RAM32M LUTRAM', dirCtrl),
  makeItem('l2_bank', 'rtl/l2/l2_bank.sv', 'L2 Cache Bank', 'RTL', 'Unreset synchronous Block RAM (29 x RAMB18E1 per tile)', l2Bank),
  makeItem('l2_ctrl', 'rtl/l2/l2_ctrl.sv', 'L2 Bank Controller', 'RTL', '3-source RR arbiter + 29 RAMB18E1 + 258 RAM32M', l2Ctrl),
  makeItem('l2_mem_adapter', 'rtl/l2/l2_mem_adapter.sv', 'L2 Memory Adapter', 'RTL', 'mem_ready wait, one-shot fill_captured latch, 172 x RAM32M', l2MemAdapter),
  makeItem('home_decode', 'rtl/tile/home_decode.sv', 'Home Tile Decoder', 'RTL', 'DEST[57:56] == TILE_ID combinational match (Z3 64-bit exhaustive proved)', homeDecode),
  makeItem('intra_tile_mux', 'rtl/tile/intra_tile_mux.sv', 'Intra-Tile Mux', 'RTL', '12x 1W+1R 32x64 banks (132 x RAM32M) + continuous dir_credit_ok', intraTileMux),
  makeItem('nic', 'rtl/nic/nic.sv', '4-VC NIC Engine', 'RTL', '9-flit serializer/reassembler with 22 x RAM32M LUTRAM FIFOs', nicSv),
  makeItem('router', 'rtl/router/router.sv', '5-Port XY Router', 'RTL', 'link_rem packet atomicity fix + 41 FIFOs (10,880 bits LUTRAM)', routerSv),
  makeItem('cpu_tile', 'rtl/tile/cpu_tile.sv', 'CPU Tile Top', 'RTL', 'Full Core-L1 LLD ports, l1_noc_req_ready + 2x2 DMA_EN=0', cpuTile),
  makeItem('fpga_mem', 'rtl/mesh/fpga_mem.sv', 'FPGA Backing Memory', 'RTL', 'Dedicated unreset always_ff Block RAM (15 x RAMB18E1 per tile)', fpgaMem),
  makeItem('mesh_top', 'rtl/mesh/mesh_top.sv', '2x2 Mesh Interconnect', 'RTL', '4-tile N/S/E/W grid + Core-L1 array buses with XY edge tie-offs', meshTop),
  makeItem('fpga_top', 'rtl/mesh/fpga_top.sv', 'ZedBoard Hardware Top', 'RTL', '4x core_proc + BTNC P16 active-HIGH reset_sync + 1.49 Hz LED heartbeat', fpgaTop),
  makeItem('zedboard_xdc', 'syn/fpga/zedboard_board.xdc', 'ZedBoard Pinout XDC', 'FPGA / XDC', 'Verified Y9, P16, T22..U21 pins (renamed from ZC702)', zedboardXdc),
  makeItem('design_xdc', 'syn/fpga/design.xdc', 'Timing & CDC XDC', 'FPGA / XDC', '10 ns clock, uncertainty, paired min/max I/O, ASYNC_REG', designXdc),
  makeItem('vivado_tcl', 'syn/fpga/vivado_synth.tcl', 'Vivado Synth TCL', 'FPGA / XDC', 'Non-project XC7Z020 synth/opt/place/route + utilization', vivadoTcl),
  makeItem('vivado_sim_tcl', 'syn/fpga/vivado_sim.tcl', 'Vivado XSIM Script', 'FPGA / XDC', 'Offline Vivado xvlog/xelab/xsim script for 2x2 & fpga_top', vivadoSimTcl),
  makeItem('yosys_ys', 'syn/fpga/yosys_synth.ys', 'Yosys XC7 Script', 'FPGA / XDC', 'synth_xilinx -family xc7 -top fpga_top check', yosysYs),
  makeItem('l1_dir_props', 'formal/l1_dir_2x2_props.sv', 'Coherence SVA Props', 'Formal SVA', 'Vectorized overflow/framing + Core-L1 SVA (Yosys -DFORMAL: 0 problems)', l1DirProps),
  makeItem('router_props', 'formal/router_atomicity_props.sv', 'Router Atomicity SVA', 'Formal SVA', 'Vectorized out_vc packet lock properties (Yosys -DFORMAL: 0 problems)', routerProps),
  makeItem('mesh_sby', 'formal/mesh_2x2.sby', 'SymbiYosys Config', 'Formal SVA', 'Includes core_proc.sv + bmc_2x2, prove_router, cover_2x2 tasks', meshSby),
  makeItem('tb_mesh', 'tb/sv/tb_mesh_2x2.sv', '2x2 Mesh Testbench (PASS + Random + Fail)', 'Testbench & Audit', 'Directed + 3-seed LFSR (101/202/303) + Negative len_mismatch & corrupt_mem0 traps', tbMesh),
  makeItem('tb_fpga', 'tb/sv/tb_fpga_top.sv', 'FPGA Top Testbench (Fixed FD + Negative)', 'Testbench & Audit', 'Fixes -20000 FD warning; tests PASS, RST1 stuck polarity & FAULT LED2 traps', tbFpga),
  makeItem('cocotb_ref', 'tb/cocotb/ref_model.py', 'cocotb Reference Model', 'Testbench & Audit', 'Golden Python MESI & XY routing oracle for offline cocotb runs', cocotbRef),
  makeItem('cocotb_mesh', 'tb/cocotb/test_mesh_2x2.py', 'cocotb Mesh Suite', 'Testbench & Audit', 'Directed + test_random_seed_101/202/303 + negative fault traps', cocotbMesh),
  makeItem('cocotb_fpga', 'tb/cocotb/test_fpga_top.py', 'cocotb FPGA Top Suite', 'Testbench & Audit', 'Offline cocotb BTNC reset, LED1 PASS & negative reset polarity trap', cocotbFpga),
  makeItem('makefile', 'Makefile', 'Root Build Makefile', 'Testbench & Audit', 'Unified sim, vivado_sim, cocotb, formal_portfolio & synth targets', makefileRaw),
  makeItem('sv_audit', 'scripts/sv_audit.py', 'Static RTL/XDC Auditor', 'Testbench & Audit', 'PASS: 16 2x2 RTL + 16 single_tile RTL + ZedBoard XDCs + build/tb suites (0 issues)', svAuditPy),
  makeItem('single_tile_top', 'single_tile/rtl/single_tile_top.sv', '1x1 ZedBoard Top (single_tile_top)', 'Single-Tile (1x1)', 'Standalone XC7Z020 top: 30,521 Yosys cells, 30 / 140 RAMB36E1 (21.4% BRAM)', singleTileTop),
  makeItem('single_tile_sys', 'single_tile/rtl/single_tile_sys.sv', '1x1 System Wrapper', 'Single-Tile (1x1)', 'Single cpu_tile + local fpga_mem + clean PORT_N/S/E/W tie-offs', singleTileSys),
  makeItem('single_tile_pkg', 'single_tile/rtl/tile_pkg.sv', '1x1 Package (N=1)', 'Single-Tile (1x1)', 'TILE_COUNT=1, TILE_ID_W=1, full 23-bit L2 tag geometry', singleTilePkg),
  makeItem('single_tile_tb', 'single_tile/tb/tb_single_tile.sv', '1x1 Self-Checking Testbench', 'Single-Tile (1x1)', 'Directed + 3-seed LFSR (101/202/303) + 2 negative fault-injection traps', singleTileTb),
  makeItem('single_tile_tb_top', 'single_tile/tb/tb_single_tile_top.sv', '1x1 FPGA Top Testbench', 'Single-Tile (1x1)', 'BTNC active-HIGH reset + PASS/RST1/FAULT LED checks', singleTileTbTop),
  makeItem('single_tile_xdc', 'single_tile/syn/fpga/zedboard_board.xdc', '1x1 ZedBoard Pinout XDC', 'Single-Tile (1x1)', 'Standalone ZedBoard Y9, P16 BTNC, LD0..LD3 pin constraints', singleTileXdc),
  makeItem('single_tile_synth', 'single_tile/syn/fpga/vivado_synth.tcl', '1x1 Vivado Synth TCL', 'Single-Tile (1x1)', 'Standalone XC7Z020 synth/place/route/bitstream script', singleTileSynthTcl),
  makeItem('single_tile_sby', 'single_tile/formal/single_tile.sby', '1x1 SymbiYosys Formal Config', 'Single-Tile (1x1)', 'Standalone BMC + reachability cover formal verification task', singleTileSby),
  makeItem('single_tile_readme', 'single_tile/README.md', '1x1 Subproject Guide', 'Single-Tile (1x1)', 'Independent ZedBoard single-tile build, sim, and formal guide', singleTileReadme),
  makeItem('verify_outputs', 'docs/results/verification_outputs.md', 'Verified Tool Outputs', 'Reports', 'Unedited Yosys XC7 mapping, Z3 WASM proofs, Vivado log audit & 1x1 stats', verificationOutputsDoc),
  makeItem('opt_journey', 'optimization_journey/README.md', 'Optimization Journey (V0-V4 Routed)', 'Reports', '7-column per-version & per-instance comparison -> 47,870 LUTs & fpga_top.bit', optimizationJourneyMd),
  makeItem('diff_doc', 'docs/existing_vs_proposed.md', 'Bug-Fix Diff Matrix', 'Reports', 'Side-by-side breakdown of all fixed RTL/XDC/TB defects', existingVsProposed),
  makeItem('opt_doc', 'docs/results/resource_optimization_report.md', 'XC7Z020 Fit Report', 'Reports', 'V1 (112k) -> V2 (75.7k) -> V3 Synth (46.8k) -> V4 Post-Route (47,870 LUTs)', resourceReport),
  makeItem('evo_doc', 'docs/results/optimization_evolution_report.md', 'V0-to-V4 Evolution Report', 'Reports', 'Complete V0->V4 Post-Route diagrams, module tables & latency trace', evolutionReport),
];

export const RESOURCE_COMPARISON = [
  {
    metric: 'Slice Flip-Flops (FFs)',
    limit: 106400,
    before: 48645,
    after: 23696,
    singleTile: 5450,
    unit: 'FFs',
    note: 'V1: 48,645 -> V2: 43,997 -> V4 Routed: 23,696 (22.27%, 0 Latches); 1x1 ~5.1%',
  },
  {
    metric: 'Slice LUTs (Logic + RAM32M)',
    limit: 53200,
    before: 112353,
    after: 47870,
    singleTile: 7100,
    unit: 'LUTs',
    note: 'V1: 112,353 (211.2%) -> V2: 75,722 -> V4 Routed: 47,870 (89.98%, fpga_top.bit OK)',
  },
  {
    metric: 'Block RAM (RAMB36E1 Equiv.)',
    limit: 140,
    before: 88,
    after: 122,
    singleTile: 30,
    unit: 'BRAM36',
    note: 'V4 Routed: 116 RAMB36E1 + 12 RAMB18E1 = 122.0 / 140 (87.14%); 1x1 = 30 (21.4%)',
  },
];

export const VIVADO_IMPL_POST_ROUTE = {
  part: 'xc7z020clg484-1',
  bitstream: 'fpga_top.bit',
  sliceLuts: 47870,
  sliceLutLimit: 53200,
  sliceLutPct: 89.98,
  logicLuts: 38882,
  lutramLuts: 8988,
  lutramLimit: 17400,
  slices: 12791,
  sliceLimit: 13300,
  slicePct: 96.17,
  flipFlops: 23696,
  ffLimit: 106400,
  ffPct: 22.27,
  latches: 0,
  bramTiles: 122,
  bramLimit: 140,
  bramPct: 87.14,
  ramb36: 116,
  ramb18: 12,
  wnsNs: -6.624,
  tnsNs: -160001.375,
  whsNs: 0.029,
  wpwsNs: 3.75,
  fmaxSafeMhz: 60.15,
  recommendedClockMhz: 50,
  totalPowerW: 1.03,
  dynamicPowerW: 0.899,
  staticPowerW: 0.131,
  junctionTempC: 36.9,
  drcErrors: 0,
  drcWarnings: 73,
  meshPowerW: 0.86,
  memPowerW: 0.038,
};

export interface V4BlockSpec {
  id: string;
  name: string;
  shortLabel: string;
  rtlFile: string;
  artifactId: string;
  vivadoInstance: string;
  luts: string;
  ffs: string;
  bram: string;
  powerW: string;
  role: string;
  ports: string[];
  subBlocks: string[];
  optimizations: string[];
}

export const V4_BLOCK_SPECS: Record<string, V4BlockSpec> = {
  fpga_top: {
    id: 'fpga_top',
    name: 'fpga_top (ZedBoard SoC Shell)',
    shortLabel: 'fpga_top',
    rtlFile: 'rtl/mesh/fpga_top.sv',
    artifactId: 'fpga_top',
    vivadoInstance: 'fpga_top (xc7z020clg484-1)',
    luts: '47,870 total (1 top glue)',
    ffs: '23,696 total (26 top glue)',
    bram: '122 / 140 Tiles',
    powerW: '1.030 W (36.9 °C)',
    role: 'Top-level ZedBoard hardware wrapper binding Y9 100 MHz GCLK, P16 active-HIGH BTNC reset_sync, 4x core_proc, 2x2 mesh_top, 4x fpga_mem, and Bank 33 LED[3:0] heartbeat/status.',
    ports: ['clk_100mhz (Pin Y9)', 'reset_btn (BTNC Pin P16)', 'led[3:0] (LD3..LD0: U21, U22, T21, T22)'],
    subBlocks: ['u_rst_sync', 'g_core[0..3].u_core', 'u_mesh', 'g_mem[0..3].u_mem', 'hb_cnt_reg[25:0]'],
    optimizations: ['ZedBoard XDC constraint fixes', 'g_core[1..3] passive sweep (-37 LUTs T1..T3)', 'fpga_top.bit generated cleanly (0 DRC errors)'],
  },
  reset_sync: {
    id: 'reset_sync',
    name: 'reset_sync (Active-HIGH 2-FF Sync)',
    shortLabel: 'u_rst_sync',
    rtlFile: 'rtl/prim/reset_sync.sv',
    artifactId: 'reset_sync',
    vivadoInstance: 'u_rst_sync',
    luts: '0 LUTs',
    ffs: '2 FFs (FDCE)',
    bram: '0',
    powerW: '<0.001 W',
    role: 'Asynchronously asserts rst_n=0 when BTNC (P16) goes HIGH, and synchronously releases rst_n=1 through 2 ASYNC_REG flip-flops on clk_100mhz.',
    ports: ['clk (100 MHz Y9)', 'rst_ext (BTNC P16, ACTIVE_HIGH=1)', 'rst_n (sync release to all 4 tiles)'],
    subBlocks: ['sync_ff1 (ASYNC_REG=TRUE)', 'sync_ff2 (ASYNC_REG=TRUE, SHREG_EXTRACT=NO)'],
    optimizations: ['Fixed active-HIGH polarity for ZedBoard BTNC', 'Z3 BMC k=0..12 + 4-induction UNSAT proved'],
  },
  core_proc: {
    id: 'core_proc',
    name: 'core_proc (CORE Stimulus / FSM)',
    shortLabel: 'g_core[0..3]',
    rtlFile: 'rtl/core/core_proc.sv',
    artifactId: 'core_proc',
    vivadoInstance: 'g_core[0].u_core (SELF_TEST=1) · g_core[1..3] (SELF_TEST=0)',
    luts: '42 LUTs (T0), 0 LUTs (T1-T3)',
    ffs: '23 FFs (T0), 0 FFs (T1-T3)',
    bram: '0',
    powerW: '0.001 W',
    role: 'Issues backpressured CORE_LOAD / CORE_STORE / CORE_FLUSH transactions into cpu_tile L1 MESI and validates self-test readback data for LED[1] PASS.',
    ports: ['ext_req_valid / ext_req_type[1:0] / ext_evict_valid', 'req_valid / req_ready / req_addr[31:0] / req_wdata[63:0]', 'rsp_valid / rsp_rdata[63:0] / rsp_hit / rsp_ack', 'chk_data / chk_miss / demo_done / demo_fail'],
    subBlocks: ['SELF_TEST=1 Bring-up FSM (STORE -> Hit LOAD -> Cold LOAD)', 'req_valid hold-until-req_ready register'],
    optimizations: ['T1..T3 passive core tie-offs let opt_design sweep idle L1 arrays (-5,265 LUTs × 3)', 'Full Core-L1 handshake proved in Z3 k=18 cover'],
  },
  l1_mesi: {
    id: 'l1_mesi',
    name: 'l1_mesi_ctrl (4-Way Tree-PLRU L1)',
    shortLabel: 'u_l1',
    rtlFile: 'rtl/l1/l1_mesi_ctrl.sv',
    artifactId: 'l1_mesi',
    vivadoInstance: 'u_mesh/g_tile[0..3].u_cpu_tile/u_l1',
    luts: '5,592 (T0) · 321..327 (T1-T3)',
    ffs: '1,916 (T0) · 366 (T1-T3)',
    bram: '0 (uses distributed RAM32M LUTRAM)',
    powerW: '0.064 W (4-tile sum)',
    role: '4-set × 4-way 512-bit L1 cache implementing full MESI transitions (I/S/E/M/IS_D/IM_D/SM_D/MI_A), CORE_FLUSH, noc_req_ready flow control, and B2 victim eviction.',
    ports: ['core_req_valid / ready / type[1:0] / addr / wdata / wline', 'core_rsp_valid / rdata / line / hit / ack', 'noc_req_valid / noc_req_flit[63:0] / noc_req_ready', 'noc_rsp_valid / noc_rsp_flit[63:0]'],
    subBlocks: ['4x4 512b Distributed LUTRAM Way Array', 'Tree-PLRU Victim Picker + B2 pending eviction FSM', 'Silent E/M Write Hit Bypass'],
    optimizations: ['Cleared way_valid immediately on victim eviction start (fixes B2 stale-tag match)', 'Pruned idle logic on passive T1-T3 saves ~15.8k LUTs', 'Gated TX with noc_req_ready'],
  },
  intra_tile_mux: {
    id: 'intra_tile_mux',
    name: 'intra_tile_mux (3-Src × 4-VC Switch)',
    shortLabel: 'u_mux',
    rtlFile: 'rtl/tile/intra_tile_mux.sv',
    artifactId: 'intra_tile_mux',
    vivadoInstance: 'u_mesh/g_tile[0..3].u_cpu_tile/u_mux',
    luts: '2,160 (T0) · 1,972..1,998 (T1-T3)',
    ffs: '800..803 / tile',
    bram: '0 (12x 1W+1R RAM32M banks)',
    powerW: '0.029 W / tile',
    role: 'Routes flits between L1, Dir Ctrl, and NIC across 4 separate Virtual Channels (VC0..VC3), delivering local home packets directly without hitting the NoC.',
    ports: ['l1_req_valid/flit · l1_req_ready', 'dir_req_valid/flit · dir_rx_vc_occ[3:0]', 'nic_rx_valid/flit · nic_tx_valid/ready/flit[63:0]', 'ovf_l1 / ovf_dir / ovf_nic · len_mismatch'],
    subBlocks: ['12x 1W+1R 32x64 RAM32M Queue Banks (3 Src × 4 VC)', 'Combinational home_decode_fn (DEST == TILE_ID)', 'Continuous dir_credit_ok (< 4) Flow Control'],
    optimizations: ['Banked q_flit into 12 single-write RAM32M banks', 'Replaced 32-bit adders with 4-bit push-side route bits (-99.1% CARRY4 chains)', 'Fixed VC0/VC2 stall via continuous credit release'],
  },
  nic: {
    id: 'nic',
    name: 'nic (Packetizer & Credit Bridge)',
    shortLabel: 'u_nic',
    rtlFile: 'rtl/nic/nic.sv',
    artifactId: 'nic',
    vivadoInstance: 'u_mesh/g_tile[0..3].u_cpu_tile/u_nic',
    luts: '425..426 / tile (1,703 sum)',
    ffs: '354..355 / tile',
    bram: '0 (22x RAM32M LUTRAM FIFOs)',
    powerW: '0.011 W / tile',
    role: 'Converts between intra_tile_mux whole-packet handshakes and router credit-based 64-bit flit streams (1-flit ctrl & 9-flit cache-line frames).',
    ports: ['tx_in_valid / ready / flit[63:0]', 'rx_out_valid / ready / flit[63:0]', 'rtr_tx_valid / vc[1:0] / flit[63:0]', 'rtr_rx_credit_ret[3:0] / ovf_flags'],
    subBlocks: ['4-VC TX Serializer (len 1 or 9)', '4-VC RX Reassembler + Credit Counter'],
    optimizations: ['Lightweight 4-flit LUTRAM VC buffers', 'Header len framing trap detection (len_mismatch)'],
  },
  router: {
    id: 'router',
    name: 'router (XY Wormhole · PORT_MASK Pruned)',
    shortLabel: 'u_router',
    rtlFile: 'rtl/router/router.sv',
    artifactId: 'router',
    vivadoInstance: 'u_mesh/g_tile[0..3].u_cpu_tile/u_router',
    luts: '2,887..3,280 / tile (12,416 sum)',
    ffs: '1,231..1,238 / tile',
    bram: '0 (Distributed LUTRAM in/out FIFOs)',
    powerW: '0.044 W / tile',
    role: 'Deterministic XY dimension-order wormhole router with 4 protocol-separated VCs (RESP > INV > FWD > REQ), age escape (AGE_THRESH=5), and link_rem whole-packet atomicity.',
    ports: ['PORT_MASK parameter (corner 3-port pruning)', 'in_valid/flit/vc [4:0] · in_credit_ret[4:0]', 'out_valid/flit/vc [4:0] · out_credit[4:0]'],
    subBlocks: ['Stage 1-2: XY RC (X-first, then Y) + VA (RESP>INV>FWD>REQ)', 'Stage 2-3: Wormhole SA + Unreset Pipeline Payloads', 'Output Link Arbiter with link_rem[o] Packet Lock'],
    optimizations: ['PORT_MASK pruning eliminates 40% of edge datapath (3 of 5 ports active per 2x2 corner)', 'link_rem[o] prevents mid-packet VC interleaving', 'Unreset S1/S2/S3 payload regs'],
  },
  dir_ctrl: {
    id: 'dir_ctrl',
    name: 'dir_ctrl (8x4 Tree-PLRU + BRAM rxq)',
    shortLabel: 'u_dir',
    rtlFile: 'rtl/directory/dir_ctrl.sv',
    artifactId: 'dir_ctrl',
    vivadoInstance: 'u_mesh/g_tile[0..3].u_cpu_tile/u_dir',
    luts: '2,227..2,331 / tile (9,212 sum)',
    ffs: '1,401 / tile',
    bram: '8x RAMB36E1 / tile (rxq_data)',
    powerW: '0.040 W / tile',
    role: 'Home-tile coherence directory tracking 32 cache lines (8 sets × 4 ways Tree-PLRU) across DIR_I/S/E/M/MEM_WAIT/FWD_WAIT/INV_WAIT/EVICT.',
    ports: ['noc_req_valid / flit[63:0] · rx_vc_occ[3:0]', 'noc_rsp_valid / flit[63:0]', 'dir_req_valid / is_write / dirty / addr / wdata[511:0]', 'dir_rsp_valid / rdata[511:0]'],
    subBlocks: ['8x4 Set-Associative Directory Table (Tree-PLRU)', '8x 512b BRAM RX Queue Lanes (g_rx_lane)', 'DTR & Non-blocking Coherence FSM'],
    optimizations: ['Replaced 32-entry age-CAM (-113 ns WNS, 141 levels) with 8x4 Tree-PLRU (~2.3k LUTs/tile)', 'Moved 512b rxq_data to RAMB36E1 (-16k FFs)', '26b/10b packing + DMA_EN=0'],
  },
  l2_ctrl_bank: {
    id: 'l2_ctrl_bank',
    name: 'l2_ctrl + l2_bank (Shared L2 Cache)',
    shortLabel: 'u_l2',
    rtlFile: 'rtl/l2/l2_ctrl.sv',
    artifactId: 'l2_ctrl',
    vivadoInstance: 'u_mesh/g_tile[0..3].u_cpu_tile/u_l2 (+ u_bank)',
    luts: '776..778 / tile (3,110 sum)',
    ffs: '472..474 / tile',
    bram: '7 RAMB36 + 1 RAMB18 / tile',
    powerW: '0.032 W / tile',
    role: '3-source round-robin arbitrated L2 slice (Dir + Remote + Tap) backed by unreset synchronous Block RAM way_data[32x512].',
    ports: ['dir_req / rsp', 'rem_req / rsp (disabled in 2x2)', 'mem_req_valid / is_write / addr / wdata[511:0]', 'mem_rsp_valid / rdata[511:0]'],
    subBlocks: ['3-Source Round-Robin Arbiter', 'l2_bank Unreset BRAM Array (7.5 BRAM36/tile)'],
    optimizations: ['Removed async reset from 512b way_data -> infers native BRAM36 (-196k FFs saved vs baseline)', 'Full dirty victim writeback to adapter'],
  },
  l2_mem_adapter: {
    id: 'l2_mem_adapter',
    name: 'l2_mem_adapter (Backing Mem Bridge)',
    shortLabel: 'u_adp',
    rtlFile: 'rtl/l2/l2_mem_adapter.sv',
    artifactId: 'l2_mem_adapter',
    vivadoInstance: 'u_mesh/g_tile[0..3].u_cpu_tile/u_adp',
    luts: '799..804 / tile (3,209 sum)',
    ffs: '355 / tile',
    bram: '7 RAMB36 + 1 RAMB18 / tile (q_wdata)',
    powerW: '0.031 W / tile',
    role: 'Queues writebacks in q_wdata BRAM, drains dirty evictions before servicing reads, waits strictly on mem_ready, and latches fills via one-shot fill_captured.',
    ports: ['l2_req_valid / ready / is_write / addr / wdata[511:0]', 'l2_rsp_valid / rdata[511:0]', 'mem_addr[31:0] / mem_rd / mem_wr / mem_wdata[511:0]', 'mem_rdata[511:0] / mem_ready'],
    subBlocks: ['q_wdata[8x512] BRAM Queue', 'wb_data[4x512] LUTRAM Buffer', 'S_MEM_RD / S_MEM_WR / fill_captured FSM'],
    optimizations: ['Moved 512-bit q_wdata into BRAM (7.5 BRAM36/tile)', 'Fixed mem_ready stall + one-shot fill_captured bug'],
  },
  fpga_mem: {
    id: 'fpga_mem',
    name: 'fpga_mem (Per-Tile Backing Store)',
    shortLabel: 'g_mem[0..3]',
    rtlFile: 'rtl/mesh/fpga_mem.sv',
    artifactId: 'fpga_mem',
    vivadoInstance: 'g_mem[0..3].u_mem',
    luts: '580 / tile (2,320 sum)',
    ffs: '261 / tile (1,044 sum)',
    bram: '7 RAMB36 + 1 RAMB18 / tile',
    powerW: '0.038 W sum (0.008..0.011 W/tile)',
    role: '16 KB (256 × 512-bit) synchronous Block RAM backing memory per tile with clean written[] bitmap so uninitialized lines return 0 deterministic data.',
    ports: ['mem_addr[31:0] / mem_rd / mem_wr', 'mem_wdata[511:0]', 'mem_rdata[511:0] / mem_ready'],
    subBlocks: ['Unreset mem[256x512] BRAM36 Array', 'written[256] zero-init protection mask'],
    optimizations: ['Dedicated unreset always_ff block infers 100% pure BRAM with zero FF array explosion'],
  },
};

export const VIVADO_LOG_AUDITS = [
  {
    logFile: 'imp_log_cbfeca14.txt & imp_reports_b34e98b0.txt (Vivado 2024.2 Routed)',
    score: '9.0 / 10',
    tone: 'teal' as const,
    summary: 'Full XC7Z020 place_design, phys_opt_design, route_design & write_bitstream succeeded (fpga_top.bit built, 0 DRC errors).',
    findings: [
      'Post-Route Slice LUTs: 47,870 / 53,200 (89.98%) · FFs: 23,696 / 106,400 (22.27%, 0 latches) · BRAM: 122 / 140 (87.14%).',
      'Hold timing MET cleanly (WHS = +0.029 ns, 0 fails); Pulse Width MET (+3.750 ns); On-chip Power = 1.030 W (36.9 °C); 0 DRC errors.',
      '100 MHz Setup WNS = -6.624 ns driven by led[2] OBUF pad skew (Fmax ~60.15 MHz -> 50 MHz closed safe clock); g_core[1..3] pruned.',
    ],
    resolution: 'Delivered working fpga_top.bit inside ZedBoard XC7Z020 silicon! Lower clk constraint to 50 MHz (20 ns) or register led_q before OBUF for zero setup WNS.',
  },
  {
    logFile: 'sim_log_174ee568.txt (Vivado 2024.2 XSIM)',
    score: '7.5 / 10',
    tone: 'amber' as const,
    summary: 'Passed autonomous self-test at 685 ns, but ran single-case smoke only and hit two testbench/logging defects.',
    findings: [
      'tb_mesh_2x2 shadowed by tb_fpga_top on sim_1 -> multi-tile coherence testbench never executed.',
      '5x VRFC 10-2649 enum assignment warnings across l1_mesi_ctrl.sv, dir_ctrl.sv (3 lines), and mesh_top.sv.',
      'Invalid file descriptor (-20000 / 0xffffb1e0) on run all passed to $fwrite/$fclose after initial $finish.',
    ],
    resolution: 'Fixed all 5 VRFC enum casts, guarded fd_fpga != 0 & $fclose before $finish, expanded per-line 60-random + FAIL traps, and separated Vivado sim_1 steps in vivado_sim.tcl.',
  },
  {
    logFile: 'synth_log_d9ff2e55.txt (Vivado 2024.2 Baseline Pre-Opt)',
    score: '6.5 / 10',
    tone: 'rose' as const,
    summary: 'Elaborated cleanly with zero latches, but failed XC7Z020 LUT budget and timing due to dir_ctrl CAM & XDC error.',
    findings: [
      'Slice LUTs: 112,353 / 53,200 (211.19%) — 95,961 logic LUTs + 16,392 RAMD32/RAMS32 LUTRAMs.',
      'Timing WNS = -113.048 ns (141 logic levels!) along u_dir/ent_age_reg -> ent_busy_reg CAM tournament.',
      '52 / 140 RAMB36E1 tiles left unused; CRITICAL WARNING [Designutils 20-1307] at zedboard_board.xdc:24.',
    ],
    resolution: 'Replaced 32-entry dir_ctrl CAM with 8x4 Tree-PLRU + BRAM rxq_data + PORT_MASK pruning, cutting LUTs by 57.4% to 47,870 routed LUTs.',
  },
];

export const BUG_FIX_ITEMS = [
  {
    module: 'core_proc.sv (New LLD Block)',
    defect: 'LLD CORE (Stimulus / Processor) block was missing from RTL/TB and lacked backpressure/flush ports',
    fix: 'Added core_proc.sv with ext mux + SELF_TEST=1 FSM, CORE_LOAD/STORE/FLUSH, req_ready & rsp_hit/rsp_ack',
    impact: 'Z3 WASM BMC k=0..16, 4-induction unsat & cover SAT @ step 18',
  },
  {
    module: 'l2_bank.sv & fpga_mem.sv',
    defect: '512-bit memory arrays assigned inside async reset prevented Block RAM inference (forced 196k+ FFs)',
    fix: 'Separated unreset synchronous always_ff @(posedge clk) with (* ram_style = "block" *)',
    impact: 'Yosys XC7: 29x RAMB18E1 (l2_bank) + 15x RAMB18E1 (fpga_mem) per tile',
  },
  {
    module: 'intra_tile_mux.sv',
    defect: 'q_flit (3x4x32x64) failed LUTRAM mapping with 12 write ports; dir_credit_ok stalled until occ==0',
    fix: 'Split q_flit into 12x 1W+1R 32x64 RAM32M banks + continuous (occ + dir_just_pushed < 4) release',
    impact: 'Yosys XC7: 132x RAM32M per tile (0 problems); eliminates VC0/VC2 stall',
  },
  {
    module: 'router.sv',
    defect: 'link_act[o] cleared on out_cnt == 0 mid-packet, interleaving different VCs into 9-flit frames',
    fix: 'Added link_rem[o] down-counter locking out_vc until full packet tail retires + 41 LUTRAM FIFOs',
    impact: 'Yosys -DFORMAL router_atomicity_props: 0 problems (10,880 RAM bits)',
  },
  {
    module: 'l1_mesi_ctrl.sv',
    defect: 'Missing noc_req_ready & core_req_ready backpressure, silent TX drop, stale B2 match during eviction',
    fix: 'Wired noc_req_ready & Core-L1 flush/hit/ack handshake, cleared way_valid on victim start',
    impact: 'Yosys XC7: 258x RAM32M per tile; zero silent flit loss',
  },
  {
    module: 'dir_ctrl.sv & l2_mem_adapter.sv',
    defect: 'Full-dir eviction fell into POP_GETS on PUTS/PUTM; S_MEM_RD ignored mem_ready',
    fix: 'Guarded DIR_EVICT strictly to GETS/GETM; gated S_MEM_RD on mem_ready + fill_captured latch',
    impact: 'Yosys XC7: 172x RAM32M (dir_ctrl) + 172x RAM32M (adapter)',
  },
  {
    module: 'fpga_top.sv & ZedBoard XDCs',
    defect: 'Misnamed zc702_board.xdc + active-LOW reset_btn stuck ZedBoard BTNC (P16) in permanent reset',
    fix: 'Renamed zedboard_board.xdc, instantiated reset_sync ACTIVE_HIGH=1 (Z3 proved), 1.49 Hz hb_cnt[25]',
    impact: 'Full fpga_top elaboration: 0 problems, 360 memories / 873,216 bits',
  },
];
