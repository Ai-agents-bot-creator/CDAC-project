import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Check, Download, Plus, Trash2, RotateCcw, Play, Pause, SkipForward } from 'lucide-react';
import {
  PRESET_SCENARIOS,
  generateRandomOps,
  run2x2Simulation,
  type CoreOp,
  type CycleSample,
  type FaultMode,
  type L1State,
} from '../simulation/noc2x2';

type LogTabKey = 'vivadoTerminal' | 'combined' | 'l1Mesi' | 'dirCtrl' | 'l2Mem' | 'routerNic' | 'fpgaTop';

const LOG_TABS: { key: LogTabKey; label: string }[] = [
  { key: 'vivadoTerminal', label: 'Vivado Terminal' },
  { key: 'combined', label: 'Combined Matrix' },
  { key: 'l1Mesi', label: 'L1 MESI' },
  { key: 'dirCtrl', label: 'Directory' },
  { key: 'l2Mem', label: 'L2 / Memory' },
  { key: 'routerNic', label: 'Router / NIC' },
  { key: 'fpgaTop', label: 'FPGA Top' },
];

function stateTone(state: L1State): { fill: string; stroke: string; text: string } {
  switch (state) {
    case 'M':
      return { fill: '#FEF3C7', stroke: '#D97706', text: '#92400E' };
    case 'E':
      return { fill: '#DBEAFE', stroke: '#2563EB', text: '#1E40AF' };
    case 'S':
      return { fill: '#CCFBF1', stroke: '#0F766E', text: '#115E59' };
    case 'IS_D':
    case 'IM_D':
    case 'SM_D':
      return { fill: '#EDE9FE', stroke: '#7C3AED', text: '#5B21B6' };
    default:
      return { fill: '#F8FAFC', stroke: '#CBD5E1', text: '#475569' };
  }
}

