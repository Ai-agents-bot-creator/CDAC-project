import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRESET_SCENARIOS,
  buildFlitHeader,
  buildRandom60Ops,
  buildTbFullSuiteOps,
  decodeAddress,
  generateRandomOps,
  run2x2Simulation,
  translateCycleToPlainEnglish,
  xyRoutePath,
} from './noc2x2.ts';

test('address decoder extracts 2x2 home tile bits [12:11], L2 set [10:8], L1 set [7:6]', () => {
  const d0 = decodeAddress(0x00000040);
  assert.equal(d0.homeTile, 0);
  assert.equal(d0.l2Set, 0);
  assert.equal(d0.l1Set, 1);
  assert.equal(d0.inFpgaWindow, true);

  const d3 = decodeAddress(0x00001a80); // bits[12:11]=3, bits[10:8]=2, bits[7:6]=2
  assert.equal(d3.homeTile, 3);
  assert.equal(d3.homeCoord, '(1, 1)');
  assert.equal(d3.l2Set, 2);
  assert.equal(d3.l1Set, 2);
});

test('XY routing computes dimension-order path across 2x2 mesh without deadlocks', () => {
  assert.deepEqual(xyRoutePath(0, 3), [0, 2, 3]); // (0,0) -> (1,0) -> (1,1)
  assert.deepEqual(xyRoutePath(3, 1), [3, 1]); // (1,1) -> (0,1)
});

test('ZedBoard self-test passes with active-HIGH BTNC reset_sync and zero faults', () => {
  const res = run2x2Simulation({
    ops: PRESET_SCENARIOS.zedboard_selftest.ops,
    btncHoldCycles: 4,
  });

  // First 5 cycles remain in reset while BTNC=1 + 2-FF sync releases
  assert.equal(res.samples[0].btnc, 1);
  assert.equal(res.samples[0].rstN, 0);
  assert.equal(res.samples[6].rstN, 1);
  assert.equal(res.selfTestPassed, true);
  assert.equal(res.coreResponses.length, 3);
  assert.equal(res.coreResponses[0].hit, false);
  assert.equal(res.coreResponses[0].ack, true);
  assert.equal(res.coreResponses[1].hit, true);
  assert.equal(res.coreResponses[1].dataHex, 'A5A5_5A5A_1234_5678');
  assert.equal(res.coreResponses[2].hit, false);
  assert.equal(res.coreResponses[2].dataHex, '0000_0000_0000_0000');
  assert.ok(res.events.some((e) => e.block === 'CORE_PROC'));
  assert.equal(res.faults.vcInterleave, false);
  assert.equal(res.faults.dirCreditStall, false);
});

test('Cross-tile dirty forwarding & invalidation preserves single-writer coherence', () => {
  const res = run2x2Simulation({
    ops: PRESET_SCENARIOS.mesi_sharing_inv.ops,
    btncHoldCycles: 4,
  });

  assert.equal(res.selfTestPassed, true);
  assert.equal(res.coreResponses[1].tile, 2);
  assert.equal(res.coreResponses[1].dataHex, 'CAFE_BABE_0001_0001');
  assert.equal(res.coreResponses[3].tile, 0);
  assert.equal(res.coreResponses[3].dataHex, 'DEAD_BEEF_3333_3333');
  assert.ok(res.coverage.forwardingEvents >= 2);
  assert.ok(res.coverage.invalidationEvents >= 1);
});

test('B2 PLRU L1 set-conflict eviction clears victim way and writes dirty data back to memory', () => {
  const res = run2x2Simulation({
    ops: PRESET_SCENARIOS.l1_b2_conflict.ops,
    btncHoldCycles: 4,
    maxCycles: 260,
  });

  assert.equal(res.selfTestPassed, true);
  assert.ok(res.coverage.b2Evictions >= 1);
  assert.ok(res.memWrites.length >= 1);
  assert.equal(res.memWrites[0].dataHex, '1111_0000_0000_0001');
});

test('CORE_FLUSH invalidates dirty L1 line, emits PUTM writeback, and returns rsp_hit/rsp_ack', () => {
  const res = run2x2Simulation({
    ops: [
      { cycle: 8, tile: 0, kind: 'WRITE', addr: 0x00000040, dataHex: 'F105_CAFE_0000_0040' },
      { cycle: 40, tile: 0, kind: 'FLUSH', addr: 0x00000040 },
    ],
    btncHoldCycles: 4,
    maxCycles: 120,
  });

  assert.equal(res.selfTestPassed, true);
  assert.equal(res.coreResponses.length, 2);
  assert.equal(res.coreResponses[1].hit, true);
  assert.equal(res.coreResponses[1].ack, true);
  assert.ok(res.memWrites.some((mw) => mw.addrHex === '0x00000040' && mw.dataHex === 'F105_CAFE_0000_0040'));
  assert.ok(res.events.some((e) => e.block === 'CORE_PROC' && e.detail.includes('CORE_FLUSH')));
});

