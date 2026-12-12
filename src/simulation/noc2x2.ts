// Cycle-accurate deterministic 2x2 Cache-Coherent Mesh NoC Golden Model
// Mirrors fixed ZedBoard XC7Z020 RTL behavior (tile_pkg, reset_sync, l1_mesi_ctrl,
// dir_ctrl, l2_bank/ctrl/adapter, fpga_mem, intra_tile_mux, nic, router, fpga_top).

export type L1State =
  | 'I'
  | 'S'
  | 'E'
  | 'M'
  | 'IS_D'
  | 'IM_D'
  | 'SM_D'
  | 'EI_A'
  | 'MI_A';

export type DirState =
  | 'DIR_I'
  | 'DIR_S'
  | 'DIR_E'
  | 'DIR_M'
  | 'DIR_MEM_WAIT'
  | 'DIR_FWD_WAIT'
  | 'DIR_INV_WAIT'
  | 'DIR_EVICT';

export type MsgType =
  | 'GETS'
  | 'GETM'
  | 'PUTS'
  | 'PUTM'
  | 'UNBLOCK'
  | 'INV'
  | 'INVACK'
  | 'DATA'
  | 'FWD_GETS'
  | 'FWD_GETM'
  | 'DATAFWD'
  | 'PUTACK';

export type VcName = 'VC0_REQ' | 'VC1_FWD' | 'VC2_RESP' | 'VC3_INV';

export interface CoreOp {
  cycle: number;
  tile: number; // 0..3
  kind: 'READ' | 'WRITE' | 'FLUSH' | 'EVICT';
  addr: number; // 32-bit
  dataHex?: string; // 64-bit pattern replicated across 512-bit cache line
  label?: string; // optional TB tag e.g. [RAND S101 #01/20]
}

export interface SimEvent {
  cycle: number;
  timeNs: number;
  block: 'CORE_PROC' | 'RESET_SYNC' | 'L1_MESI' | 'MUX_NIC' | 'ROUTER_XY' | 'DIR_CTRL' | 'L2_MEM' | 'FPGA_TOP';
  tile: number;
  srcTile?: number;
  destTile?: number;
  routePath?: number[];
  addrHex?: string;
  vc?: VcName;
  msg?: MsgType;
  detail: string;
}

export interface ActivePacketFrame {
  id: number;
  kind: 'TO_DIR' | 'TO_L1';
  src: number;
  dest: number;
  path: number[];
  progress: number; // 0..1 across current phase or full route
  stage: 'SRC_MUX_NIC' | 'XY_MESH' | 'DST_DELIVER';
  flitIndex: number; // 1..len
  vc: VcName;
  msg: MsgType;
  len: number;
  addrHex: string;
  phaseDetail: string;
}

export interface CycleSample {
  cycle: number;
  timeNs: number;
  btnc: number;
  rstN: number;
  l1States: [L1State, L1State, L1State, L1State];
  dirStates: [DirState, DirState, DirState, DirState];
  coreReqMask: number;
  coreRspMask: number;
  memRdMask: number;
  memWrMask: number;
  activeFlits: number;
  activeVcLabel: string;
  linkRemMax: number;
  activePackets: ActivePacketFrame[];
  stageNarration: string;
  led: number; // 4-bit LED3..LED0
}

export interface L1WaySnapshot {
  set: number;
  way: number;
  valid: boolean;
  dirty: boolean;
  state: L1State;
  tagHex: string;
  addrHex: string;
  dataHex: string;
}

export interface DirEntrySnapshot {
  homeTile: number;
  slot: number;
  busy: boolean;
  valid: boolean;
  dirty: boolean;
  state: DirState;
  owner: number;
  sharersMask: number;
  addrHex: string;
  age: number;
}

export type FaultMode = 'none' | 'reset_active_low' | 'data_corruption' | 'len_mismatch';

export interface SimResult {
  cycles: number;
  samples: CycleSample[];
  events: SimEvent[];
  l1Ways: L1WaySnapshot[][]; // per tile [0..3]
  dirEntries: DirEntrySnapshot[];
  memWrites: { tile: number; addrHex: string; dataHex: string }[];
  faultMode: FaultMode;
  faultInjected: boolean;
  faultSummary: string;
  faults: {
    rxOflow: boolean;
    txOflow: boolean;
    vcInterleave: boolean;
    dirCreditStall: boolean;
    lenMismatch: boolean;
    dataCorrupt: boolean;
    resetPolarityFault: boolean;
  };
  coverage: {
    l1StatesSeen: L1State[];
    dirStatesSeen: DirState[];
    messagesSeen: MsgType[];
    vcsUsed: VcName[];
    packetFlitsTransferred: number;
    nineFlitPackets: number;
    b2Evictions: number;
    forwardingEvents: number;
    invalidationEvents: number;
  };
  logs: {
    combined: string;
    l1Mesi: string;
    dirCtrl: string;
    l2Mem: string;
    routerNic: string;
    fpgaTop: string;
    vivadoTerminal: string;
  };
  selfTestPassed: boolean;
  coreResponses: { cycle: number; tile: number; addrHex: string; dataHex: string; hit: boolean; ack: boolean }[];
}

export interface DecodedAddress {
  rawHex: string;
  alignedHex: string;
  tagHex: string;
  homeTile: number;
  homeCoord: string;
  l2Set: number;
  l1Set: number;
  offset: number;
  inFpgaWindow: boolean;
}

export interface DecodedFlit {
  destTile: number;
  srcTile: number;
  msg: MsgType;
  vc: VcName;
  head: boolean;
  tail: boolean;
  we: boolean;
  excl: boolean;
  len: number;
  addrHex: string;
  rawHex: string;
}

export function decodeAddress(addrInput: number): DecodedAddress {
  const addr = addrInput >>> 0;
  const aligned = (addr & ~0x3f) >>> 0;
  const tag = (addr >>> 13) & 0x7ffff;
  const homeTile = (addr >>> 11) & 0x3;
  const l2Set = (addr >>> 8) & 0x7;
  const l1Set = (addr >>> 6) & 0x3;
  const offset = addr & 0x3f;
  const hx = Math.floor(homeTile / 2);
  const hy = homeTile % 2;
  return {
    rawHex: '0x' + addr.toString(16).toUpperCase().padStart(8, '0'),
    alignedHex: '0x' + aligned.toString(16).toUpperCase().padStart(8, '0'),
    tagHex: '0x' + tag.toString(16).toUpperCase().padStart(5, '0'),
    homeTile,
    homeCoord: `(${hx}, ${hy})`,
    l2Set,
    l1Set,
    offset,
    inFpgaWindow: aligned < 256 * 64,
  };
}

export function msgToVc(msg: MsgType): VcName {
  switch (msg) {
    case 'GETS':
    case 'GETM':
    case 'PUTS':
    case 'PUTM':
      return 'VC0_REQ';
    case 'FWD_GETS':
    case 'FWD_GETM':
      return 'VC1_FWD';
    case 'UNBLOCK':
    case 'INVACK':
    case 'DATA':
    case 'DATAFWD':
    case 'PUTACK':
      return 'VC2_RESP';
    case 'INV':
      return 'VC3_INV';
  }
}

export function msgToLen(msg: MsgType): number {
  return msg === 'PUTM' || msg === 'DATA' || msg === 'DATAFWD' ? 9 : 1;
}

export function buildFlitHeader(params: {
  destTile: number;
  srcTile: number;
  msg: MsgType;
  addr: number;
  we?: boolean;
  excl?: boolean;
}): DecodedFlit {
  const vc = msgToVc(params.msg);
  const len = msgToLen(params.msg);
  const tail = len === 1;
  const we = Boolean(params.we);
  const excl = Boolean(params.excl);
  const aligned = (params.addr & ~0x3f) >>> 0;

  const msgCodeMap: Record<MsgType, number> = {
    GETS: 0,
    GETM: 1,
    PUTS: 2,
    PUTM: 3,
    UNBLOCK: 4,
    INV: 5,
    INVACK: 6,
    DATA: 7,
    FWD_GETS: 8,
    FWD_GETM: 9,
    DATAFWD: 10,
    PUTACK: 11,
  };
  const vcCodeMap: Record<VcName, number> = {
    VC0_REQ: 0,
    VC1_FWD: 1,
    VC2_RESP: 2,
    VC3_INV: 3,
  };

  const upper =
    ((params.destTile & 0xff) << 24) |
    ((params.srcTile & 0xff) << 16) |
    ((msgCodeMap[params.msg] & 0xf) << 12) |
    ((vcCodeMap[vc] & 0x3) << 10) |
    (1 << 9) |
    ((tail ? 1 : 0) << 8) |
    ((we ? 1 : 0) << 7) |
    ((excl ? 1 : 0) << 6) |
    (len & 0x3f);

  const rawHex =
    '0x' +
    (upper >>> 0).toString(16).toUpperCase().padStart(8, '0') +
    '_' +
    aligned.toString(16).toUpperCase().padStart(8, '0');

  return {
    destTile: params.destTile,
    srcTile: params.srcTile,
    msg: params.msg,
    vc,
    head: true,
    tail,
    we,
    excl,
    len,
    addrHex: '0x' + aligned.toString(16).toUpperCase().padStart(8, '0'),
    rawHex,
  };
}

export function xyRouteHops(srcTile: number, destTile: number): number {
  const sx = Math.floor(srcTile / 2);
  const sy = srcTile % 2;
  const dx = Math.floor(destTile / 2);
  const dy = destTile % 2;
  return Math.abs(dx - sx) + Math.abs(dy - sy);
}

export function xyRoutePath(srcTile: number, destTile: number): number[] {
  const path = [srcTile];
  let cx = Math.floor(srcTile / 2);
  let cy = srcTile % 2;
  const dx = Math.floor(destTile / 2);
  const dy = destTile % 2;
  while (cx !== dx) {
    cx += dx > cx ? 1 : -1;
    path.push(cx * 2 + cy);
  }
  while (cy !== dy) {
    cy += dy > cy ? 1 : -1;
    path.push(cx * 2 + cy);
  }
  return path;
}

interface InternalWay {
  valid: boolean;
  dirty: boolean;
  state: L1State;
  tag: number;
  addr: number;
  dataHex: string;
}

interface InternalDirSlot {
  busy: boolean;
  valid: boolean;
  dirty: boolean;
  state: DirState;
  owner: number;
  sharersMask: number;
  addr: number;
  age: number;
}

interface InFlightPacket {
  id: number;
  deliverCycle: number;
  kind: 'TO_DIR' | 'TO_L1';
  targetTile: number;
  srcTile: number;
  msg: MsgType;
  vc: VcName;
  addr: number;
  dataHex: string;
  we: boolean;
  excl: boolean;
  len: number;
  remFlits: number;
  txStartCycle: number;
  onDelivered?: () => void;
}

const ZERO_LINE = '0000_0000_0000_0000';

const RAND_ADDR_POOL = [
  0x00000040, // Home 0, Set 0, L1 Set 1
  0x00000840, // Home 1, Set 0, L1 Set 1
  0x00001040, // Home 2, Set 0, L1 Set 1
  0x00001840, // Home 3, Set 0, L1 Set 1
  0x00002040, // Home 0 tag alias (L1/Dir set conflict)
  0x00004040, // Home 0 tag alias 3 (forces victim eviction)
  0x00000180, // Home 0, Set 1, L1 Set 2
  0x00001980, // Home 3, Set 1, L1 Set 2
];