export const SimulatorView: React.FC = () => {
  const [presetKey, setPresetKey] = useState<string>('zedboard_selftest');
  const [btncHold, setBtncHold] = useState<number>(PRESET_SCENARIOS.zedboard_selftest.btncHoldCycles);
  const [ops, setOps] = useState<CoreOp[]>(PRESET_SCENARIOS.zedboard_selftest.ops);
  const [faultMode, setFaultMode] = useState<FaultMode>('none');
  const [randSeed, setRandSeed] = useState<number>(101);
  const [randCount, setRandCount] = useState<number>(20);
  const [cursorIdx, setCursorIdx] = useState<number | null>(null);
  const [playingWf, setPlayingWf] = useState<boolean>(false);
  const [selectedTile, setSelectedTile] = useState<number>(0);
  const [showAllWays, setShowAllWays] = useState<boolean>(false);
  const [logTab, setLogTab] = useState<LogTabKey>('vivadoTerminal');
  const [copiedLog, setCopiedLog] = useState<boolean>(false);

  // Custom Core Op draft inputs
  const [draftCycle, setDraftCycle] = useState<number>(80);
  const [draftTile, setDraftTile] = useState<number>(1);
  const [draftKind, setDraftKind] = useState<'READ' | 'WRITE' | 'FLUSH'>('WRITE');
  const [draftAddr, setDraftAddr] = useState<string>('00000040');
  const [draftData, setDraftData] = useState<string>('BEEF_CAFE_0001_0002');
  const [opError, setOpError] = useState<string>('');

  const sim = useMemo(() => {
    return run2x2Simulation({ ops, btncHoldCycles: btncHold, faultMode });
  }, [ops, btncHold, faultMode]);

  const activeSampleIdx =
    cursorIdx !== null ? Math.min(cursorIdx, Math.max(0, sim.samples.length - 1)) : Math.max(0, sim.samples.length - 1);
  const activeSample: CycleSample | undefined = sim.samples[activeSampleIdx];

  useEffect(() => {
    if (!playingWf) return;
    const stepSize = sim.samples.length > 500 ? 8 : 2;
    const timer = window.setInterval(() => {
      setCursorIdx((prev) => {
        const cur = prev ?? 0;
        if (cur + stepSize >= sim.samples.length - 1) {
          setPlayingWf(false);
          return sim.samples.length - 1;
        }
        return cur + stepSize;
      });
    }, 90);
    return () => window.clearInterval(timer);
  }, [playingWf, sim.samples.length]);

  const selectPreset = (key: string, switchLog = false) => {
    const p = PRESET_SCENARIOS[key];
    if (!p) return;
    setPresetKey(key);
    setBtncHold(p.btncHoldCycles);
    setOps([...p.ops]);
    setFaultMode(p.faultMode ?? 'none');
    setPlayingWf(false);
    setCursorIdx(null);
    setOpError('');
    if (switchLog) setLogTab('vivadoTerminal');
  };

  const applyRandomSeed = (seedVal: number, countVal: number) => {
    const safeSeed = Math.max(1, Math.min(99999, Math.round(seedVal) || 101));
    const safeCount = Math.max(4, Math.min(60, Math.round(countVal) || 20));
    setRandSeed(safeSeed);
    setRandCount(safeCount);
    setPresetKey(`custom_seed_${safeSeed}`);
    setFaultMode('none');
    setOps(generateRandomOps(safeSeed, safeCount, 8, 28, `RAND S${safeSeed}`));
    setPlayingWf(false);
    setCursorIdx(null);
    setLogTab('vivadoTerminal');
    setOpError('');
  };

  const addCustomOp = () => {
    const cleanedAddr = draftAddr.replace(/^0x/i, '').trim();
    const parsedAddr = Number.parseInt(cleanedAddr, 16);
    if (!cleanedAddr || Number.isNaN(parsedAddr)) {
      setOpError('Enter a valid 32-bit hex address.');
      return;
    }
    const safeCycle = Math.max(btncHold + 3, Math.min(550, Math.round(draftCycle) || btncHold + 4));
    const nextOps: CoreOp[] = [
      ...ops,
      {
        cycle: safeCycle,
        tile: draftTile,
        kind: draftKind,
        addr: parsedAddr >>> 0,
        dataHex: draftKind === 'WRITE' ? draftData.trim() || 'A5A5_5A5A_1234_5678' : undefined,
      },
    ].sort((a, b) => a.cycle - b.cycle);
    setOps(nextOps);
    setOpError('');
  };

  const removeOp = (idx: number) => {
    setOps((prev) => prev.filter((_, i) => i !== idx));
  };

  const downloadActiveLog = () => {
    const text = sim.logs[logTab];
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zedboard_2x2_${logTab}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyActiveLog = async () => {
    try {
      await navigator.clipboard.writeText(sim.logs[logTab]);
      setCopiedLog(true);
      window.setTimeout(() => setCopiedLog(false), 1600);
    } catch {
      // Ignore clipboard unavailability in headless environments
    }
  };

  // Waveform geometry
  const wfLeft = 148;
  const wfWidth = 732;
  const wfTotalW = 920;
  const wfTotalH = 332;
  const nSamples = Math.max(1, sim.samples.length);
  const xForCycle = (c: number) => wfLeft + (c / Math.max(1, nSamples - 1)) * wfWidth;

  const handleWaveformPointer = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * wfTotalW;
    if (svgX < wfLeft) {
      setCursorIdx(0);
      return;
    }
    const ratio = Math.max(0, Math.min(1, (svgX - wfLeft) / wfWidth));
    setCursorIdx(Math.round(ratio * Math.max(0, nSamples - 1)));
  };

  const binaryStepPath = (yHigh: number, yLow: number, fn: (s: CycleSample) => number) => {
    if (sim.samples.length === 0) return '';
    const cmds: string[] = [];
    for (let i = 0; i < sim.samples.length; i++) {
      const x = xForCycle(i).toFixed(1);
      const y = fn(sim.samples[i]) ? yHigh : yLow;
      if (i === 0) {
        cmds.push(`M ${x} ${y}`);
      } else {
        const prevY = fn(sim.samples[i - 1]) ? yHigh : yLow;
        if (prevY !== y) cmds.push(`L ${x} ${prevY}`);
        cmds.push(`L ${x} ${y}`);
      }
    }
    return cmds.join(' ');
  };

  // Build compressed segments for digital bus tracks (State / VC / LED)
  const buildSegments = <T,>(getVal: (s: CycleSample) => T) => {
    const segs: { start: number; end: number; val: T }[] = [];
    for (let i = 0; i < sim.samples.length; i++) {
      const val = getVal(sim.samples[i]);
      if (segs.length === 0 || segs[segs.length - 1].val !== val) {
        segs.push({ start: i, end: i + 1, val });
      } else {
        segs[segs.length - 1].end = i + 1;
      }
    }
    return segs;
  };

  const t0Segs = useMemo(() => buildSegments((s) => s.l1States[0]), [sim.samples]);
  const t1Segs = useMemo(() => buildSegments((s) => s.l1States[1]), [sim.samples]);
  const d0Segs = useMemo(() => buildSegments((s) => s.dirStates[0]), [sim.samples]);
  const vcSegs = useMemo(() => buildSegments((s) => (s.activeFlits > 0 ? s.activeVcLabel : 'IDLE')), [sim.samples]);
  const ledSegs = useMemo(() => buildSegments((s) => s.led), [sim.samples]);

  const tileWays = sim.l1Ways[selectedTile] ?? [];
  const filteredWays = showAllWays
    ? tileWays
    : tileWays.filter((w) => w.valid || w.state !== 'I');

  return (
    <div className="space-y-5">
      {/* 1. Scenario & Stimulus Controls */}
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Cycle-Accurate 2x2 Mesh Simulator &amp; Matrix Waveform
            </h2>
            <p className="text-xs text-slate-500">
              {PRESET_SCENARIOS[presetKey]?.summary ?? 'Custom 2x2 stimulus running golden RTL transition model'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="sim-preset-select" className="text-xs font-medium text-slate-600">
              Scenario:
            </label>
            <select
              id="sim-preset-select"
              value={PRESET_SCENARIOS[presetKey] ? presetKey : ''}
              onChange={(e) => selectPreset(e.target.value)}
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
            >
              {!PRESET_SCENARIOS[presetKey] && (
                <option value="">Random Seed {randSeed} ({randCount} ops)</option>
              )}
              {Object.values(PRESET_SCENARIOS).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <label htmlFor="btnc-hold-input" className="ml-2 text-xs font-medium text-slate-600">
              BTNC Hold:
            </label>
            <input
              id="btnc-hold-input"
              type="number"
              min={1}
              max={16}
              value={btncHold}
              onChange={(e) => setBtncHold(Math.max(1, Math.min(16, Number(e.target.value) || 4)))}
              className="w-16 rounded border border-slate-300 px-2 py-1 text-center font-mono text-xs tabular-nums"
            />
            <button
              type="button"
              onClick={() => selectPreset(PRESET_SCENARIOS[presetKey] ? presetKey : 'zedboard_selftest')}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          </div>
        </div>

        {/* Multi-Seed PRNG & Fault-Injection Bar ("Two Sides of a Coin") */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded border border-slate-200 bg-slate-50 px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-700">Random Seed Generator:</span>
            <input
              aria-label="Random seed"
              type="number"
              min={1}
              max={99999}
              value={randSeed}
              onChange={(e) => setRandSeed(Number(e.target.value))}
              className="w-20 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs tabular-nums"
            />
            <label className="text-xs text-slate-600">Ops:</label>
            <input
              aria-label="Random op count"
              type="number"
              min={4}
              max={60}
              value={randCount}
              onChange={(e) => setRandCount(Number(e.target.value))}
              className="w-14 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs tabular-nums"
            />
            <button
              type="button"
              onClick={() => applyRandomSeed(randSeed, randCount)}
              className="whitespace-nowrap shrink-0 rounded bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-800"
            >
              Generate PASS Suite
            </button>
            <button
              type="button"
              onClick={() => selectPreset('tb_run_all', true)}
              className="whitespace-nowrap shrink-0 rounded border border-teal-600 bg-white px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-50"
            >
              Run All (Directed + 60 Random)
            </button>
            <button
              type="button"
              onClick={() => selectPreset('rand_60_suite', true)}
              className="whitespace-nowrap shrink-0 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              60 Random (101/202/303)
            </button>
            {[101, 202, 303].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => applyRandomSeed(s, randCount)}
                className="whitespace-nowrap shrink-0 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                Seed {s}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="fault-inject-select" className="text-xs font-semibold text-slate-700">
              Fault Injection (FAIL Coin Side):
            </label>
            <select
              id="fault-inject-select"
              value={faultMode}
              onChange={(e) => setFaultMode(e.target.value as FaultMode)}
              className={`rounded border px-2.5 py-1 text-xs font-semibold ${
                faultMode === 'none'
                  ? 'border-slate-300 bg-white text-slate-800'
                  : 'border-rose-400 bg-rose-50 text-rose-800'
              }`}
            >
              <option value="none">None — Clean Coherence (PASS)</option>
              <option value="data_corruption">Backing-Mem Bit-Flip (FAIL -&gt; LED2)</option>
              <option value="len_mismatch">Malformed Flit Length (FAIL -&gt; LED2)</option>
              <option value="reset_active_low">Active-LOW Reset Polarity Bug (FAIL)</option>
            </select>
          </div>
        </div>

        {/* Custom Op Adder + Active Queue */}
        <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-5">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Inject Core Transaction
            </div>
            <div className="grid grid-cols-5 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500">Cycle</label>
                <input
                  type="number"
                  min={btncHold + 3}
                  max={550}
                  value={draftCycle}
                  onChange={(e) => setDraftCycle(Number(e.target.value))}
                  className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500">Tile</label>
                <select
                  aria-label="Inject tile"
                  value={draftTile}
                  onChange={(e) => setDraftTile(Number(e.target.value))}
                  className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-xs"
                >
                  {[0, 1, 2, 3].map((t) => (
                    <option key={t} value={t}>
                      T{t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500">Op</label>
                <select
                  aria-label="Inject operation kind"
                  value={draftKind}
                  onChange={(e) => setDraftKind(e.target.value as 'READ' | 'WRITE' | 'FLUSH')}
                  className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-xs"
                >
                  <option value="WRITE">WRITE</option>
                  <option value="READ">READ</option>
                  <option value="FLUSH">FLUSH</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] text-slate-500">Addr (Hex)</label>
                <input
                  type="text"
                  value={draftAddr}
                  onChange={(e) => setDraftAddr(e.target.value)}
                  className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs"
                />
              </div>
            </div>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label className="block text-[11px] text-slate-500">64-bit Write Pattern (Hex)</label>
                <input
                  type="text"
                  disabled={draftKind !== 'WRITE'}
                  value={draftData}
                  onChange={(e) => setDraftData(e.target.value)}
                  className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs disabled:bg-slate-100 disabled:text-slate-400"
                />
              </div>
              <button
                type="button"
                onClick={addCustomOp}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Op
              </button>
            </div>
            {opError && <div className="text-xs font-medium text-rose-700">{opError}</div>}
          </div>

          <div className="lg:col-span-7">
            <div className="mb-1.5 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
              <span>Scheduled Stimulus ({ops.length} core ops)</span>
              <span className="font-mono normal-case text-slate-600 tabular-nums">
                {sim.cycles} cycles ({sim.cycles * 10} ns @ 100 MHz)
              </span>
            </div>
            <div className="max-h-24 overflow-y-auto rounded border border-slate-200 bg-slate-50 divide-y divide-slate-200">
              {ops.map((op, i) => (
                <div
                  key={`${op.cycle}-${op.tile}-${op.addr}-${i}`}
                  className="flex items-center justify-between gap-2 px-2.5 py-1 font-mono text-[11px] text-slate-700"
                >
                  <span className="tabular-nums">
                    c{op.cycle} · Tile {op.tile} · <strong>{op.kind}</strong> · 0x
                    {(op.addr >>> 0).toString(16).toUpperCase().padStart(8, '0')}
                    {op.dataHex ? ` = ${op.dataHex}` : ''}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove op at cycle ${op.cycle}`}
                    onClick={() => removeOp(i)}
                    className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-rose-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              {ops.length === 0 && (
                <div className="px-3 py-2 text-xs text-slate-500">
                  No core ops scheduled. Add an op or select a preset scenario.
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Verification Coverage & Pass/Fail Verdict Strip */}
      {(() => {
        const hasFault =
          sim.faults.rxOflow ||
          sim.faults.txOflow ||
          sim.faults.vcInterleave ||
          sim.faults.dirCreditStall ||
          sim.faults.lenMismatch ||
          sim.faults.dataCorrupt ||
          sim.faults.resetPolarityFault;
        const faultTag = sim.faults.dataCorrupt
          ? 'chk_data mismatch'
          : sim.faults.lenMismatch
            ? 'len_mismatch[0]'
            : sim.faults.resetPolarityFault
              ? 'rst_n stuck LOW'
              : '0 FAULTS';
        return (
          <>
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-2 text-xs ${
                hasFault
                  ? 'border-rose-300 bg-rose-50 text-rose-900'
                  : sim.selfTestPassed
                    ? 'border-teal-300 bg-teal-50 text-teal-900'
                    : 'border-amber-300 bg-amber-50 text-amber-900'
              }`}
            >
              <div>
                <strong className="uppercase tracking-wider">
                  {hasFault ? 'FAIL — FAULT CAUGHT BY TESTBENCH:' : sim.selfTestPassed ? 'PASS — VERIFIED CLEAN:' : 'PENDING:'}
                </strong>{' '}
                {sim.faultSummary}
              </div>
              <span className="font-mono text-[11px] font-bold">
                Final LED[3:0] = {(sim.samples[sim.samples.length - 1]?.led ?? 0).toString(2).padStart(4, '0')}
              </span>
            </div>

            <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                {
                  label: 'Self-Test Verdict',
                  val: hasFault ? 'FAIL' : sim.selfTestPassed ? 'PASS' : 'PENDING',
                  sub: `${sim.coreResponses.length} core responses`,
                  accent: hasFault ? 'text-rose-700' : sim.selfTestPassed ? 'text-teal-700' : 'text-amber-700',
                },
                {
                  label: 'Packet Flits',
                  val: String(sim.coverage.packetFlitsTransferred),
                  sub: `${sim.coverage.nineFlitPackets} x 9-flit frames`,
                  accent: 'text-slate-900',
                },
                {
                  label: 'B2 Evictions',
                  val: String(sim.coverage.b2Evictions),
                  sub: 'PLRU dirty victim PUTM',
                  accent: 'text-slate-900',
                },
                {
                  label: 'Fwd / Invalidate',
                  val: `${sim.coverage.forwardingEvents} / ${sim.coverage.invalidationEvents}`,
                  sub: 'Dirty M->S & INVACK',
                  accent: 'text-slate-900',
                },
                {
                  label: 'VCs Exercised',
                  val: `${sim.coverage.vcsUsed.length} / 4`,
                  sub: sim.coverage.vcsUsed.join(', ') || 'None',
                  accent: 'text-slate-900',
                },
                {
                  label: 'Protocol & Link Faults',
                  val: hasFault ? 'FAULT CAUGHT' : '0 FAULTS',
                  sub: hasFault ? faultTag : 'No VC interleave / RX oflow',
                  accent: hasFault ? 'text-rose-700' : 'text-teal-700',
                },
              ].map((card) => (
                <div key={card.label} className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    {card.label}
                  </div>
                  <div className={`mt-1 font-display text-lg font-bold tabular-nums ${card.accent}`}>
                    {card.val}
                  </div>
                  <div className="truncate text-[11px] text-slate-500">{card.sub}</div>
                </div>
              ))}
            </section>
          </>
        );
      })()}

      {/* 3. Multi-Channel SVG Digital Timing Waveform */}
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Digital Timing Waveform (Click, drag, or play)
            </h3>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  if (!playingWf && (cursorIdx === null || cursorIdx >= sim.samples.length - 1)) {
                    setCursorIdx(0);
                  }
                  setPlayingWf((p) => !p);
                }}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded bg-teal-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-teal-800"
              >
                {playingWf ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                {playingWf ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlayingWf(false);
                  setCursorIdx((c) => Math.min(sim.samples.length - 1, (c ?? 0) + 1));
                }}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <SkipForward className="h-3 w-3" />
                +1c
              </button>
            </div>
          </div>
          {activeSample && (
            <div className="flex flex-wrap items-center gap-3 rounded border border-slate-200 bg-slate-50 px-3 py-1 font-mono text-[11px] text-slate-700 tabular-nums">
              <span><strong>c{activeSample.cycle}</strong> ({activeSample.timeNs} ns)</span>
              <span>BTNC={activeSample.btnc}</span>
              <span>rst_n={activeSample.rstN}</span>
              <span>T0={activeSample.l1States[0]}</span>
              <span>T1={activeSample.l1States[1]}</span>
              <span>D0={activeSample.dirStates[0]}</span>
              <span>link_rem={activeSample.linkRemMax}</span>
              <span>LED={activeSample.led.toString(2).padStart(4, '0')}</span>
            </div>
          )}
        </div>

        {/* Synchronized Active XY Hops Strip */}
        {activeSample && activeSample.activePackets.length > 0 && (
          <div className="mb-2.5 flex flex-wrap items-center gap-3 rounded border border-teal-200 bg-teal-50/70 px-3 py-1.5 font-mono text-[11px] text-teal-950">
            <span className="font-sans font-semibold text-teal-800">In-Flight XY Packets:</span>
            {activeSample.activePackets.map((pkt) => (
              <span key={pkt.id} className="tabular-nums">
                [{pkt.vc} · {pkt.msg} ({pkt.len}F) · {pkt.path.map((p) => `T${p}`).join('→')} @ {pkt.addrHex}]
              </span>
            ))}
          </div>
        )}

        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 ${wfTotalW} ${wfTotalH}`}
            onClick={handleWaveformPointer}
            onMouseMove={(e) => {
              if (e.buttons === 1) handleWaveformPointer(e);
            }}
            className="h-auto w-full min-w-[740px] cursor-crosshair rounded border border-slate-200 bg-white select-none"
            role="img"
            aria-label="Digital timing waveform across ZedBoard reset, L1 MESI, Directory, NoC VCs, and LEDs"
          >
            {/* Background alternating track bands */}
            {[
              { name: 'clk_100mhz (Y9)', y: 24, h: 30 },
              { name: 'BTNC (P16)', y: 58, h: 30 },
              { name: 'rst_n (sync)', y: 92, h: 30 },
              { name: 'Tile 0 L1 MESI', y: 126, h: 32 },
              { name: 'Tile 1 L1 MESI', y: 162, h: 32 },
              { name: 'Dir 0 State', y: 198, h: 32 },
              { name: 'NoC Wire / VC', y: 234, h: 32 },
              { name: 'fpga_mem RD/WR', y: 270, h: 28 },
              { name: 'LED[3:0] (Bank33)', y: 302, h: 26 },
            ].map((row, idx) => (
              <g key={row.name}>
                <rect
                  x="0"
                  y={row.y}
                  width={wfTotalW}
                  height={row.h}
                  fill={idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC'}
                />
                <text
                  x="10"
                  y={row.y + row.h / 2 + 4}
                  fontSize="10.5"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="600"
                  fill="#334155"
                >
                  {row.name}
                </text>
                <line x1="0" y1={row.y + row.h} x2={wfTotalW} y2={row.y + row.h} stroke="#E2E8F0" strokeWidth="1" />
              </g>
            ))}

            {/* Time Grid Ticks */}
            {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
              const c = Math.round(frac * Math.max(0, nSamples - 1));
              const x = xForCycle(c);
              return (
                <g key={frac}>
                  <line x1={x} y1="20" x2={x} y2={wfTotalH} stroke="#E2E8F0" strokeDasharray="3 3" strokeWidth="1" />
                  <text x={x - 12} y="15" fontSize="9.5" fontFamily="JetBrains Mono" fill="#64748B">
                    {c * 10}ns
                  </text>
                </g>
              );
            })}

            <line x1={wfLeft} y1="18" x2={wfLeft} y2={wfTotalH} stroke="#CBD5E1" strokeWidth="1.2" />

            {/* Clock schematic ticks */}
            <path
              d={Array.from({ length: 44 }, (_, i) => {
                const x1 = wfLeft + (i / 44) * wfWidth;
                const xm = wfLeft + ((i + 0.5) / 44) * wfWidth;
                const x2 = wfLeft + ((i + 1) / 44) * wfWidth;
                return `M ${x1.toFixed(1)} 47 L ${x1.toFixed(1)} 31 L ${xm.toFixed(1)} 31 L ${xm.toFixed(1)} 47 L ${x2.toFixed(1)} 47`;
              }).join(' ')}
              fill="none"
              stroke="#64748B"
              strokeWidth="1.2"
            />

            {/* BTNC & rst_n */}
            <path d={binaryStepPath(64, 82, (s) => s.btnc)} fill="none" stroke="#D97706" strokeWidth="2" />
            <path d={binaryStepPath(98, 116, (s) => s.rstN)} fill="none" stroke="#0F766E" strokeWidth="2" />

            {/* Tile 0 L1 Bus */}
            {t0Segs.map((seg, i) => {
              const x1 = xForCycle(seg.start);
              const x2 = xForCycle(Math.min(nSamples - 1, seg.end));
              const w = Math.max(3, x2 - x1);
              const tone = stateTone(seg.val);
              return (
                <g key={i}>
                  <rect x={x1} y="131" width={w} height="22" rx="2" fill={tone.fill} stroke={tone.stroke} strokeWidth="1.2" />
                  {w > 22 && (
                    <text x={x1 + 4} y="145" fontSize="9.5" fontFamily="JetBrains Mono" fontWeight="700" fill={tone.text}>
                      {seg.val}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Tile 1 L1 Bus */}
            {t1Segs.map((seg, i) => {
              const x1 = xForCycle(seg.start);
              const x2 = xForCycle(Math.min(nSamples - 1, seg.end));
              const w = Math.max(3, x2 - x1);
              const tone = stateTone(seg.val);
              return (
                <g key={i}>
                  <rect x={x1} y="167" width={w} height="22" rx="2" fill={tone.fill} stroke={tone.stroke} strokeWidth="1.2" />
                  {w > 22 && (
                    <text x={x1 + 4} y="181" fontSize="9.5" fontFamily="JetBrains Mono" fontWeight="700" fill={tone.text}>
                      {seg.val}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Dir 0 Bus */}
            {d0Segs.map((seg, i) => {
              const x1 = xForCycle(seg.start);
              const x2 = xForCycle(Math.min(nSamples - 1, seg.end));
              const w = Math.max(3, x2 - x1);
              const active = seg.val !== 'DIR_I';
              return (
                <g key={i}>
                  <rect
                    x={x1}
                    y="203"
                    width={w}
                    height="22"
                    rx="2"
                    fill={active ? '#EFF6FF' : '#F8FAFC'}
                    stroke={active ? '#2563EB' : '#CBD5E1'}
                    strokeWidth="1.2"
                  />
                  {w > 34 && (
                    <text x={x1 + 4} y="217" fontSize="9" fontFamily="JetBrains Mono" fontWeight="700" fill={active ? '#1E40AF' : '#64748B'}>
                      {seg.val.replace('DIR_', '')}
                    </text>
                  )}
                </g>
              );
            })}

            {/* NoC VC Activity Bus */}
            {vcSegs.map((seg, i) => {
              const x1 = xForCycle(seg.start);
              const x2 = xForCycle(Math.min(nSamples - 1, seg.end));
              const w = Math.max(3, x2 - x1);
              const busy = seg.val !== 'IDLE';
              return (
                <g key={i}>
                  <rect
                    x={x1}
                    y="239"
                    width={w}
                    height="22"
                    rx="2"
                    fill={busy ? '#CCFBF1' : '#F8FAFC'}
                    stroke={busy ? '#0F766E' : '#CBD5E1'}
                    strokeWidth="1.2"
                  />
                  {w > 48 && busy && (
                    <text x={x1 + 4} y="253" fontSize="9" fontFamily="JetBrains Mono" fontWeight="700" fill="#115E59">
                      {seg.val}
                    </text>
                  )}
                </g>
              );
            })}

            {/* fpga_mem RD / WR pulses */}
            <path
              d={binaryStepPath(274, 292, (s) => (s.memRdMask | s.memWrMask ? 1 : 0))}
              fill="none"
              stroke="#1D4ED8"
              strokeWidth="2"
            />

            {/* LED[3:0] */}
            {ledSegs.map((seg, i) => {
              const x1 = xForCycle(seg.start);
              const x2 = xForCycle(Math.min(nSamples - 1, seg.end));
              const w = Math.max(3, x2 - x1);
              const err = (seg.val & 0b0100) !== 0;
              const pass = !err && (seg.val & 0b0010) !== 0;
              return (
                <g key={i}>
                  <rect
                    x={x1}
                    y="305"
                    width={w}
                    height="20"
                    rx="2"
                    fill={err ? '#FEE2E2' : pass ? '#DCFCE7' : '#F8FAFC'}
                    stroke={err ? '#DC2626' : pass ? '#15803D' : '#CBD5E1'}
                    strokeWidth="1.1"
                  />
                  {w > 34 && (
                    <text
                      x={x1 + 4}
                      y="318"
                      fontSize="9"
                      fontFamily="JetBrains Mono"
                      fontWeight="700"
                      fill={err ? '#991B1B' : pass ? '#166534' : '#475569'}
                    >
                      {seg.val.toString(2).padStart(4, '0')}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Interactive Cursor Hairline */}
            {activeSample && (
              <line
                x1={xForCycle(activeSample.cycle)}
                y1="18"
                x2={xForCycle(activeSample.cycle)}
                y2={wfTotalH}
                stroke="#0F766E"
                strokeWidth="1.8"
              />
            )}
          </svg>
        </div>
      </section>

      {/* 4. Hardware Array Inspectors: L1 Cache & Directory State */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Per-Tile L1 Cache Array */}
        <div className="rounded-lg border border-slate-200 bg-white lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900">L1 Cache Lines</h3>
              <div className="flex items-center gap-1">
                {[0, 1, 2, 3].map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setSelectedTile(t)}
                    className={`rounded border px-2 py-0.5 font-mono text-xs font-medium ${
                      selectedTile === t
                        ? 'border-teal-600 bg-teal-50 text-teal-800'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    T{t}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={showAllWays}
                onChange={(e) => setShowAllWays(e.target.checked)}
              />
              Show empty ways (16 total)
            </label>
          </div>
          <div className="max-h-64 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">Set/Way</th>
                  <th className="px-3 py-2 font-semibold">MESI</th>
                  <th className="px-3 py-2 font-semibold">Address</th>
                  <th className="px-3 py-2 font-semibold">64-bit Data Pattern</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                {filteredWays.map((w) => (
                  <tr key={`${w.set}-${w.way}`} className="hover:bg-slate-50">
                    <td className="px-3 py-1.5 text-slate-600 tabular-nums">
                      S{w.set} · W{w.way}
                    </td>
                    <td className="px-3 py-1.5 font-bold text-teal-800">
                      {w.state}
                      {w.dirty ? ' (D)' : ''}
                    </td>
                    <td className="px-3 py-1.5 text-slate-800">{w.addrHex}</td>
                    <td className="px-3 py-1.5 text-slate-700">{w.dataHex}</td>
                  </tr>
                ))}
                {filteredWays.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-4 text-center font-sans text-xs text-slate-500">
                      No resident lines in Tile {selectedTile} L1 cache. Toggle &ldquo;Show empty ways&rdquo; to inspect all 16 slots.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Active Directory Slots + Memory Write Commits */}
        <div className="rounded-lg border border-slate-200 bg-white lg:col-span-6">
          <div className="border-b border-slate-200 px-4 py-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Directory Tracking &amp; Backing Memory Commits
            </h3>
          </div>
          <div className="max-h-64 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">Home</th>
                  <th className="px-3 py-2 font-semibold">State</th>
                  <th className="px-3 py-2 font-semibold">Line Addr</th>
                  <th className="px-3 py-2 font-semibold">Owner / Sharers</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                {sim.dirEntries.map((d) => (
                  <tr key={`${d.homeTile}-${d.slot}`} className="hover:bg-slate-50">
                    <td className="px-3 py-1.5 text-slate-700 tabular-nums">
                      T{d.homeTile} [{d.slot}]
                    </td>
                    <td className="px-3 py-1.5 font-bold text-blue-800">
                      {d.state}
                      {d.dirty ? ' · D' : ''}
                    </td>
                    <td className="px-3 py-1.5 text-slate-800">{d.addrHex}</td>
                    <td className="px-3 py-1.5 text-slate-600 tabular-nums">
                      own=T{d.owner} · sh=0b{d.sharersMask.toString(2).padStart(4, '0')}
                    </td>
                  </tr>
                ))}
                {sim.dirEntries.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-4 text-center font-sans text-xs text-slate-500">
                      Directory entries idle.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {sim.memWrites.length > 0 && (
              <div className="border-t border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-mono text-slate-700">
                <div className="font-sans text-[11px] font-semibold text-slate-600">
                  fpga_mem Writebacks Committed ({sim.memWrites.length})
                </div>
                {sim.memWrites.map((mw, i) => (
                  <div key={i} className="mt-0.5">
                    mem[{mw.tile}] @ {mw.addrHex} &lt;= {mw.dataHex}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 5. $monitor Matrix Trace Logs */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
              $monitor Matrices:
            </span>
            {LOG_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setLogTab(t.key)}
                className={`whitespace-nowrap rounded border px-2.5 py-1 text-xs font-medium ${
                  logTab === t.key
                    ? 'border-teal-600 bg-teal-50 text-teal-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={copyActiveLog}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {copiedLog ? <Check className="h-3.5 w-3.5 text-teal-700" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedLog ? 'Copied' : 'Copy Log'}
            </button>
            <button
              type="button"
              onClick={downloadActiveLog}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export .txt
            </button>
          </div>
        </div>
        <pre className="max-h-72 overflow-auto bg-slate-950 p-4 font-mono text-[11.5px] leading-relaxed text-slate-100">
          {sim.logs[logTab]}
        </pre>
      </section>
    </div>
  );
};