test('64-bit flit header encodes 9-flit cache-line packets cleanly on VC2_RESP/VC0_REQ', () => {
  const hdr = buildFlitHeader({
    destTile: 3,
    srcTile: 0,
    msg: 'DATA',
    addr: 0x00000040,
    excl: true,
  });
  assert.equal(hdr.vc, 'VC2_RESP');
  assert.equal(hdr.len, 9);
  assert.equal(hdr.tail, false);
  assert.equal(hdr.excl, true);
});

test('Deterministic PRNG randomized suites (Seeds 101, 202, 303) pass all 4-tile operations', () => {
  const ops101a = generateRandomOps(101, 14);
  const ops101b = generateRandomOps(101, 14);
  assert.deepEqual(ops101a, ops101b);

  for (const seed of [101, 202, 303]) {
    const ops = generateRandomOps(seed, 14);
    const res = run2x2Simulation({ ops, btncHoldCycles: 4 });
    assert.equal(res.selfTestPassed, true);
    assert.equal(res.faultInjected, false);
    assert.equal(res.faults.lenMismatch, false);
    assert.equal(res.faults.dataCorrupt, false);
    assert.equal(res.faults.resetPolarityFault, false);
    assert.equal(res.coreResponses.length, 14);
  }
});

test('Negative Case #1 (Active-LOW reset trap) stalls rst_n=0 and holds LED1 PASS=0', () => {
  const sc = PRESET_SCENARIOS.fail_reset_polarity;
  const res = run2x2Simulation({
    ops: sc.ops,
    btncHoldCycles: sc.btncHoldCycles,
    faultMode: sc.faultMode,
  });

  assert.equal(res.selfTestPassed, false);
  assert.equal(res.faults.resetPolarityFault, true);
  assert.equal(res.coreResponses.length, 0);
  const tailLed = res.samples[res.samples.length - 1].led;
  assert.equal((tailLed >> 1) & 1, 0);
});

test('Negative Case #2 (Backing-mem bit-flip) asserts LED2 ERR=1 and clears LED1 PASS=0', () => {
  const sc = PRESET_SCENARIOS.fail_data_corruption;
  const res = run2x2Simulation({
    ops: sc.ops,
    btncHoldCycles: sc.btncHoldCycles,
    faultMode: sc.faultMode,
  });

  assert.equal(res.selfTestPassed, false);
  assert.equal(res.faults.dataCorrupt, true);
  const tailLed = res.samples[res.samples.length - 1].led;
  assert.equal((tailLed >> 2) & 1, 1); // LED[2] ERR=1
  assert.equal((tailLed >> 1) & 1, 0); // LED[1] PASS=0
  assert.ok(res.events.some((e) => e.detail.includes('[FAULT-CAUGHT]')));
});

test('Negative Case #3 (Malformed flit length) fires len_mismatch and asserts LED2 ERR=1', () => {
  const sc = PRESET_SCENARIOS.fail_len_mismatch;
  const res = run2x2Simulation({
    ops: sc.ops,
    btncHoldCycles: sc.btncHoldCycles,
    faultMode: sc.faultMode,
  });

  assert.equal(res.selfTestPassed, false);
  assert.equal(res.faults.lenMismatch, true);
  assert.equal(res.faults.rxOflow, true);
  const tailLed = res.samples[res.samples.length - 1].led;
  assert.equal((tailLed >> 2) & 1, 1); // LED[2] ERR=1
  assert.equal((tailLed >> 1) & 1, 0); // LED[1] PASS=0
});

test('TB Run All & 60-op multi-seed suites execute completely and emit per-transaction vivadoTerminal trace', () => {
  const rand60 = buildRandom60Ops();
  assert.equal(rand60.length, 60);

  const sc = PRESET_SCENARIOS.tb_run_all;
  const res = run2x2Simulation({ ops: sc.ops, btncHoldCycles: sc.btncHoldCycles });

  assert.equal(res.selfTestPassed, true);
  assert.equal(res.faults.lenMismatch, false);
  assert.equal(res.faults.vcInterleave, false);
  assert.ok(res.coreResponses.length >= 68);
  assert.ok(res.logs.vivadoTerminal.includes('[RAND S101 #01/20]'));
  assert.ok(res.logs.vivadoTerminal.includes('[RAND S101 #20/20]'));
  assert.ok(res.logs.vivadoTerminal.includes('[RAND S202 #20/20]'));
  assert.ok(res.logs.vivadoTerminal.includes('[RAND S303 #20/20]'));
  assert.ok(res.logs.vivadoTerminal.includes('TB_MESH_2X2 PASSED'));
  assert.ok(res.samples.some((s) => s.activePackets.length > 0 && s.activePackets[0].path.length >= 1));

  // Verify buildTbFullSuiteOps exports same sequence
  assert.equal(buildTbFullSuiteOps().length, 70);
});