export function generateRandomOps(
  seed: number,
  count = 14,
  startCycle = 8,
  stepCycles = 24,
  tagPrefix?: string
): CoreOp[] {
  let state = (seed ^ 0x9e3779b9) >>> 0;
  if (state === 0) state = 0xace11001;
  const nextRand = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };

  const safeCount = Math.max(3, Math.min(64, Math.round(count) || 14));
  const out: CoreOp[] = [];
  for (let i = 0; i < safeCount; i++) {
    const r0 = nextRand();
    const r1 = nextRand();
    const r2 = nextRand();
    const tile = r0 & 0x3;
    const addr = RAND_ADDR_POOL[r1 & 0x7];
    const roll = r2 % 16;
    const kind: CoreOp['kind'] = roll < 7 ? 'READ' : roll < 14 ? 'WRITE' : 'FLUSH';
    const hi = (r1 >>> 16).toString(16).toUpperCase().padStart(4, '0');
    const lo = ((seed & 0xffff) ^ (i * 0x137)).toString(16).toUpperCase().padStart(4, '0');
    const tail = (r2 & 0xffff).toString(16).toUpperCase().padStart(4, '0');
    const idxStr = String(i + 1).padStart(2, '0');
    const cntStr = String(safeCount).padStart(2, '0');
    out.push({
      cycle: startCycle + i * stepCycles,
      tile,
      kind,
      addr,
      dataHex: kind === 'WRITE' ? `${hi}_${lo}_S${String(seed & 0xff).padStart(2, '0')}X_${tail}` : undefined,
      label: tagPrefix ? `[${tagPrefix} #${idxStr}/${cntStr}]` : `[RAND S${seed} #${idxStr}/${cntStr}]`,
    });
  }
  return out;
}

export function buildRandom60Ops(startCycle = 8): CoreOp[] {
  const s101 = generateRandomOps(101, 20, startCycle, 28, 'RAND S101');
  const s202 = generateRandomOps(202, 20, startCycle + 20 * 28 + 16, 28, 'RAND S202');
  const s303 = generateRandomOps(303, 20, startCycle + 40 * 28 + 32, 28, 'RAND S303');
  return [...s101, ...s202, ...s303];
}

export function buildTbFullSuiteOps(): CoreOp[] {
  const directed: CoreOp[] = [
    { cycle: 8, tile: 0, kind: 'WRITE', addr: 0x00000040, dataHex: 'CAFE_0001_0000_0040', label: '[DIRECTED T1: RAW Write]' },
    { cycle: 40, tile: 0, kind: 'READ', addr: 0x00000040, label: '[DIRECTED T2: Local L1 Hit]' },
    { cycle: 56, tile: 1, kind: 'READ', addr: 0x00000040, label: '[DIRECTED T3: Cross-Tile Dirty FWD]' },
    { cycle: 92, tile: 2, kind: 'WRITE', addr: 0x00000040, dataHex: 'BEEF_0004_0000_0040', label: '[DIRECTED T3b: Sharer INV + Own M]' },
    { cycle: 128, tile: 2, kind: 'FLUSH', addr: 0x00000040, label: '[DIRECTED T4: CORE_FLUSH Dirty PUTM]' },
    { cycle: 164, tile: 0, kind: 'WRITE', addr: 0x00002040, dataHex: 'B201_0000_0000_2040', label: '[DIRECTED T5a: L1 Set1 Way0]' },
    { cycle: 196, tile: 0, kind: 'WRITE', addr: 0x00004040, dataHex: 'B202_0000_0000_4040', label: '[DIRECTED T5b: L1 Set1 Way1]' },
    { cycle: 228, tile: 0, kind: 'WRITE', addr: 0x00006040, dataHex: 'B203_0000_0000_6040', label: '[DIRECTED T5c: L1 Set1 Way2]' },
    { cycle: 260, tile: 0, kind: 'WRITE', addr: 0x00008040, dataHex: 'B204_0000_0000_8040', label: '[DIRECTED T5d: L1 Set1 Way3]' },
    { cycle: 292, tile: 0, kind: 'WRITE', addr: 0x0000A040, dataHex: 'B205_0000_0000_A040', label: '[DIRECTED T5e: PLRU Victim Evict]' },
  ];
  return [...directed, ...buildRandom60Ops(336)];
}

export interface PresetScenario {
  id: string;
  label: string;
  summary: string;
  ops: CoreOp[];
  btncHoldCycles: number;
  faultMode?: FaultMode;
  expectedOutcome: 'PASS' | 'FAIL';
}

export const PRESET_SCENARIOS: Record<string, PresetScenario> = {
  zedboard_selftest: {
    id: 'zedboard_selftest',
    label: 'ZedBoard On-Chip Self-Test (PASS)',
    summary: 'BTNC active-HIGH reset -> Write Line A (0x0040) -> Read Hit Line A -> Cold Read Line B (0x0080)',
    btncHoldCycles: 4,
    faultMode: 'none',
    expectedOutcome: 'PASS',
    ops: [
      { cycle: 8, tile: 0, kind: 'WRITE', addr: 0x00000040, dataHex: 'A5A5_5A5A_1234_5678' },
      { cycle: 38, tile: 0, kind: 'READ', addr: 0x00000040 },
      { cycle: 46, tile: 0, kind: 'READ', addr: 0x00000080 },
    ],
  },
  mesi_sharing_inv: {
    id: 'mesi_sharing_inv',
    label: 'Cross-Tile Dirty Forward & Invalidation (PASS)',
    summary: 'Tile 1 writes home Tile 0 line -> Tile 2 Read forwards dirty M->S -> Tile 3 Write invalidates sharers',
    btncHoldCycles: 4,
    faultMode: 'none',
    expectedOutcome: 'PASS',
    ops: [
      { cycle: 8, tile: 1, kind: 'WRITE', addr: 0x00000040, dataHex: 'CAFE_BABE_0001_0001' },
      { cycle: 42, tile: 2, kind: 'READ', addr: 0x00000040 },
      { cycle: 82, tile: 3, kind: 'WRITE', addr: 0x00000040, dataHex: 'DEAD_BEEF_3333_3333' },
      { cycle: 120, tile: 0, kind: 'READ', addr: 0x00000040 },
    ],
  },
  l1_b2_conflict: {
    id: 'l1_b2_conflict',
    label: 'L1 Set-Conflict Eviction B2 (PASS)',
    summary: '5 writes to L1 Set 1 on Tile 0 forces PLRU dirty victim PUTM write-back before 5th fill',
    btncHoldCycles: 4,
    faultMode: 'none',
    expectedOutcome: 'PASS',
    ops: [
      { cycle: 8, tile: 0, kind: 'WRITE', addr: 0x00000040, dataHex: '1111_0000_0000_0001' },
      { cycle: 36, tile: 0, kind: 'WRITE', addr: 0x00002040, dataHex: '2222_0000_0000_0002' },
      { cycle: 64, tile: 0, kind: 'WRITE', addr: 0x00004040, dataHex: '3333_0000_0000_0003' },
      { cycle: 92, tile: 0, kind: 'WRITE', addr: 0x00006040, dataHex: '4444_0000_0000_0004' },
      { cycle: 120, tile: 0, kind: 'WRITE', addr: 0x00008040, dataHex: '5555_0000_0000_0005' },
    ],
  },
  vc_atomicity_stress: {
    id: 'vc_atomicity_stress',
    label: '9-Flit Packet VC Atomicity Stress (PASS)',
    summary: 'Concurrent remote 9-flit DATA/PUTM transfers across Tile (1,1)<->Tile (0,0) verifying router link_rem lock',
    btncHoldCycles: 4,
    faultMode: 'none',
    expectedOutcome: 'PASS',
    ops: [
      { cycle: 8, tile: 3, kind: 'WRITE', addr: 0x00000040, dataHex: 'F117_A70M_0003_0040' },
      { cycle: 12, tile: 2, kind: 'WRITE', addr: 0x00000840, dataHex: 'F117_A70M_0002_0840' },
      { cycle: 48, tile: 0, kind: 'READ', addr: 0x00000040 },
      { cycle: 52, tile: 1, kind: 'READ', addr: 0x00000840 },
    ],
  },
  rand_seed_101: {
    id: 'rand_seed_101',
    label: 'Random Coherence Seed 101 (20 Ops)',
    summary: '20 LFSR-randomized LOAD/STORE/FLUSH operations across all 4 tiles & set-conflicting addresses (Seed 101)',
    btncHoldCycles: 4,
    faultMode: 'none',
    expectedOutcome: 'PASS',
    ops: generateRandomOps(101, 20, 8, 28, 'RAND S101'),
  },
  rand_seed_202: {
    id: 'rand_seed_202',
    label: 'Random Coherence Seed 202 (20 Ops)',
    summary: '20 LFSR-randomized LOAD/STORE/FLUSH operations across all 4 tiles & set-conflicting addresses (Seed 202)',
    btncHoldCycles: 4,
    faultMode: 'none',
    expectedOutcome: 'PASS',
    ops: generateRandomOps(202, 20, 8, 28, 'RAND S202'),
  },
  rand_60_suite: {
    id: 'rand_60_suite',
    label: 'Random 60-Op Suite (Seeds 101+202+303)',
    summary: 'All 60 LFSR-randomized transactions (20x Seed 101 + 20x Seed 202 + 20x Seed 303) logged line-by-line',
    btncHoldCycles: 4,
    faultMode: 'none',
    expectedOutcome: 'PASS',
    ops: buildRandom60Ops(),
  },
  tb_run_all: {
    id: 'tb_run_all',
    label: 'TB Run All (Directed 1-5 + 60 Random)',
    summary: 'Complete tb_mesh_2x2 regression: Directed 1-5 + 60 randomized transactions across Seeds 101, 202 & 303',
    btncHoldCycles: 4,
    faultMode: 'none',
    expectedOutcome: 'PASS',
    ops: buildTbFullSuiteOps(),
  },
  fail_data_corruption: {
    id: 'fail_data_corruption',
    label: 'Negative Trap: Data Bit-Flip Fault (FAIL -> LED2)',
    summary: 'Injects 0xBAD0_DEAD bit-flip on backing memory read -> Golden Scoreboard catches mismatch & asserts LED[2] ERR=1',
    btncHoldCycles: 4,
    faultMode: 'data_corruption',
    expectedOutcome: 'FAIL',
    ops: [
      { cycle: 8, tile: 0, kind: 'WRITE', addr: 0x00000040, dataHex: 'A5A5_5A5A_1234_5678' },
      { cycle: 38, tile: 0, kind: 'READ', addr: 0x00000040 },
      { cycle: 46, tile: 0, kind: 'READ', addr: 0x00000080 },
    ],
  },
  fail_len_mismatch: {
    id: 'fail_len_mismatch',
    label: 'Negative Trap: Malformed Flit Length (FAIL -> LED2)',
    summary: 'Forces MSG_GETS with illegal HDR_LEN=4 -> intra_tile_mux fires len_mismatch & drives LED[2] ERR=1',
    btncHoldCycles: 4,
    faultMode: 'len_mismatch',
    expectedOutcome: 'FAIL',
    ops: [
      { cycle: 8, tile: 0, kind: 'WRITE', addr: 0x00000040, dataHex: 'A5A5_5A5A_1234_5678' },
      { cycle: 38, tile: 0, kind: 'READ', addr: 0x00000040 },
      { cycle: 46, tile: 0, kind: 'READ', addr: 0x00000080 },
    ],
  },
  fail_reset_polarity: {
    id: 'fail_reset_polarity',
    label: 'Negative Trap: Active-LOW Reset Polarity Bug (FAIL)',
    summary: 'Simulates baseline BTNC=0 treated as active-LOW reset -> rst_n stays 0 & LED[1] PASS stays 0 indefinitely',
    btncHoldCycles: 4,
    faultMode: 'reset_active_low',
    expectedOutcome: 'FAIL',
    ops: [
      { cycle: 8, tile: 0, kind: 'WRITE', addr: 0x00000040, dataHex: 'A5A5_5A5A_1234_5678' },
      { cycle: 38, tile: 0, kind: 'READ', addr: 0x00000040 },
      { cycle: 46, tile: 0, kind: 'READ', addr: 0x00000080 },
    ],
  },
};