test('Cycle samples expose non-empty stageNarration and SRC_MUX_NIC -> XY_MESH -> DST_DELIVER packet stages', () => {
  const sc = PRESET_SCENARIOS.mesi_sharing_inv;
  const res = run2x2Simulation({ ops: sc.ops, btncHoldCycles: sc.btncHoldCycles });

  assert.ok(res.samples.length > 40);
  assert.ok(res.samples.every((s) => typeof s.stageNarration === 'string' && s.stageNarration.length > 0));

  const stagesSeen = new Set<string>();
  let sawMultiFlitBody = false;
  for (const s of res.samples) {
    for (const pkt of s.activePackets) {
      stagesSeen.add(pkt.stage);
      assert.ok(pkt.flitIndex >= 1 && pkt.flitIndex <= pkt.len);
      assert.ok(pkt.kind === 'TO_DIR' || pkt.kind === 'TO_L1');
      assert.ok(pkt.phaseDetail.includes(pkt.msg));
      if (pkt.len === 9 && pkt.flitIndex > 1) {
        sawMultiFlitBody = true;
      }
    }
  }

  assert.ok(stagesSeen.has('SRC_MUX_NIC'));
  assert.ok(stagesSeen.has('XY_MESH'));
  assert.ok(stagesSeen.has('DST_DELIVER'));
  assert.equal(sawMultiFlitBody, true);
});

test('translateCycleToPlainEnglish translates reset, XY multi-hop, 9-flit link_rem atomicity, and faults', () => {
  const sc = PRESET_SCENARIOS.mesi_sharing_inv;
  const res = run2x2Simulation({ ops: sc.ops, btncHoldCycles: sc.btncHoldCycles });

  // Reset cycle
  const resetT = translateCycleToPlainEnglish(res.samples[0], res.events, sc.ops, sc.faultMode);
  assert.equal(resetT.stageLabel, '01. Reset Hold');
  assert.ok(resetT.plainEnglishParagraph.includes('BTNC'));
  assert.ok(resetT.hardwareDelta.includes('LED[3:0]'));

  // Multi-hop cross-tile 9-flit packet (e.g. DATA or DATAFWD from/to Tile 2 or Tile 3)
  const nineFlitMultiHop = res.samples.find((s) =>
    s.activePackets.some((p) => p.len === 9 && p.path.length >= 2 && p.stage === 'XY_MESH')
  );
  assert.ok(nineFlitMultiHop, 'Expected a multi-hop 9-flit XY_MESH cycle in mesi_sharing_inv');
  const hopT = translateCycleToPlainEnglish(nineFlitMultiHop, res.events, sc.ops, sc.faultMode);
  assert.ok(hopT.packetTranslators.length >= 1);
  const ninePkt = hopT.packetTranslators.find((p) => p.len === 9)!;
  assert.ok(ninePkt.routeExplanation.includes('Dimension-order XY path:'));
  assert.ok(ninePkt.routeExplanation.includes('finish X travel before turning onto Y'));
  assert.ok(ninePkt.flitAtomicity.includes('9-flit cache line'));
  assert.ok(ninePkt.flitAtomicity.includes('link_rem='));
  assert.ok(ninePkt.vcProof.includes('Priority 0') || ninePkt.vcProof.includes('Priority'));
  assert.ok(ninePkt.addrDecodeNote.includes('bits[12:11]='));

  // Fault trap scenario
  const faultSc = PRESET_SCENARIOS.fail_len_mismatch;
  const faultRes = run2x2Simulation({
    ops: faultSc.ops,
    btncHoldCycles: faultSc.btncHoldCycles,
    faultMode: faultSc.faultMode,
  });
  const faultCycle = faultRes.events.find((e) => e.detail.includes('[FAULT-CAUGHT]'))?.cycle ?? 14;
  const faultT = translateCycleToPlainEnglish(
    faultRes.samples[faultCycle],
    faultRes.events,
    faultSc.ops,
    faultSc.faultMode
  );
  assert.equal(faultT.stageLabel, 'Fault Trap Triggered');
  assert.ok(faultT.plainEnglishParagraph.includes('len_mismatch'));
});