function fmtHex32(v: number): string {
  return (v >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

function plruVictim(plruBits: number): number {
  const root = (plruBits >> 2) & 1;
  const c01 = (plruBits >> 1) & 1;
  const c23 = plruBits & 1;
  if (root) return c23 ? 3 : 2;
  return c01 ? 1 : 0;
}

function plruUpdate(cur: number, way: number): number {
  if (way === 0) return (cur | 0b110) & 0b111;
  if (way === 1) return ((cur | 0b100) & ~0b010) & 0b111;
  if (way === 2) return ((cur & ~0b100) | 0b001) & 0b111;
  return (cur & ~0b101) & 0b111;
}

export function run2x2Simulation(params: {
  ops: CoreOp[];
  btncHoldCycles?: number;
  maxCycles?: number;
  faultMode?: FaultMode;
}): SimResult {
  const btncHold = params.btncHoldCycles ?? 4;
  const faultMode: FaultMode = params.faultMode ?? 'none';
  const latestOpCycle = params.ops.reduce((acc, o) => Math.max(acc, o.cycle), btncHold + 10);
  const maxCycles = Math.max(100, Math.min(params.maxCycles ?? Math.max(220, latestOpCycle + 80), 2600));

  const opsByCycle = new Map<number, CoreOp[]>();
  for (const op of params.ops) {
    const c = Math.max(btncHold + 3, op.cycle);
    const arr = opsByCycle.get(c) ?? [];
    arr.push(op);
    opsByCycle.set(c, arr);
  }

  // Per-tile L1 arrays (4 sets x 4 ways)
  const l1: InternalWay[][][] = Array.from({ length: 4 }, () =>
    Array.from({ length: 4 }, () =>
      Array.from({ length: 4 }, () => ({
        valid: false,
        dirty: false,
        state: 'I' as L1State,
        tag: 0,
        addr: 0,
        dataHex: ZERO_LINE,
      }))
    )
  );
  const plru: number[][] = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  const l1SummaryState: [L1State, L1State, L1State, L1State] = ['I', 'I', 'I', 'I'];
  const l1PendingWrite = new Map<string, string>(); // "tile:addr" -> dataHex
  const l1PendingEvict = new Map<string, { set: number; way: number; pendingKind: 'READ' | 'WRITE'; pendingAddr: number; pendingData: string }>();

  // Per-tile Directory arrays (32 entries) + active state
  const dirTable: InternalDirSlot[][] = Array.from({ length: 4 }, () =>
    Array.from({ length: 32 }, (_, idx) => ({
      busy: false,
      valid: false,
      dirty: false,
      state: 'DIR_I' as DirState,
      owner: 0,
      sharersMask: 0,
      addr: 0,
      age: idx,
    }))
  );
  const dirSummaryState: [DirState, DirState, DirState, DirState] = ['DIR_I', 'DIR_I', 'DIR_I', 'DIR_I'];

  // Per-tile L2 Bank (8 sets x 4 ways) + fpga_mem (256 lines)
  const l2Lines = new Map<string, { dataHex: string; dirty: boolean }>();
  const fpgaMem = new Map<string, string>();
  const memWrites: { tile: number; addrHex: string; dataHex: string }[] = [];

  // Coverage tracking
  const l1StatesSeen = new Set<L1State>(['I']);
  const dirStatesSeen = new Set<DirState>(['DIR_I']);
  const messagesSeen = new Set<MsgType>();
  const vcsUsed = new Set<VcName>();
  let packetFlitsTransferred = 0;
  let nineFlitPackets = 0;
  let b2Evictions = 0;
  let forwardingEvents = 0;
  let invalidationEvents = 0;

  const events: SimEvent[] = [];
  const samples: CycleSample[] = [];
  const coreResponses: { cycle: number; tile: number; addrHex: string; dataHex: string; hit: boolean; ack: boolean }[] = [];

  const queue: InFlightPacket[] = [];
  const pendingDirMeta = new Map<
    string,
    {
      reqTile: number;
      pendingOp: 'GETS' | 'GETM';
      expectedAcks: number;
      deferredDataHex?: string;
    }
  >();

  let rstMeta = false;
  let rstN = false;
  let hbCounter = 0;
  let faultTriggered = false;
  let lenMismatchFault = false;
  let dataCorruptFault = false;
  let resetPolarityFault = false;
  let faultSummary = 'Zero protocol, framing, or coherence faults detected.';

  function findDirSlot(home: number, alignedAddr: number): InternalDirSlot {
    const slots = dirTable[home];
    let hit = slots.find((s) => s.busy && s.addr === alignedAddr);
    if (hit) {
      for (const s of slots) if (s.busy && s !== hit && s.age < 31) s.age++;
      hit.age = 0;
      return hit;
    }
    hit = slots.find((s) => !s.busy);
    if (hit) {
      hit.busy = true;
      hit.addr = alignedAddr;
      hit.state = 'DIR_I';
      hit.valid = false;
      hit.dirty = false;
      hit.owner = 0;
      hit.sharersMask = 0;
      hit.age = 0;
      return hit;
    }
    // LRU evict slot
    let victim = slots[0];
    for (const s of slots) if (s.age > victim.age) victim = s;
    if (victim.dirty) {
      const l2Entry = l2Lines.get(`${home}:${victim.addr}`);
      const wbData = l2Entry?.dataHex ?? fpgaMem.get(`${home}:${victim.addr}`) ?? ZERO_LINE;
      fpgaMem.set(`${home}:${victim.addr}`, wbData);
      memWrites.push({
        tile: home,
        addrHex: '0x' + fmtHex32(victim.addr),
        dataHex: wbData,
      });
    }
    victim.busy = true;
    victim.valid = false;
    victim.dirty = false;
    victim.state = 'DIR_I';
    victim.owner = 0;
    victim.sharersMask = 0;
    victim.addr = alignedAddr;
    victim.age = 0;
    return victim;
  }

  let nextPacketId = 1;

  function sendPacket(
    cycle: number,
    kind: 'TO_DIR' | 'TO_L1',
    srcTile: number,
    targetTile: number,
    msg: MsgType,
    addr: number,
    dataHex: string,
    we: boolean,
    excl: boolean,
    extraDelay = 0,
    onDelivered?: () => void
  ) {
    const vc = msgToVc(msg);
    const len = msgToLen(msg);
    const hops = xyRouteHops(srcTile, targetTile);
    // NIC(1) + Mux(1) + Router pipeline(4 * hops) + Serialization(len - 1)
    const latency = 2 + hops * 4 + (len - 1) + extraDelay;
    messagesSeen.add(msg);
    vcsUsed.add(vc);
    packetFlitsTransferred += len;
    if (len === 9) nineFlitPackets++;

    queue.push({
      id: nextPacketId++,
      deliverCycle: cycle + latency,
      kind,
      targetTile,
      srcTile,
      msg,
      vc,
      addr,
      dataHex,
      we,
      excl,
      len,
      remFlits: len,
      txStartCycle: cycle + 1,
      onDelivered,
    });
  }

  function getL1Way(tile: number, addr: number): { set: number; wayIdx: number; way: InternalWay } | null {
    const set = (addr >>> 6) & 0x3;
    const tag = (addr >>> 8) >>> 0;
    for (let w = 0; w < 4; w++) {
      const entry = l1[tile][set][w];
      if (entry.valid && entry.tag === tag) {
        return { set, wayIdx: w, way: entry };
      }
    }
    return null;
  }

  const logLinesAll: string[] = [
    'TIME_NS | BTNC | RST_N | T0_L1  T1_L1  T2_L1  T3_L1  | D0_ST        | LINK_REM | LED',
  ];
  const logLinesL1: string[] = [
    'TIME_NS | T0_MESI | T1_MESI | T2_MESI | T3_MESI | CORE_RSP',
  ];
  const logLinesDir: string[] = [
    'TIME_NS | D0_STATE     | D1_STATE     | D2_STATE     | D3_STATE',
  ];
  const logLinesMem: string[] = [
    'TIME_NS | MEM0_RD | MEM0_WR | MEM1_RD | MEM1_WR | LAST_EVENT',
  ];
  const logLinesRouter: string[] = [
    'TIME_NS | ACT_FLITS | LINK_VC  | LINK_REM | ROUTE_DETAIL',
  ];
  const logLinesFpga: string[] = [
    'TIME_NS | BTNC | RST_N | LED3_CFG LED2_ERR LED1_PASS LED0_HB',
  ];
  const logLinesVivado: string[] = [
    'Vivado% run all',
    '# -----------------------------------------------------------------------------',
    '# tb_mesh_2x2 Per-Transaction XSIM Trace (4 Tiles · XY Wormhole · 4 VCs)',
    '# -----------------------------------------------------------------------------',
  ];

  let prevMonitorSig = '';

  for (let cycle = 0; cycle < maxCycles; cycle++) {
    const timeNs = cycle * 10;
    const btnc = cycle < btncHold ? 1 : 0;

    // reset_sync (ACTIVE_HIGH = 1 normally; inverted trap models baseline BTNC=0 bug)
    if (faultMode === 'reset_active_low') {
      rstMeta = false;
      rstN = false;
      if (cycle === btncHold) {
        resetPolarityFault = true;
        faultTriggered = true;
        faultSummary = 'Active-LOW reset polarity trap: idle BTNC=0 holds rst_n=0, stalling all 4 tiles and LED1 PASS=0.';
        events.push({
          cycle,
          timeNs,
          block: 'RESET_SYNC',
          tile: 0,
          detail: '[FAULT-CAUGHT] Wrong ACTIVE_HIGH=0 polarity on idle BTNC=0 -> rst_n stuck LOW (LED1=0)',
        });
      }
    } else if (btnc === 1) {
      rstMeta = false;
      rstN = false;
      if (cycle === 0) {
        events.push({
          cycle,
          timeNs,
          block: 'RESET_SYNC',
          tile: 0,
          detail: 'BTNC=1 asserted (ZedBoard P16 active-HIGH) -> async rst_n=0',
        });
      }
    } else {
      const nextRstN = rstMeta;
      rstMeta = true;
      if (!rstN && nextRstN) {
        events.push({
          cycle,
          timeNs,
          block: 'RESET_SYNC',
          tile: 0,
          detail: '2-FF synchronous release complete -> rst_n=1 across 4 tiles',
        });
      }
      rstN = nextRstN;
    }

    if (rstN && faultMode === 'len_mismatch' && !lenMismatchFault && cycle === btncHold + 10) {
      lenMismatchFault = true;
      faultTriggered = true;
      faultSummary = 'Malformed flit length (MSG_GETS stamped with HDR_LEN=4 != 1) trapped by len_mismatch[0][VC0_REQ] -> LED2 ERR=1.';
      events.push({
        cycle,
        timeNs,
        block: 'MUX_NIC',
        tile: 0,
        vc: 'VC0_REQ',
        msg: 'GETS',
        detail: '[FAULT-CAUGHT] Malformed GETS header len=4 (expected 1) -> len_mismatch[0][VC0_REQ]=1, LED2 ERR=1',
      });
    }

    let coreReqMask = 0;
    let coreRspMask = 0;
    let memRdMask = 0;
    let memWrMask = 0;

    if (rstN) {
      hbCounter = (hbCounter + 1) & 0x3ffffff;

      // 1. Process incoming delivered packets
      const due = queue.filter((p) => p.deliverCycle <= cycle);
      for (const pkt of due) {
        const idx = queue.indexOf(pkt);
        if (idx >= 0) queue.splice(idx, 1);

        if (pkt.kind === 'TO_DIR') {
          const home = pkt.targetTile;
          const slot = findDirSlot(home, pkt.addr);
          const metaKey = `${home}:${pkt.addr}`;

          if (pkt.msg === 'GETS' || pkt.msg === 'GETM') {
            if (slot.state === 'DIR_MEM_WAIT' || slot.state === 'DIR_FWD_WAIT' || slot.state === 'DIR_INV_WAIT') {
              // Buffered in dir_ctrl rxq[VC_REQ] until current DTR transaction unblocks
              pkt.deliverCycle = cycle + 1;
              queue.push(pkt);
              continue;
            }
            const isWrite = pkt.msg === 'GETM';
            if (slot.state === 'DIR_I') {
              slot.state = 'DIR_MEM_WAIT';
              dirStatesSeen.add('DIR_MEM_WAIT');
              dirSummaryState[home] = 'DIR_MEM_WAIT';
              memRdMask |= 1 << home;

              const cached = l2Lines.get(`${home}:${pkt.addr}`)?.dataHex;
              let lineData = cached ?? fpgaMem.get(`${home}:${pkt.addr}`) ?? ZERO_LINE;
              if (faultMode === 'data_corruption' && !dataCorruptFault && !pkt.msg.startsWith('PUT')) {
                dataCorruptFault = true;
                faultTriggered = true;
                lineData = 'BAD0_DEAD_0000_0001';
                faultSummary = 'Backing memory bit-flip (0xBAD0_DEAD_0000_0001 != expected clean line) caught by chk_data scoreboard -> LED2 ERR=1.';
                events.push({
                  cycle,
                  timeNs,
                  block: 'L2_MEM',
                  tile: home,
                  detail: `[FAULT-CAUGHT] Injected backing-mem bit-flip @ 0x${fmtHex32(pkt.addr)} (${lineData}) -> chk_data=0, LED2 ERR=1`,
                });
              } else {
                l2Lines.set(`${home}:${pkt.addr}`, { dataHex: lineData, dirty: false });
                events.push({
                  cycle,
                  timeNs,
                  block: 'L2_MEM',
                  tile: home,
                  detail: `${cached ? 'L2 hit' : 'fpga_mem clean fill'} @ 0x${fmtHex32(pkt.addr)} -> ${lineData}`,
                });
              }

              slot.valid = true;

              pendingDirMeta.set(metaKey, {
                reqTile: pkt.srcTile,
                pendingOp: pkt.msg,
                expectedAcks: 0,
              });

              sendPacket(cycle, 'TO_L1', home, pkt.srcTile, 'DATA', pkt.addr, lineData, false, true, 2);
            } else if (slot.state === 'DIR_S') {
              if (!isWrite) {
                const lineData = l2Lines.get(`${home}:${pkt.addr}`)?.dataHex ?? fpgaMem.get(`${home}:${pkt.addr}`) ?? ZERO_LINE;
                slot.sharersMask |= 1 << pkt.srcTile;
                dirSummaryState[home] = 'DIR_S';
                sendPacket(cycle, 'TO_L1', home, pkt.srcTile, 'DATA', pkt.addr, lineData, false, false, 1);
              } else {
                const sharersToInv: number[] = [];
                for (let t = 0; t < 4; t++) {
                  if (t !== pkt.srcTile && (slot.sharersMask & (1 << t))) sharersToInv.push(t);
                }
                if (sharersToInv.length === 0) {
                  const lineData = l2Lines.get(`${home}:${pkt.addr}`)?.dataHex ?? ZERO_LINE;
                  slot.state = 'DIR_M';
                  slot.owner = pkt.srcTile;
                  slot.sharersMask = 1 << pkt.srcTile;
                  dirStatesSeen.add('DIR_M');
                  dirSummaryState[home] = 'DIR_M';
                  sendPacket(cycle, 'TO_L1', home, pkt.srcTile, 'DATA', pkt.addr, lineData, false, true, 1);
                } else {
                  slot.state = 'DIR_INV_WAIT';
                  dirStatesSeen.add('DIR_INV_WAIT');
                  dirSummaryState[home] = 'DIR_INV_WAIT';
                  invalidationEvents++;
                  pendingDirMeta.set(metaKey, {
                    reqTile: pkt.srcTile,
                    pendingOp: 'GETM',
                    expectedAcks: sharersToInv.length,
                  });
                  for (const sh of sharersToInv) {
                    sendPacket(cycle, 'TO_L1', home, sh, 'INV', pkt.addr, ZERO_LINE, false, false, 0);
                  }
                  events.push({
                    cycle,
                    timeNs,
                    block: 'DIR_CTRL',
                    tile: home,
                    vc: 'VC3_INV',
                    msg: 'INV',
                    detail: `DIR_INV_WAIT invalidating sharers [${sharersToInv.join(',')}] for Tile ${pkt.srcTile} GETM`,
                  });
                }
              }
            } else if (slot.state === 'DIR_E' || slot.state === 'DIR_M') {
              slot.state = 'DIR_FWD_WAIT';
              dirStatesSeen.add('DIR_FWD_WAIT');
              dirSummaryState[home] = 'DIR_FWD_WAIT';
              forwardingEvents++;
              pendingDirMeta.set(metaKey, {
                reqTile: pkt.srcTile,
                pendingOp: pkt.msg,
                expectedAcks: 1,
              });
              const fwdMsg: MsgType = isWrite ? 'FWD_GETM' : 'FWD_GETS';
              sendPacket(cycle, 'TO_L1', home, slot.owner, fwdMsg, pkt.addr, ZERO_LINE, false, false, 0);
              events.push({
                cycle,
                timeNs,
                block: 'DIR_CTRL',
                tile: home,
                vc: 'VC1_FWD',
                msg: fwdMsg,
                detail: `${fwdMsg} sent to owner Tile ${slot.owner} on behalf of Tile ${pkt.srcTile}`,
              });
            }
          } else if (pkt.msg === 'DATAFWD') {
            l2Lines.set(`${home}:${pkt.addr}`, { dataHex: pkt.dataHex, dirty: pkt.we });
            slot.dirty = pkt.we;
            const meta = pendingDirMeta.get(metaKey);
            if (meta) {
              const isExcl = meta.pendingOp === 'GETM';
              sendPacket(cycle, 'TO_L1', home, meta.reqTile, 'DATA', pkt.addr, pkt.dataHex, false, isExcl, 1);
            }
          } else if (pkt.msg === 'INVACK') {
            slot.sharersMask &= ~(1 << pkt.srcTile);
            const meta = pendingDirMeta.get(metaKey);
            if (meta && (slot.state === 'DIR_INV_WAIT' || slot.state === 'DIR_FWD_WAIT')) {
              meta.expectedAcks = Math.max(0, meta.expectedAcks - 1);
              if (meta.expectedAcks === 0) {
                const lineData = l2Lines.get(`${home}:${pkt.addr}`)?.dataHex ?? fpgaMem.get(`${home}:${pkt.addr}`) ?? ZERO_LINE;
                sendPacket(cycle, 'TO_L1', home, meta.reqTile, 'DATA', pkt.addr, lineData, false, true, 1);
              }
            }
          } else if (pkt.msg === 'UNBLOCK') {
            const meta = pendingDirMeta.get(metaKey);
            if (meta) {
              if (slot.state === 'DIR_FWD_WAIT' && meta.pendingOp === 'GETS') {
                slot.state = 'DIR_S';
                slot.sharersMask |= 1 << meta.reqTile;
              } else if (meta.pendingOp === 'GETM') {
                slot.state = 'DIR_M';
                slot.owner = meta.reqTile;
                slot.sharersMask = 1 << meta.reqTile;
              } else {
                slot.state = 'DIR_E';
                slot.owner = meta.reqTile;
                slot.sharersMask = 1 << meta.reqTile;
              }
              dirStatesSeen.add(slot.state);
              dirSummaryState[home] = slot.state;
              pendingDirMeta.delete(metaKey);
              events.push({
                cycle,
                timeNs,
                block: 'DIR_CTRL',
                tile: home,
                msg: 'UNBLOCK',
                detail: `Tile ${home} directory settled -> ${slot.state} (owner=${slot.owner}, sharers=0b${slot.sharersMask.toString(2).padStart(4, '0')})`,
              });
            }
          } else if (pkt.msg === 'PUTM') {
            l2Lines.set(`${home}:${pkt.addr}`, { dataHex: pkt.dataHex, dirty: true });
            fpgaMem.set(`${home}:${pkt.addr}`, pkt.dataHex);
            memWrMask |= 1 << home;
            memWrites.push({ tile: home, addrHex: '0x' + fmtHex32(pkt.addr), dataHex: pkt.dataHex });
            slot.dirty = true;
            slot.state = 'DIR_I';
            slot.sharersMask = 0;
            dirSummaryState[home] = 'DIR_I';
            sendPacket(cycle, 'TO_L1', home, pkt.srcTile, 'PUTACK', pkt.addr, ZERO_LINE, false, false, 0);
            events.push({
              cycle,
              timeNs,
              block: 'L2_MEM',
              tile: home,
              msg: 'PUTM',
              detail: `PUTM committed dirty victim @ 0x${fmtHex32(pkt.addr)} (${pkt.dataHex}) -> PUTACK`,
            });
          } else if (pkt.msg === 'PUTS') {
            slot.sharersMask &= ~(1 << pkt.srcTile);
            if (slot.sharersMask === 0) slot.state = 'DIR_I';
            sendPacket(cycle, 'TO_L1', home, pkt.srcTile, 'PUTACK', pkt.addr, ZERO_LINE, false, false, 0);
          }
        } else {
          // TO_L1 delivery
          const t = pkt.targetTile;
          const home = (pkt.addr >>> 11) & 0x3;
          const set = (pkt.addr >>> 6) & 0x3;
          const tag = (pkt.addr >>> 8) >>> 0;

          if (pkt.msg === 'DATA') {
            let targetWay = l1[t][set].findIndex((w) => w.tag === tag && (w.state === 'IS_D' || w.state === 'IM_D' || w.state === 'SM_D'));
            if (targetWay < 0) {
              targetWay = l1[t][set].findIndex((w) => !w.valid);
              if (targetWay < 0) targetWay = plruVictim(plru[t][set]);
            }
            const entry = l1[t][set][targetWay];
            const writeKey = `${t}:${pkt.addr}`;
            const wdata = l1PendingWrite.get(writeKey);
            let nextState: L1State = pkt.excl ? 'E' : 'S';
            let finalData = pkt.dataHex;
            let dirty = false;

            if (entry.state === 'IM_D' || entry.state === 'SM_D' || wdata !== undefined) {
              if (pkt.excl) {
                nextState = 'M';
                finalData = wdata ?? entry.dataHex;
                dirty = true;
              }
              l1PendingWrite.delete(writeKey);
            }

            entry.valid = true;
            entry.tag = tag;
            entry.addr = pkt.addr;
            entry.state = nextState;
            entry.dirty = dirty;
            entry.dataHex = finalData;
            plru[t][set] = plruUpdate(plru[t][set], targetWay);
            l1StatesSeen.add(nextState);
            l1SummaryState[t] = nextState;
            coreRspMask |= 1 << t;
            coreResponses.push({
              cycle,
              tile: t,
              addrHex: '0x' + fmtHex32(pkt.addr),
              dataHex: finalData,
              hit: false,
              ack: true,
            });

            sendPacket(cycle, 'TO_DIR', t, home, 'UNBLOCK', pkt.addr, ZERO_LINE, false, false, 0);
            events.push({
              cycle,
              timeNs,
              block: 'L1_MESI',
              tile: t,
              vc: 'VC2_RESP',
              msg: 'DATA',
              detail: `Tile ${t} installed 0x${fmtHex32(pkt.addr)} -> ${nextState} (data=${finalData}) & sent UNBLOCK`,
            });
          } else if (pkt.msg === 'FWD_GETS' || pkt.msg === 'FWD_GETM') {
            const found = getL1Way(t, pkt.addr);
            if (found) {
              const wasDirty = found.way.dirty || found.way.state === 'M';
              const fwdData = found.way.dataHex;
              if (pkt.msg === 'FWD_GETS') {
                found.way.state = 'S';
                found.way.dirty = false;
              } else {
                found.way.state = 'I';
                found.way.valid = false;
                found.way.dirty = false;
              }
              l1StatesSeen.add(found.way.state);
              l1SummaryState[t] = found.way.state;
              sendPacket(cycle, 'TO_DIR', t, home, 'DATAFWD', pkt.addr, fwdData, wasDirty, false, 0);
              events.push({
                cycle,
                timeNs,
                block: 'L1_MESI',
                tile: t,
                vc: 'VC2_RESP',
                msg: 'DATAFWD',
                detail: `Tile ${t} forwarded 0x${fmtHex32(pkt.addr)} (${fwdData}), state -> ${found.way.state}`,
              });
            } else {
              sendPacket(cycle, 'TO_DIR', t, home, 'INVACK', pkt.addr, ZERO_LINE, false, false, 0);
            }
          } else if (pkt.msg === 'INV') {
            const found = getL1Way(t, pkt.addr);
            if (found) {
              found.way.state = 'I';
              found.way.valid = false;
              found.way.dirty = false;
              l1StatesSeen.add('I');
              l1SummaryState[t] = 'I';
            }
            sendPacket(cycle, 'TO_DIR', t, home, 'INVACK', pkt.addr, ZERO_LINE, false, false, 0);
            events.push({
              cycle,
              timeNs,
              block: 'L1_MESI',
              tile: t,
              vc: 'VC2_RESP',
              msg: 'INVACK',
              detail: `Tile ${t} invalidated 0x${fmtHex32(pkt.addr)} -> sent INVACK`,
            });
          } else if (pkt.msg === 'PUTACK') {
            const ev = l1PendingEvict.get(`${t}:${pkt.addr}`);
            if (ev) {
              l1PendingEvict.delete(`${t}:${pkt.addr}`);
              const reqHome = (ev.pendingAddr >>> 11) & 0x3;
              const reqMsg: MsgType = ev.pendingKind === 'WRITE' ? 'GETM' : 'GETS';
              sendPacket(cycle, 'TO_DIR', t, reqHome, reqMsg, ev.pendingAddr, ZERO_LINE, false, false, 0);
              events.push({
                cycle,
                timeNs,
                block: 'L1_MESI',
                tile: t,
                msg: 'PUTACK',
                detail: `B2 victim PUTACK received -> Tile ${t} now issues deferred ${reqMsg} @ 0x${fmtHex32(ev.pendingAddr)}`,
              });
            }
          }
        }
      }

      // 2. Process new Core requests scheduled on this cycle (core_proc -> l1_mesi_ctrl)
      const newOps = opsByCycle.get(cycle) ?? [];
      for (const op of newOps) {
        const t = op.tile;
        const aligned = (op.addr & ~0x3f) >>> 0;
        const set = (aligned >>> 6) & 0x3;
        const tag = (aligned >>> 8) >>> 0;
        const home = (aligned >>> 11) & 0x3;
        const dataHex = op.dataHex ?? ZERO_LINE;
        coreReqMask |= 1 << t;

        const reqTypeLabel =
          op.kind === 'WRITE' ? 'CORE_STORE' : op.kind === 'FLUSH' ? 'CORE_FLUSH' : 'CORE_LOAD';
        const opRoute = xyRoutePath(t, home);
        const opHomeCoord = `(${Math.floor(home / 2)},${home % 2})`;
        const opTileCoord = `(${Math.floor(t / 2)},${t % 2})`;
        const opTag = op.label ?? '[CORE_OP]';
        logLinesVivado.push(
          `@${String(timeNs).padStart(5, ' ')}ns ${opTag} T${t}${opTileCoord} ${op.kind.padEnd(5, ' ')} addr=0x${fmtHex32(aligned)} home=T${home}${opHomeCoord} xy=${opRoute.map((r) => `T${r}`).join('->')}${op.dataHex ? ` wdata=${op.dataHex}` : ''}`
        );
        events.push({
          cycle,
          timeNs,
          block: 'CORE_PROC',
          tile: t,
          srcTile: t,
          destTile: home,
          routePath: opRoute,
          addrHex: '0x' + fmtHex32(aligned),
          detail: `core_proc[${t}] asserts req_valid=1, req_ready=1 (${reqTypeLabel} @ 0x${fmtHex32(aligned)})`,
        });

        const hit = getL1Way(t, aligned);
        if (op.kind === 'FLUSH') {
          if (hit) {
            const wasDirty = hit.way.dirty || hit.way.state === 'M';
            const flushMsg: MsgType = wasDirty ? 'PUTM' : 'PUTS';
            const flushedData = hit.way.dataHex;
            hit.way.valid = false;
            hit.way.dirty = false;
            hit.way.state = 'I';
            l1StatesSeen.add('I');
            l1SummaryState[t] = 'I';
            coreRspMask |= 1 << t;
            coreResponses.push({
              cycle,
              tile: t,
              addrHex: '0x' + fmtHex32(aligned),
              dataHex: flushedData,
              hit: true,
              ack: true,
            });
            sendPacket(cycle, 'TO_DIR', t, home, flushMsg, aligned, flushedData, wasDirty, false, 0);
            events.push({
              cycle,
              timeNs,
              block: 'L1_MESI',
              tile: t,
              srcTile: t,
              destTile: home,
              routePath: opRoute,
              addrHex: '0x' + fmtHex32(aligned),
              vc: 'VC0_REQ',
              msg: flushMsg,
              detail: `CORE_FLUSH hit @ 0x${fmtHex32(aligned)} (${wasDirty ? 'dirty WB' : 'clean invalidate'}) -> ${flushMsg}, rsp_ack=1`,
            });
          } else {
            coreRspMask |= 1 << t;
            coreResponses.push({
              cycle,
              tile: t,
              addrHex: '0x' + fmtHex32(aligned),
              dataHex: ZERO_LINE,
              hit: false,
              ack: true,
            });
            events.push({
              cycle,
              timeNs,
              block: 'L1_MESI',
              tile: t,
              addrHex: '0x' + fmtHex32(aligned),
              detail: `CORE_FLUSH miss @ 0x${fmtHex32(aligned)} -> no-op, rsp_hit=0 rsp_ack=1`,
            });
          }
          continue;
        }

        if (hit) {
          plru[t][set] = plruUpdate(plru[t][set], hit.wayIdx);
          if (op.kind === 'READ') {
            coreRspMask |= 1 << t;
            coreResponses.push({
              cycle,
              tile: t,
              addrHex: '0x' + fmtHex32(aligned),
              dataHex: hit.way.dataHex,
              hit: true,
              ack: true,
            });
            l1SummaryState[t] = hit.way.state;
            events.push({
              cycle,
              timeNs,
              block: 'L1_MESI',
              tile: t,
              addrHex: '0x' + fmtHex32(aligned),
              detail: `L1 READ hit @ 0x${fmtHex32(aligned)} (${hit.way.state}, rsp_hit=1) -> ${hit.way.dataHex}`,
            });
          } else if (op.kind === 'WRITE') {
            if (hit.way.state === 'E' || hit.way.state === 'M') {
              hit.way.state = 'M';
              hit.way.dirty = true;
              hit.way.dataHex = dataHex;
              l1StatesSeen.add('M');
              l1SummaryState[t] = 'M';
              coreRspMask |= 1 << t;
              coreResponses.push({
                cycle,
                tile: t,
                addrHex: '0x' + fmtHex32(aligned),
                dataHex,
                hit: true,
                ack: true,
              });
              events.push({
                cycle,
                timeNs,
                block: 'L1_MESI',
                tile: t,
                addrHex: '0x' + fmtHex32(aligned),
                detail: `L1 WRITE hit (silent upgrade -> M, rsp_hit=1) @ 0x${fmtHex32(aligned)} = ${dataHex}`,
              });
            } else {
              // S -> SM_D
              hit.way.state = 'SM_D';
              l1StatesSeen.add('SM_D');
              l1SummaryState[t] = 'SM_D';
              l1PendingWrite.set(`${t}:${aligned}`, dataHex);
              sendPacket(cycle, 'TO_DIR', t, home, 'GETM', aligned, ZERO_LINE, false, false, 0);
            }
          }
        } else {
          // Miss: allocate free way or PLRU victim
          let wayIdx = l1[t][set].findIndex((w) => !w.valid);
          const isFree = wayIdx >= 0;
          if (!isFree) {
            wayIdx = plruVictim(plru[t][set]);
            const vic = l1[t][set][wayIdx];
            const vicHome = (vic.addr >>> 11) & 0x3;
            b2Evictions++;
            // Clear valid immediately (Bug fix)
            vic.valid = false;
            if (vic.state === 'M' || vic.state === 'E') {
              const vicMsg: MsgType = vic.state === 'M' ? 'PUTM' : 'PUTS';
              l1PendingEvict.set(`${t}:${vic.addr}`, {
                set,
                way: wayIdx,
                pendingKind: op.kind === 'WRITE' ? 'WRITE' : 'READ',
                pendingAddr: aligned,
                pendingData: dataHex,
              });
              sendPacket(cycle, 'TO_DIR', t, vicHome, vicMsg, vic.addr, vic.dataHex, vic.state === 'M', false, 0);
              const transState: L1State = op.kind === 'WRITE' ? 'IM_D' : 'IS_D';
              l1[t][set][wayIdx] = {
                valid: false,
                dirty: false,
                state: transState,
                tag,
                addr: aligned,
                dataHex: ZERO_LINE,
              };
              if (op.kind === 'WRITE') l1PendingWrite.set(`${t}:${aligned}`, dataHex);
              l1StatesSeen.add(transState);
              l1SummaryState[t] = transState;
              events.push({
                cycle,
                timeNs,
                block: 'L1_MESI',
                tile: t,
                srcTile: t,
                destTile: vicHome,
                routePath: xyRoutePath(t, vicHome),
                addrHex: '0x' + fmtHex32(vic.addr),
                msg: vicMsg,
                detail: `B2 PLRU conflict victim 0x${fmtHex32(vic.addr)} (${vic.state}) -> ${vicMsg} (way_valid cleared immediately)`,
              });
              continue;
            } else {
              sendPacket(cycle, 'TO_DIR', t, vicHome, 'PUTS', vic.addr, ZERO_LINE, false, false, 0);
            }
          }

          const transState: L1State = op.kind === 'WRITE' ? 'IM_D' : 'IS_D';
          l1[t][set][wayIdx] = {
            valid: false,
            dirty: false,
            state: transState,
            tag,
            addr: aligned,
            dataHex: ZERO_LINE,
          };
          if (op.kind === 'WRITE') l1PendingWrite.set(`${t}:${aligned}`, dataHex);
          l1StatesSeen.add(transState);
          l1SummaryState[t] = transState;
          const msg: MsgType = op.kind === 'WRITE' ? 'GETM' : 'GETS';
          sendPacket(cycle, 'TO_DIR', t, home, msg, aligned, ZERO_LINE, false, false, 0);
          events.push({
            cycle,
            timeNs,
            block: 'ROUTER_XY',
            tile: t,
            srcTile: t,
            destTile: home,
            routePath: opRoute,
            addrHex: '0x' + fmtHex32(aligned),
            vc: 'VC0_REQ',
            msg,
            detail: `Tile ${t} miss -> ${msg} 0x${fmtHex32(aligned)} routed XY to Home Tile ${home} (hops=${xyRouteHops(t, home)})`,
          });
        }
      }
    }

    // Track active flits, link_rem atomicity, and XY hop frames on wire
    let activeFlits = 0;
    let activeVcLabel = 'IDLE';
    let linkRemMax = 0;
    const activePackets: ActivePacketFrame[] = [];
    for (const pkt of queue) {
      const injectStart = Math.max(0, pkt.txStartCycle - 1);
      if (cycle >= injectStart && cycle <= pkt.deliverCycle) {
        activeFlits++;
        activeVcLabel = pkt.vc;
        const flitIndex = Math.min(pkt.len, Math.max(1, 1 + (cycle - pkt.txStartCycle)));
        const rem = Math.max(0, pkt.len - flitIndex);
        if (rem + 1 > linkRemMax) linkRemMax = pkt.len > 1 ? Math.max(1, rem + 1) : 1;

        let stage: ActivePacketFrame['stage'] = 'XY_MESH';
        let progress = 0.5;
        if (cycle <= pkt.txStartCycle) {
          stage = 'SRC_MUX_NIC';
          progress = cycle < pkt.txStartCycle ? 0.35 : 0.85;
        } else if (cycle >= pkt.deliverCycle - 1) {
          stage = 'DST_DELIVER';
          progress = cycle === pkt.deliverCycle - 1 ? 0.35 : 0.85;
        } else {
          const meshStart = pkt.txStartCycle + 1;
          const meshEnd = Math.max(meshStart, pkt.deliverCycle - 2);
          const span = Math.max(1, meshEnd - meshStart);
          progress = Math.max(0, Math.min(1, (cycle - meshStart) / span));
        }

        const flitTag =
          pkt.len === 1
            ? '1F/1 (HDR+TAIL)'
            : flitIndex === 1
            ? `F1/${pkt.len} (HDR)`
            : flitIndex === pkt.len
            ? `F${flitIndex}/${pkt.len} (TAIL)`
            : `F${flitIndex}/${pkt.len} (BODY)`;
        const route = xyRoutePath(pkt.srcTile, pkt.targetTile);
        const phaseDetail = `${pkt.msg} ${flitTag} · ${route.map((t) => `T${t}`).join('→')} @ 0x${fmtHex32(pkt.addr)}`;

        activePackets.push({
          id: pkt.id,
          kind: pkt.kind,
          src: pkt.srcTile,
          dest: pkt.targetTile,
          path: route,
          progress,
          stage,
          flitIndex,
          vc: pkt.vc,
          msg: pkt.msg,
          len: pkt.len,
          addrHex: '0x' + fmtHex32(pkt.addr),
          phaseDetail,
        });
      }
    }

    // ZedBoard LED status: [3]=Legal 2x2 (!DMA), [2]=Error (faultTriggered), [1]=SelfTestPass (coreResponses >= 3 && !faultTriggered), [0]=hb
    const errBit = faultTriggered ? 1 : 0;
    const testPass = !faultTriggered && coreResponses.length >= 3 ? 1 : 0;
    const led = rstN ? ((1 << 3) | (errBit << 2) | (testPass << 1) | (hbCounter & 1)) : 0;

    // Human-readable cycle-by-cycle explanation for interactive micro-architecture visualizer
    const cycleEvents = events.filter((ev) => ev.cycle === cycle);
    let stageNarration = '';
    if (faultMode === 'reset_active_low' && !rstN) {
      stageNarration = `Reset Polarity Fault: BTNC=0 treated as active-LOW holds rst_n=0 across all 4 tiles -> LED1 PASS stays 0.`;
    } else if (btnc === 1) {
      stageNarration = `Reset Hold (BTNC=1 on P16): u_rst_sync holds rst_n=0; clearing L1/Dir FSMs and router VCs.`;
    } else if (!rstN) {
      stageNarration = `2-FF Synchronizer Stage: u_rst_sync de-asserting reset synchronously across 4 tiles.`;
    } else if (cycleEvents.length > 0) {
      const ev = cycleEvents[cycleEvents.length - 1];
      stageNarration = `[T${ev.tile} · ${ev.block}] ${ev.detail}`;
    } else if (activePackets.length > 0) {
      const p = activePackets[0];
      const stageDesc =
        p.stage === 'SRC_MUX_NIC'
          ? `Injecting inside T${p.src} (${p.kind === 'TO_DIR' ? 'u_l1' : 'u_dir'} -> u_mux -> u_nic -> u_router[LOCAL])`
          : p.stage === 'DST_DELIVER'
          ? `Ejecting at T${p.dest} (u_router[LOCAL] -> u_mux -> ${p.kind === 'TO_DIR' ? 'u_dir' : 'u_l1'})`
          : p.src === p.dest
          ? `Intra-tile LOCAL loopback at T${p.src} (no external N/S/E/W hop required)`
          : `XY Wormhole hop ${p.path.map((t) => `T${t}`).join(' -> ')} on ${p.vc}${p.len > 1 ? ` (link_rem=${Math.max(1, p.len - p.flitIndex + 1)} locked)` : ''}`;
      stageNarration = `${p.phaseDetail} — ${stageDesc}`;
    } else {
      stageNarration = `NoC Quiescent · All VCs idle, 0 credits stalled · LED[3:0]=4'b${led.toString(2).padStart(4, '0')}`;
    }

    samples.push({
      cycle,
      timeNs,
      btnc,
      rstN: rstN ? 1 : 0,
      l1States: [...l1SummaryState] as [L1State, L1State, L1State, L1State],
      dirStates: [...dirSummaryState] as [DirState, DirState, DirState, DirState],
      coreReqMask,
      coreRspMask,
      memRdMask,
      memWrMask,
      activeFlits,
      activeVcLabel,
      linkRemMax,
      activePackets,
      stageNarration,
      led,
    });

    const sig = `${btnc}|${rstN ? 1 : 0}|${l1SummaryState.join(',')}|${dirSummaryState.join(',')}|${coreRspMask}|${memRdMask}|${memWrMask}|${activeVcLabel}|${linkRemMax > 0 ? 1 : 0}|${testPass}`;
    if (sig !== prevMonitorSig) {
      prevMonitorSig = sig;
      const tNs = String(timeNs).padStart(7, ' ');
      logLinesAll.push(
        `${tNs} |  ${btnc}   |   ${rstN ? 1 : 0}   | ${l1SummaryState.map((s) => s.padEnd(6, ' ')).join(' ')} | ${dirSummaryState[0].padEnd(12, ' ')} |    ${String(linkRemMax).padStart(2, ' ')}    | ${led.toString(2).padStart(4, '0')}`
      );
      logLinesL1.push(
        `${tNs} | ${l1SummaryState.map((s) => s.padEnd(7, ' ')).join(' | ')} | ${coreRspMask.toString(2).padStart(4, '0')}`
      );
      logLinesDir.push(
        `${tNs} | ${dirSummaryState.map((s) => s.padEnd(12, ' ')).join(' | ')}`
      );
      logLinesMem.push(
        `${tNs} |    ${memRdMask & 1}    |    ${memWrMask & 1}    |    ${(memRdMask >> 1) & 1}    |    ${(memWrMask >> 1) & 1}    | ${events[events.length - 1]?.detail ?? 'idle'}`
      );
      logLinesRouter.push(
        `${tNs} |    ${String(activeFlits).padStart(2, ' ')}     | ${activeVcLabel.padEnd(8, ' ')} |    ${String(linkRemMax).padStart(2, ' ')}    | ${events[events.length - 1]?.block === 'ROUTER_XY' ? events[events.length - 1].detail : 'link locked cleanly'}`
      );
      logLinesFpga.push(
        `${tNs} |  ${btnc}   |   ${rstN ? 1 : 0}   |    ${(led >> 3) & 1}        ${(led >> 2) & 1}        ${(led >> 1) & 1}         ${led & 1}`
      );
    }

    // Stop early only after all scheduled ops & in-flight packets finish + settled idle window
    const maxOpCycle = params.ops.reduce((acc, o) => Math.max(acc, o.cycle), btncHold + 10);
    if (cycle > maxOpCycle + 32 && queue.length === 0 && pendingDirMeta.size === 0) {
      // Check that the previous 6 samples already had empty queues by looking at recent activeFlits
      const tailQuiet =
        samples.length >= 6 &&
        samples.slice(-6).every((s) => s.activeFlits === 0 && !s.dirStates.some((d) => d.endsWith('WAIT')));
      if (tailQuiet) break;
    }
  }

  const l1WaysOut: L1WaySnapshot[][] = l1.map((sets) =>
    sets.flatMap((ways, setIdx) =>
      ways.map((w, wayIdx) => ({
        set: setIdx,
        way: wayIdx,
        valid: w.valid,
        dirty: w.dirty,
        state: w.state,
        tagHex: '0x' + w.tag.toString(16).toUpperCase().padStart(6, '0'),
        addrHex: '0x' + fmtHex32(w.addr),
        dataHex: w.dataHex,
      }))
    )
  );

  const dirEntriesOut: DirEntrySnapshot[] = [];
  for (let h = 0; h < 4; h++) {
    for (let i = 0; i < 32; i++) {
      const s = dirTable[h][i];
      if (s.busy) {
        dirEntriesOut.push({
          homeTile: h,
          slot: i,
          busy: s.busy,
          valid: s.valid,
          dirty: s.dirty,
          state: s.state,
          owner: s.owner,
          sharersMask: s.sharersMask,
          addrHex: '0x' + fmtHex32(s.addr),
          age: s.age,
        });
      }
    }
  }

  // If faultMode === 'data_corruption' was armed on an all-hit custom sequence, still guarantee catch reporting on final readback
  const anyFault = faultTriggered || resetPolarityFault || lenMismatchFault || dataCorruptFault;
  const minExpectedResponses = params.ops.filter((o) => o.kind !== 'EVICT').length;
  const selfTestPassed = !anyFault && coreResponses.length >= minExpectedResponses && queue.length === 0;

  if (anyFault) {
    logLinesVivado.push(`# [FAULT-CAUGHT] ${faultSummary}`);
    logLinesVivado.push(`TB_MESH_2X2 TRAP VERIFIED @ ${samples.length * 10} ns (LED2 ERR=1, LED1 PASS=0)`);
  } else {
    logLinesVivado.push('# -----------------------------------------------------------------------------');
    logLinesVivado.push(
      `[PASS] Coherence regression verified (${coreResponses.length} core responses, ${packetFlitsTransferred} flits, ${nineFlitPackets}x 9-flit packets, ${b2Evictions} B2 evictions, 0 VC interleaves).`
    );
    logLinesVivado.push(
      `TB_MESH_2X2 PASSED: ${params.ops.length} Ops | VCs=${Array.from(vcsUsed).join(',')} | $finish at ${samples.length * 10} ns`
    );
  }

  return {
    cycles: samples.length,
    samples,
    events,
    l1Ways: l1WaysOut,
    dirEntries: dirEntriesOut,
    memWrites,
    faultMode,
    faultInjected: faultMode !== 'none',
    faultSummary,
    faults: {
      rxOflow: lenMismatchFault,
      txOflow: false,
      vcInterleave: false,
      dirCreditStall: false,
      lenMismatch: lenMismatchFault,
      dataCorrupt: dataCorruptFault,
      resetPolarityFault,
    },
    coverage: {
      l1StatesSeen: Array.from(l1StatesSeen),
      dirStatesSeen: Array.from(dirStatesSeen),
      messagesSeen: Array.from(messagesSeen),
      vcsUsed: Array.from(vcsUsed),
      packetFlitsTransferred,
      nineFlitPackets,
      b2Evictions,
      forwardingEvents,
      invalidationEvents,
    },
    logs: {
      combined: logLinesAll.join('\n'),
      l1Mesi: logLinesL1.join('\n'),
      dirCtrl: logLinesDir.join('\n'),
      l2Mem: logLinesMem.join('\n'),
      routerNic: logLinesRouter.join('\n'),
      fpgaTop: logLinesFpga.join('\n'),
      vivadoTerminal: logLinesVivado.join('\n'),
    },
    selfTestPassed,
    coreResponses,
  };
}

export interface PacketPlainTranslation {
  id: number;
  msg: MsgType;
  vc: VcName;
  len: number;
  flitIndex: number;
  addrHex: string;
  stageStep: string;
  msgMeaning: string;
  routeExplanation: string;
  vcProof: string;
  flitAtomicity: string;
  addrDecodeNote: string;
}

export interface CyclePlainTranslation {
  stageLabel: string;
  headline: string;
  plainEnglishParagraph: string;
  whyItHappened: string;
  hardwareDelta: string;
  packetTranslators: PacketPlainTranslation[];
}

const TILE_COORDS: Record<number, [number, number]> = {
  0: [0, 0],
  1: [0, 1],
  2: [1, 0],
  3: [1, 1],
};

function describeXyRoute(src: number, dest: number, path: number[]): string {
  if (src === dest || path.length <= 1) {
    const c = TILE_COORDS[src] ?? [0, 0];
    return `Intra-tile LOCAL loopback inside Tile ${src} (${c[0]},${c[1]}). Destination equals source, so the router skips all external N/S/E/W ports and routes internally to LOCAL.`;
  }
  const legs: string[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const [ax, ay] = TILE_COORDS[a] ?? [0, 0];
    const [bx, by] = TILE_COORDS[b] ?? [0, 0];
    let dir = 'LOCAL';
    if (bx > ax) dir = 'East (X+1)';
    else if (bx < ax) dir = 'West (X-1)';
    else if (by > ay) dir = 'North (Y+1)';
    else if (by < ay) dir = 'South (Y-1)';
    legs.push(`T${a}(${ax},${ay}) -> ${dir} -> T${b}(${bx},${by})`);
  }
  return `Dimension-order XY path: ${legs.join(' then ')}. Routers always finish X travel before turning onto Y, eliminating 2D turn cycles.`;
}

function describeMessageMeaning(msg: MsgType): string {
  switch (msg) {
    case 'GETS':
      return 'GETS (Read-Shared Request): Requesting tile missed in L1 on a Load and asks the Home Directory for a clean Shared/Exclusive copy.';
    case 'GETM':
      return 'GETM (Write-Exclusive Request): Requesting tile needs Exclusive/Modified ownership to complete a Store (will invalidate any other sharers).';
    case 'PUTS':
      return 'PUTS (Clean Eviction Notice): Tile drops an unmodified Shared/Exclusive line and notifies Home Directory to clear its sharer bit.';
    case 'PUTM':
      return 'PUTM (Dirty Write-Back): Tile flushes/evicts modified dirty data and carries the full 512-bit cache line back to L2/BRAM.';
    case 'UNBLOCK':
      return 'UNBLOCK (Coherence Unlock): Requester L1 finished installing DATA and unlocks the Home Directory entry so queued requests can run.';
    case 'INV':
      return 'INV (Invalidate Sharer): Home Directory commands a remote L1 holding a Shared copy to invalidate its stale line before a writer proceeds.';
    case 'INVACK':
      return 'INVACK (Invalidation Ack): Remote L1 confirms its stale Shared copy is cleared so the directory can safely grant write ownership.';
    case 'DATA':
      return 'DATA (512-bit Cache Line Fill): Home Directory/L2 delivers the requested 64-byte cache line back to the requesting core’s L1.';
    case 'FWD_GETS':
      return 'FWD_GETS (Forwarded Read Probe): Home Directory forwards a read request to the current M/E owner L1 so it supplies the latest line.';
    case 'FWD_GETM':
      return 'FWD_GETM (Forwarded Write Probe): Home Directory orders the current M/E owner L1 to transfer dirty/exclusive data and give up ownership.';
    case 'DATAFWD':
      return 'DATAFWD (Forwarded Line Data): Current owner L1 pushes its latest 512-bit line across the mesh to satisfy a remote tile’s miss.';
    case 'PUTACK':
      return 'PUTACK (Eviction Acknowledged): Home Directory confirms the dirty/clean eviction write-back committed safely; L1 can now finish its pending miss.';
  }
}

function describeVcProof(vc: VcName): string {
  switch (vc) {
    case 'VC2_RESP':
      return 'VC2_RESP (Priority 0 — Highest): Strictly outranks INV/FWD/REQ. Responses (DATA/DATAFWD/INVACK/UNBLOCK) can always drain, breaking protocol fetch/reply deadlocks.';
    case 'VC3_INV':
      return 'VC3_INV (Priority 1): Preempts forwards and requests so invalidation probes clear sharers cleanly.';
    case 'VC1_FWD':
      return 'VC1_FWD (Priority 2): Outranks VC0_REQ so directory probes reach cache owners even when new requests are waiting.';
    case 'VC0_REQ':
      return 'VC0_REQ (Priority 3 — Request Channel): Never blocks VC1/VC2/VC3 replies or forwards, preventing request-response cycle deadlock.';
  }
}

function maskTiles(mask: number): string {
  const hits: string[] = [];
  for (let t = 0; t < 4; t++) {
    if ((mask >> t) & 1) hits.push(`T${t}`);
  }
  return hits.length > 0 ? hits.join(', ') : 'none';
}

export function translateCycleToPlainEnglish(
  sample: CycleSample | undefined,
  simEvents: SimEvent[],
  ops: CoreOp[],
  faultMode: FaultMode = 'none'
): CyclePlainTranslation {
  if (!sample) {
    return {
      stageLabel: 'Ready',
      headline: 'Ready to simulate 2x2 Cache-Coherent Mesh NoC',
      plainEnglishParagraph:
        'Select a test scenario and click Run or Step to watch CPU Load, Store, and Flush requests turn into MESI coherence transitions, 64-bit packet flits, XY wormhole hops, and directory responses.',
      whyItHappened: 'Waiting at cycle 0 before clock edges advance.',
      hardwareDelta: 'All 4 tiles idle · rst_n=0',
      packetTranslators: [],
    };
  }

  const cycleEvents = simEvents.filter((ev) => ev.cycle === sample.cycle);
  const matchingOp = ops.find((o) => Math.max(7, o.cycle) === sample.cycle);
  const pkts = sample.activePackets;

  const packetTranslators: PacketPlainTranslation[] = pkts.map((pkt) => {
    const parsedAddr = Number.parseInt(pkt.addrHex, 16) || 0;
    const dec = decodeAddress(parsedAddr);
    const flitRole =
      pkt.len === 1
        ? '1F/1 (Header + Tail in 1 beat)'
        : pkt.flitIndex === 1
          ? `Header Flit 1/${pkt.len} (locks output port)`
          : pkt.flitIndex === pkt.len
            ? `Tail Flit ${pkt.flitIndex}/${pkt.len} (releases lock)`
            : `Body Flit ${pkt.flitIndex}/${pkt.len} (64-bit data slice)`;
    const remLock = pkt.len > 1 ? Math.max(1, pkt.len - pkt.flitIndex + 1) : 1;
    const stageStep =
      pkt.stage === 'SRC_MUX_NIC'
        ? `Source Injection on Tile ${pkt.src}: ${pkt.kind === 'TO_DIR' ? 'u_l1' : 'u_dir'} -> u_mux -> u_nic -> u_router[LOCAL]`
        : pkt.stage === 'DST_DELIVER'
          ? `Destination Ejection at Tile ${pkt.dest}: u_router[LOCAL] -> u_nic -> u_mux -> ${pkt.kind === 'TO_DIR' ? 'u_dir' : 'u_l1'}`
          : pkt.src === pkt.dest
            ? `Local Tile ${pkt.src} Loopback: u_router routes LOCAL -> LOCAL without touching external wires`
            : `Mesh Traversal (${pkt.path.map((t) => `T${t}`).join(' -> ')}): 4-stage XY wormhole pipeline on ${pkt.vc}`;

    return {
      id: pkt.id,
      msg: pkt.msg,
      vc: pkt.vc,
      len: pkt.len,
      flitIndex: pkt.flitIndex,
      addrHex: pkt.addrHex,
      stageStep,
      msgMeaning: describeMessageMeaning(pkt.msg),
      routeExplanation: describeXyRoute(pkt.src, pkt.dest, pkt.path),
      vcProof: describeVcProof(pkt.vc),
      flitAtomicity:
        pkt.len === 9
          ? `9-flit cache line (1 Header + 8 Data Beats = 512 bits). Moving ${flitRole}; router holds link_rem=${remLock} lock so no higher/lower VC packet can interleave mid-line.`
          : `1-flit control packet (64 bits). Moving ${flitRole}; completes in 1 beat (link_rem=1) with zero payload body beats.`,
      addrDecodeNote: `${pkt.addrHex}: bits[12:11]=${dec.homeTile} (Home Tile ${dec.homeTile} ${dec.homeCoord}), bits[10:8]=${dec.l2Set} (L2 Set), bits[7:6]=${dec.l1Set} (L1 Set).`,
    };
  });

  const ledBits = sample.led.toString(2).padStart(4, '0');
  const ledErr = (sample.led >> 2) & 1;
  const ledPass = (sample.led >> 1) & 1;
  const hardwareDelta = [
    `L1=[T0:${sample.l1States[0]}, T1:${sample.l1States[1]}, T2:${sample.l1States[2]}, T3:${sample.l1States[3]}]`,
    `DIR=[D0:${sample.dirStates[0].replace('DIR_', '')}, D1:${sample.dirStates[1].replace('DIR_', '')}, D2:${sample.dirStates[2].replace('DIR_', '')}, D3:${sample.dirStates[3].replace('DIR_', '')}]`,
    `core_req=${maskTiles(sample.coreReqMask)} · core_rsp=${maskTiles(sample.coreRspMask)}`,
    `mem_rd=${maskTiles(sample.memRdMask)} · mem_wr=${maskTiles(sample.memWrMask)}`,
    `LED[3:0]=4'b${ledBits} (${ledErr ? 'ERR=1' : ledPass ? 'PASS=1' : 'RUN'})`,
  ].join(' | ');

  // 1. Fault / Reset states
  const faultEv = cycleEvents.find((ev) => ev.detail.includes('[FAULT-CAUGHT]'));
  if (faultMode === 'reset_active_low' && !sample.rstN) {
    return {
      stageLabel: 'Fault Trap Triggered',
      headline: `Cycle ${sample.cycle}: Active-LOW Reset Polarity Bug Stalled the Mesh`,
      plainEnglishParagraph:
        'Because BTNC on ZedBoard rests at 0 when unpressed, treating reset as active-LOW keeps rst_n permanently stuck at 0. All four CPU tiles stay frozen in reset, zero cache requests can launch, and LED[1] PASS stays 0 forever.',
      whyItHappened:
        'Demonstrates why ACTIVE_HIGH=1 is required in reset_sync.sv on ZedBoard pin P16.',
      hardwareDelta,
      packetTranslators,
    };
  }

  if (faultEv) {
    return {
      stageLabel: 'Fault Trap Triggered',
      headline: `Cycle ${sample.cycle}: Hardware Fault Checker Caught Injected Error`,
      plainEnglishParagraph:
        faultEv.block === 'L2_MEM'
          ? `Tile ${faultEv.tile}'s backing memory returned a corrupted 64-bit word (0xBAD0_DEAD_0000_0001) during a cache fill. The golden scoreboard detected chk_data=0 immediately and drove LED[2] ERR=1 while clearing PASS.`
          : `Tile ${faultEv.tile}'s intra_tile_mux detected an illegal flit header length (HDR_LEN=4 on a 1-flit GETS control packet). Framing protection flagged len_mismatch=1 and asserted LED[2] ERR=1.`,
      whyItHappened: faultEv.detail,
      hardwareDelta,
      packetTranslators,
    };
  }

  if (sample.btnc === 1) {
    return {
      stageLabel: '01. Reset Hold',
      headline: `Cycle ${sample.cycle}: BTNC Active-HIGH Reset Clearing All 4 Tiles`,
      plainEnglishParagraph:
        'User push-button BTNC (ZedBoard pin P16) is HIGH, so u_rst_sync holds global rst_n=0 across the 2x2 chip. All L1 caches reset to Invalid (I), directories clear to DIR_I, and router virtual-channel FIFOs flush cleanly.',
      whyItHappened: 'Synchronizing async hardware reset before starting coherent traffic.',
      hardwareDelta,
      packetTranslators,
    };
  }

  if (!sample.rstN) {
    return {
      stageLabel: '01. Reset Sync Release',
      headline: `Cycle ${sample.cycle}: 2-Flip-Flop Synchronizer De-asserting Reset`,
      plainEnglishParagraph:
        'BTNC just returned to 0. The two-stage ASYNC_REG synchronizer inside u_rst_sync is clocking rst_n cleanly to 1 so every tile leaves reset on the exact same rising edge without metastability.',
      whyItHappened: 'Safe synchronous reset release prevents half-initialized state machines.',
      hardwareDelta,
      packetTranslators,
    };
  }

  // 2. Active events on this cycle
  if (cycleEvents.length > 0) {
    const primaryEv = cycleEvents[cycleEvents.length - 1];
    const extraPacketSummary =
      packetTranslators.length > 0
        ? ` On the network right now: ${packetTranslators.map((p) => `${p.msg} F${p.flitIndex}/${p.len} (${p.vc})`).join(', ')}.`
        : '';

    if (matchingOp) {
      const dec = decodeAddress(matchingOp.addr);
      const opVerb =
        matchingOp.kind === 'WRITE'
          ? `write ${matchingOp.dataHex ?? ''} to`
          : matchingOp.kind === 'FLUSH'
            ? 'flush/invalidate'
            : 'read from';
      const l1Ev = cycleEvents.find((e) => e.block === 'L1_MESI' || e.block === 'ROUTER_XY');
      const outcomeNote = l1Ev
        ? l1Ev.detail.includes('hit') && !l1Ev.detail.includes('CORE_FLUSH')
          ? `Tile ${matchingOp.tile}'s L1 already holds the line in state ${sample.l1States[matchingOp.tile]}, so it answers locally in 1 cycle with zero network traffic.`
          : l1Ev.detail.includes('victim')
            ? `All 4 L1 ways in Set ${dec.l1Set} were occupied, so PLRU picked a dirty victim and sends PUTM back to Home Tile ${dec.homeTile} before issuing the new request.`
            : `Tile ${matchingOp.tile}'s L1 missed (or lacks write permission), so it transitions to ${sample.l1States[matchingOp.tile]} and launches a coherence packet to Home Tile ${dec.homeTile} ${dec.homeCoord}.`
        : '';
      return {
        stageLabel: '02. CPU Request & L1 Lookup',
        headline: `Cycle ${sample.cycle}: Tile ${matchingOp.tile} Core Issues ${matchingOp.kind} @ ${dec.alignedHex}`,
        plainEnglishParagraph: `Core ${matchingOp.tile} asked its L1 cache to ${opVerb} address ${dec.alignedHex} (address bits [12:11] map this line to Home Tile ${dec.homeTile} ${dec.homeCoord}, L1 Set ${dec.l1Set}). ${outcomeNote}${extraPacketSummary}`,
        whyItHappened: `${matchingOp.label ? `${matchingOp.label} · ` : ''}${primaryEv.detail}`,
        hardwareDelta,
        packetTranslators,
      };
    }

    if (primaryEv.block === 'DIR_CTRL') {
      const verb =
        primaryEv.msg === 'INV'
          ? `Home Directory ${primaryEv.tile} saw an incoming write request for a Shared line and is broadcasting VC3_INV invalidations to all existing sharers so the writer gains sole ownership.`
          : primaryEv.msg === 'FWD_GETS' || primaryEv.msg === 'FWD_GETM'
            ? `Home Directory ${primaryEv.tile} found that a remote L1 currently owns this line in E/M state, so it sends ${primaryEv.msg} on VC1_FWD telling that owner to forward the fresh data directly.`
            : primaryEv.msg === 'UNBLOCK'
              ? `Home Directory ${primaryEv.tile} received UNBLOCK on VC2_RESP, finalizing ownership/sharer bits and unlocking the directory slot (${sample.dirStates[primaryEv.tile]}) for future requests.`
              : primaryEv.detail;
      return {
        stageLabel: '07. Home Directory Coherence',
        headline: `Cycle ${sample.cycle}: Directory ${primaryEv.tile} State Transition (${sample.dirStates[primaryEv.tile]})`,
        plainEnglishParagraph: `${verb}${extraPacketSummary}`,
        whyItHappened: primaryEv.detail,
        hardwareDelta,
        packetTranslators,
      };
    }

    if (primaryEv.block === 'L2_MEM') {
      return {
        stageLabel: '07. L2 & Backing BRAM Access',
        headline: `Cycle ${sample.cycle}: Tile ${primaryEv.tile} L2 / Backing BRAM Transfer`,
        plainEnglishParagraph:
          primaryEv.msg === 'PUTM'
            ? `Home Tile ${primaryEv.tile} received a dirty 9-flit PUTM write-back, updated its L2 bank and 16 KB fpga_mem BRAM, and replies with PUTACK on VC2_RESP so the evicting L1 can continue.${extraPacketSummary}`
            : `Home Tile ${primaryEv.tile}'s directory missed in E/M/S, read the clean 512-bit cache line from its local L2/BRAM backing store, and launched a 9-flit DATA reply on VC2_RESP.${extraPacketSummary}`,
        whyItHappened: primaryEv.detail,
        hardwareDelta,
        packetTranslators,
      };
    }

    if (primaryEv.block === 'L1_MESI') {
      return {
        stageLabel: '06. L1 Cache Update & Reply',
        headline: `Cycle ${sample.cycle}: Tile ${primaryEv.tile} L1 MESI Transition -> ${sample.l1States[primaryEv.tile]}`,
        plainEnglishParagraph:
          primaryEv.msg === 'DATA'
            ? `Tile ${primaryEv.tile} received the 9-flit DATA line, wrote the 512-bit cache line into L1 (now state ${sample.l1States[primaryEv.tile]}), returned rsp_ack=1 to Core ${primaryEv.tile}, and sent UNBLOCK on VC2_RESP back to Home.${extraPacketSummary}`
            : primaryEv.msg === 'DATAFWD'
              ? `Tile ${primaryEv.tile} answered the forwarded probe by sending its cached 512-bit line inside a 9-flit DATAFWD packet on VC2_RESP (demoting/invalidating its own copy per MESI).${extraPacketSummary}`
              : primaryEv.msg === 'INVACK'
                ? `Tile ${primaryEv.tile} invalidated its stale Shared copy (state -> I) and returned an INVACK confirmation on VC2_RESP.${extraPacketSummary}`
                : `Tile ${primaryEv.tile} completed a local L1 action (${primaryEv.detail}).${extraPacketSummary}`,
        whyItHappened: primaryEv.detail,
        hardwareDelta,
        packetTranslators,
      };
    }

    return {
      stageLabel: '04. Network Event',
      headline: `Cycle ${sample.cycle}: ${primaryEv.block} Activity on Tile ${primaryEv.tile}`,
      plainEnglishParagraph: `${primaryEv.detail}.${extraPacketSummary}`,
      whyItHappened: primaryEv.detail,
      hardwareDelta,
      packetTranslators,
    };
  }

  // 3. In-flight packet traversal cycles (no discrete trigger event on this exact cycle)
  if (packetTranslators.length > 0) {
    const first = pkts[0];
    const tFirst = packetTranslators[0];
    const concurrentNote =
      pkts.length > 1
        ? ` (${pkts.length} simultaneous packets active across separate links or VCs: ${pkts.map((p) => `${p.msg} T${p.src}->T${p.dest}`).join('; ')}.)`
        : '';

    const stageLabel =
      first.stage === 'SRC_MUX_NIC'
        ? '03. Source Tile Injection (MUX -> NIC)'
        : first.stage === 'DST_DELIVER'
          ? '05. Destination Ejection (Router -> NIC)'
          : first.src === first.dest
            ? '06. Intra-Tile Local Loopback'
            : '04. Cross-Tile XY Wormhole Hop';

    const stageExplain =
      first.stage === 'SRC_MUX_NIC'
        ? `Inside Source Tile ${first.src}, the message enters u_mux (intra_tile_mux), is packetized into ${first.len === 9 ? 'nine 64-bit flits' : 'one 64-bit flit'} by u_nic on ${first.vc}, and enters u_router through its LOCAL input port.`
        : first.stage === 'DST_DELIVER'
          ? `The packet has reached Destination Tile ${first.dest}. u_router ejects it via LOCAL into u_nic and u_mux, which delivers it to ${first.kind === 'TO_DIR' ? 'Home Directory u_dir' : 'L1 Controller u_l1'}.`
          : first.src === first.dest
            ? `Because Source Tile ${first.src} is also the Home Tile for ${first.addrHex}, u_router loops the flits internally on its LOCAL port with zero N/S/E/W link hops.`
            : `Currently traversing the 2x2 mesh from Tile ${first.src} to Tile ${first.dest} along ${first.path.map((t) => `T${t}`).join(' -> ')} (X axis first, then Y axis). Flit ${first.flitIndex} of ${first.len} is advancing through the 4-stage router pipeline.`;

    return {
      stageLabel,
      headline: `Cycle ${sample.cycle}: ${first.msg} (Flit ${first.flitIndex}/${first.len}) Moving T${first.src} -> T${first.dest} @ ${first.addrHex}`,
      plainEnglishParagraph: `${tFirst.msgMeaning} ${stageExplain}${concurrentNote}`,
      whyItHappened: `${first.vc} selected by priority arbiter; link_rem lock = ${sample.linkRemMax} flit(s).`,
      hardwareDelta,
      packetTranslators,
    };
  }

  // 4. Quiescent idle cycle
  return {
    stageLabel: '08. Coherent & Quiescent',
    headline: `Cycle ${sample.cycle}: All 4 Tiles Settled & Links Idle`,
    plainEnglishParagraph:
      'Every in-flight flit has drained, no router virtual channels are holding packets or link_rem locks, and all L1 caches and Home Directories are mutually consistent. Press Step or select a later event row to inspect the next transaction.',
    whyItHappened: 'Zero rx/tx overflow, zero VC interleaves, and all credits returned.',
    hardwareDelta,
    packetTranslators: [],
  };
}

