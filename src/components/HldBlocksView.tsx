import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  ExternalLink,
} from 'lucide-react';
import {
  RESOURCE_COMPARISON,
  VIVADO_IMPL_POST_ROUTE,
  V4_BLOCK_SPECS,
} from '../data/projectArtifacts';
import {
  PRESET_SCENARIOS,
  run2x2Simulation,
  translateCycleToPlainEnglish,
  type ActivePacketFrame,
} from '../simulation/noc2x2';
import { BlockInspectorPanel } from './BlockInspectorPanel';
import {
  MeshFullSimulatorSvg,
  TILE_LAYOUTS,
  vcStrokeColor,
} from './MeshFullSimulatorSvg';

type HldMode = 'full_2x2' | 'inside_tile' | 'system_overview';
type PlaybackSpeed = 'slow' | 'normal' | 'fast';

const OVERVIEW_TILE_POS: Record<
  number,
  { x: number; y: number; cx: number; cy: number; coord: string; mask: string; home: string; luts: string }
> = {
  1: { x: 274, y: 88, cx: 361, cy: 146, coord: '(0,1)', mask: "5'b01101", home: '0x0800', luts: '9,715 LUTs' },
  3: { x: 506, y: 88, cx: 593, cy: 146, coord: '(1,1)', mask: "5'b10101", home: '0x1800', luts: '10,246 LUTs' },
  0: { x: 274, y: 266, cx: 361, cy: 324, coord: '(0,0)', mask: "5'b01011", home: '0x0000', luts: '15,401 LUTs' },
  2: { x: 506, y: 266, cx: 593, cy: 324, coord: '(1,0)', mask: "5'b10011", home: '0x1000', luts: '10,171 LUTs' },
};

function interpolateOverviewPath(path: number[], progress: number): { x: number; y: number } {
  if (path.length === 0) return { x: 361, y: 324 };
  if (path.length === 1) {
    const p = OVERVIEW_TILE_POS[path[0]] ?? OVERVIEW_TILE_POS[0];
    return { x: p.cx, y: p.cy };
  }
  const scaled = Math.max(0, Math.min(path.length - 1, progress * (path.length - 1)));
  const segIdx = Math.min(path.length - 2, Math.floor(scaled));
  const localT = scaled - segIdx;
  const a = OVERVIEW_TILE_POS[path[segIdx]] ?? OVERVIEW_TILE_POS[0];
  const b = OVERVIEW_TILE_POS[path[segIdx + 1]] ?? OVERVIEW_TILE_POS[0];
  return {
    x: a.cx + (b.cx - a.cx) * localT,
    y: a.cy + (b.cy - a.cy) * localT,
  };
}

function stageBadgeText(pkt: ActivePacketFrame): string {
  if (pkt.stage === 'SRC_MUX_NIC') return 'SRC MUX→NIC→RTR';
  if (pkt.stage === 'DST_DELIVER') return 'DST RTR→NIC→MUX';
  return pkt.src === pkt.dest ? 'LOCAL HOME MUX' : 'XY MESH LINK';
}

export const HldBlocksView: React.FC<{ onJumpToRtl?: (id: string) => void }> = ({ onJumpToRtl }) => {
  const [mode, setMode] = useState<HldMode>('full_2x2');
  const [speed, setSpeed] = useState<PlaybackSpeed>('slow');
  const [selectedBlock, setSelectedBlock] = useState<string>('router');
  const [selectedTileId, setSelectedTileId] = useState<number>(0);
  const [scenarioId, setScenarioId] = useState<string>('mesi_sharing_inv');
  const [cycleIdx, setCycleIdx] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const activeScenario = useMemo(
    () => PRESET_SCENARIOS[scenarioId] ?? PRESET_SCENARIOS.mesi_sharing_inv,
    [scenarioId]
  );

  const sim = useMemo(() => {
    return run2x2Simulation({
      ops: activeScenario.ops,
      btncHoldCycles: activeScenario.btncHoldCycles,
      faultMode: activeScenario.faultMode ?? 'none',
    });
  }, [activeScenario]);

  const maxIdx = Math.max(0, sim.samples.length - 1);
  const safeCycleIdx = Math.min(cycleIdx, maxIdx);
  const sample = sim.samples[safeCycleIdx];
  const activePackets = sample?.activePackets ?? [];

  const translation = useMemo(
    () =>
      translateCycleToPlainEnglish(
        sample,
        sim.events,
        activeScenario.ops,
        activeScenario.faultMode ?? 'none'
      ),
    [sample, sim.events, activeScenario]
  );

  useEffect(() => {
    if (!playing) return;
    const isLongRun = sim.samples.length > 500;
    const intervalMs = speed === 'slow' ? 280 : speed === 'normal' ? 140 : 60;
    const stepSize = isLongRun ? (speed === 'fast' ? 8 : speed === 'normal' ? 4 : 1) : 1;

    const timer = window.setInterval(() => {
      setCycleIdx((prev) => {
        if (prev + stepSize >= sim.samples.length - 1) {
          setPlaying(false);
          return sim.samples.length - 1;
        }
        return prev + stepSize;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [playing, speed, sim.samples.length]);

  const triggerRun = (targetScenario?: string) => {
    if (targetScenario && targetScenario !== scenarioId) {
      setScenarioId(targetScenario);
    }
    setCycleIdx(0);
    setPlaying(true);
  };

  const downloadSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const src = serializer.serializeToString(svgRef.current);
    const blob = new Blob([src], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zedboard_2x2_${mode}_v4.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSelectBlock = (blockId: string, tileId?: number) => {
    setSelectedBlock(blockId);
    if (typeof tileId === 'number') setSelectedTileId(tileId);
  };

  const activeLayout = TILE_LAYOUTS[selectedTileId] ?? TILE_LAYOUTS[0];
  const tileWayRows = (sim.l1Ways[selectedTileId] ?? []).filter((w) => w.valid || w.state !== 'I');

  return (
    <div className="space-y-5">
      {/* 1. V4 Post-Route Silicon KPI Strip */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {RESOURCE_COMPARISON.map((item) => {
          const pct = Math.min(100, (item.after / item.limit) * 100);
          return (
            <div key={item.metric} className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-600">{item.metric}</span>
                <span className="font-mono font-semibold text-teal-700 tabular-nums">
                  {pct.toFixed(2)}%
                </span>
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="font-display text-2xl font-bold text-slate-900 tabular-nums">
                  {item.after.toLocaleString()}
                </span>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  / {item.limit.toLocaleString()}
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded bg-slate-100">
                <div className="h-full bg-teal-600" style={{ width: `${pct}%` }} />
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                <span className="whitespace-nowrap shrink-0 tabular-nums">
                  V1: {item.before.toLocaleString()}
                </span>
                <span className="truncate text-right text-slate-600">
                  {item.note.replace(/^V1:\s*[\d,]+(?:\s*\([^)]+\))?\s*(?:->\s*)?/, '')}
                </span>
              </div>
            </div>
          );
        })}

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-600">Post-Route Bitstream &amp; Power</span>
            <span className="font-mono font-semibold text-teal-700 tabular-nums">
              {VIVADO_IMPL_POST_ROUTE.bitstream}
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-display text-2xl font-bold text-slate-900 tabular-nums">
              {VIVADO_IMPL_POST_ROUTE.totalPowerW.toFixed(3)} W
            </span>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              · {VIVADO_IMPL_POST_ROUTE.junctionTempC} °C
            </span>
          </div>
          <div className="mt-2 text-[11px] text-slate-600 tabular-nums">
            Hold WHS +{VIVADO_IMPL_POST_ROUTE.whsNs.toFixed(3)} ns (MET) · Fmax{' '}
            {VIVADO_IMPL_POST_ROUTE.fmaxSafeMhz} MHz
          </div>
          <div className="mt-2">
            <a
              href="/optimization_journey/index.html"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-semibold text-teal-700 hover:text-teal-900 hover:underline"
            >
              Open V0→V4 Optimization Report
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </section>

      {/* 2. Full-Width 2x2 Micro-Architecture Live Flit-Routing Simulator (Face of the Project) */}
      <section className="rounded-lg border border-slate-200 bg-white">
        {/* Header Bar: Title, Mode Switcher, Speed, Export */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              2x2 Cache-Coherent Mesh Micro-Architecture &amp; Live Flit-Routing Simulator
            </h2>
            <p className="text-xs text-slate-500">
              All 4 tiles and 36 hardware modules rendered live · Click any block in any tile to inspect RTL &amp; silicon specs
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded border border-slate-200 bg-slate-50 p-0.5">
              {([
                { id: 'full_2x2', label: '2x2 Full Micro-Arch' },
                { id: 'inside_tile', label: 'Inside Single Tile' },
                { id: 'system_overview', label: 'System Overview' },
              ] as { id: HldMode; label: string }[]).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id)}
                  className={`whitespace-nowrap shrink-0 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                    mode === m.id
                      ? 'bg-white text-teal-800 shadow-sm border border-teal-600/30'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 rounded border border-slate-200 bg-slate-50 p-0.5">
              {([
                { id: 'slow', label: '0.4x Panel' },
                { id: 'normal', label: '1x' },
                { id: 'fast', label: '3x' },
              ] as { id: PlaybackSpeed; label: string }[]).map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => setSpeed(sp.id)}
                  className={`whitespace-nowrap shrink-0 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                    speed === sp.id
                      ? 'bg-white text-slate-900 shadow-sm border border-slate-300'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {sp.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={downloadSvg}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export SVG
            </button>
          </div>
        </div>

        {/* Simulation Playback Controls & Timeline Scrubber */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Simulation scenario"
              value={scenarioId}
              onChange={(e) => {
                setScenarioId(e.target.value);
                setCycleIdx(0);
                setPlaying(false);
              }}
              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
            >
              {Object.values(PRESET_SCENARIOS).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => (playing ? setPlaying(false) : triggerRun())}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded bg-teal-700 px-3 py-1 text-xs font-medium text-white hover:bg-teal-800"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? 'Pause' : 'Run'}
            </button>
            <button
              type="button"
              onClick={() => triggerRun('tb_run_all')}
              className="whitespace-nowrap shrink-0 rounded border border-teal-600 bg-white px-2.5 py-1 text-xs font-medium text-teal-800 hover:bg-teal-50"
            >
              Run All (60 Random)
            </button>
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setCycleIdx((c) => Math.max(0, c - 1));
              }}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <SkipBack className="h-3.5 w-3.5" />
              Prev
            </button>
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setCycleIdx((c) => Math.min(maxIdx, c + 1));
              }}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <SkipForward className="h-3.5 w-3.5" />
              Step
            </button>
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setCycleIdx(0);
              }}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <span className="whitespace-nowrap font-medium">Timeline</span>
              <input
                type="range"
                aria-label="Cycle timeline scrubber"
                min={0}
                max={maxIdx}
                value={safeCycleIdx}
                onChange={(e) => {
                  setPlaying(false);
                  setCycleIdx(Number(e.target.value));
                }}
                className="w-36 accent-teal-700 cursor-pointer"
              />
            </label>
            <div className="font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
              c{sample?.cycle ?? 0}/{maxIdx} · {sample?.timeNs ?? 0} ns · VC: {sample?.activeVcLabel ?? 'IDLE'} · LED={sample ? sample.led.toString(2).padStart(4, '0') : '0000'}
            </div>
          </div>
        </div>

        {/* Live Plain-English & Technical Cycle Translator */}
        <div
          data-testid="cycle-narration-banner"
          className="border-b border-slate-200 bg-teal-50/40 px-4 py-3 space-y-2.5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wide text-teal-800 tabular-nums">
                [{translation.stageLabel}] · Cycle {sample?.cycle ?? 0} ({sample?.timeNs ?? 0} ns)
              </span>
              <h3 className="text-sm font-semibold text-slate-900">
                {translation.headline}
              </h3>
            </div>
            <div className="font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
              Flits: {sample?.activeFlits ?? 0} · Max link_rem lock: {sample?.linkRemMax ?? 0}F · Selected: T{selectedTileId} {V4_BLOCK_SPECS[selectedBlock]?.shortLabel ?? selectedBlock}
            </div>
          </div>

          <p className="text-[13px] leading-relaxed text-slate-800">
            {translation.plainEnglishParagraph}
          </p>

          <div className="flex flex-wrap items-baseline justify-between gap-2 text-[11px] text-slate-600">
            <span>
              <strong className="font-semibold text-slate-800">Why / Trigger:</strong>{' '}
              {translation.whyItHappened}
            </span>
          </div>

          {translation.packetTranslators.length > 0 && (
            <div className="space-y-2 pt-0.5">
              {translation.packetTranslators.map((pkt) => (
                <div
                  key={pkt.id}
                  className="grid grid-cols-1 divide-y divide-slate-200 rounded border border-slate-200 bg-white md:grid-cols-3 md:divide-x md:divide-y-0"
                >
                  <div className="p-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Message &amp; Address
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-slate-900 tabular-nums">
                        {pkt.msg} @ {pkt.addrHex}
                      </span>
                    </div>
                    <p className="text-xs leading-snug text-slate-700">{pkt.msgMeaning}</p>
                    <p className="font-mono text-[10.5px] leading-snug text-slate-500 tabular-nums">
                      {pkt.addrDecodeNote}
                    </p>
                  </div>

                  <div className="p-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        XY Route &amp; VC Deadlock Proof
                      </span>
                      <span
                        className="font-mono text-[11px] font-semibold"
                        style={{ color: vcStrokeColor(pkt.vc) }}
                      >
                        {pkt.vc}
                      </span>
                    </div>
                    <p className="text-xs leading-snug text-slate-700">{pkt.routeExplanation}</p>
                    <p className="text-[11px] leading-snug text-slate-500">{pkt.vcProof}</p>
                  </div>

                  <div className="p-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Pipeline Stage &amp; Flit Lock
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-teal-800 tabular-nums">
                        Flit {pkt.flitIndex}/{pkt.len}
                      </span>
                    </div>
                    <p className="text-xs leading-snug text-slate-700">{pkt.stageStep}</p>
                    <p className="text-[11px] leading-snug text-slate-500">{pkt.flitAtomicity}</p>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="border-t border-slate-200/80 pt-1.5 font-mono text-[11px] text-slate-700 tabular-nums">
            {translation.hardwareDelta}
          </div>
        </div>

        {/* SVG Simulation Viewport */}
        <div className="bg-slate-50/40 p-3 overflow-x-auto">
          {mode === 'full_2x2' && (
            <MeshFullSimulatorSvg
              svgRef={svgRef}
              sample={sample}
              selectedBlock={selectedBlock}
              selectedTileId={selectedTileId}
              onSelectBlock={handleSelectBlock}
            />
          )}

          {mode === 'inside_tile' && (
            <svg
              ref={svgRef}
              viewBox="0 0 980 470"
              className="mx-auto h-auto w-full min-w-[720px] rounded border border-slate-200 bg-white select-none"
              role="img"
              aria-label="Inside Selected V4 cpu_tile Micro-Architecture View"
            >
              <defs>
                <marker id="hld-arr-teal" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#0F766E" />
                </marker>
                <marker id="hld-arr-blue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#1D4ED8" />
                </marker>
                <marker id="hld-arr-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#D97706" />
                </marker>
              </defs>
              <g fontFamily="Public Sans, system-ui, sans-serif">
                <rect x="16" y="14" width="948" height="442" rx="6" fill="#F8FAFC" stroke="#0F766E" strokeWidth="1.5" strokeDasharray="6 4" />
                <text x="32" y="38" fontSize="12.5" fontWeight="700" fill="#0F172A">
                  Inside V4 Tile {selectedTileId} {activeLayout.coord} (Home {activeLayout.homeBase} · {activeLayout.portsLabel} · {activeLayout.tileLut})
                </text>

                {[
                  { key: 'core_proc', x: 34, y: 66, w: 185, h: 140, title: `g_core[${selectedTileId}] (CORE)`, line1: selectedTileId === 0 ? 'SELF_TEST=1 FSM' : 'SELF_TEST=0 (ext TB)', line2: 'LOAD / STORE / FLUSH', line3: selectedTileId === 0 ? '42 LUT · 23 FFs' : '0 LUT in Top (TB active)', prim: 'Logic + FFs', fill: '#EFF6FF', br: '#2563EB' },
                  { key: 'l1_mesi', x: 264, y: 66, w: 195, h: 140, title: 'u_l1 (l1_mesi_ctrl)', line1: '4-Set x 4-Way PLRU', line2: `Live State: ${sample?.l1States[selectedTileId] ?? 'I'}`, line3: selectedTileId === 0 ? '5,592 LUT · LUTRAM' : '321-327 LUT (snoop path)', prim: 'RAM32M 4x4 Arrays', fill: '#F0FDFA', br: '#0F766E' },
                  { key: 'intra_tile_mux', x: 504, y: 66, w: 195, h: 140, title: 'u_mux (intra_tile_mux)', line1: '12x 1W+1R RAM32M Banks', line2: '-99.1% CARRY4 + dir_credit', line3: '1,972..2,160 LUT / tile', prim: '12x RAM32M Banks', fill: '#FFFFFF', br: '#0F172A' },
                  { key: 'nic', x: 744, y: 66, w: 195, h: 140, title: 'u_nic (nic.sv)', line1: '4-VC Serializer (1/9F)', line2: 'len_mismatch framing trap', line3: '425 LUT · 22 RAM32M', prim: 'RAM32M VC FIFOs', fill: '#FFFBEB', br: '#D97706' },
                  { key: 'router', x: 744, y: 266, w: 195, h: 158, title: 'u_router (router.sv)', line1: `PORT_MASK=${activeLayout.portMask} (${activeLayout.portsLabel})`, line2: 'XY RC + link_rem Atomicity', line3: '2,887..3,280 LUT / tile', prim: 'LUTRAM in/out FIFOs', fill: '#EFF6FF', br: '#1D4ED8' },
                  { key: 'dir_ctrl', x: 504, y: 266, w: 195, h: 158, title: 'u_dir (dir_ctrl.sv)', line1: '8x4 Tree-PLRU (no CAM!)', line2: `Live Dir: ${(sample?.dirStates[selectedTileId] ?? 'DIR_I').replace('DIR_', '')}`, line3: '2,227..2,331 LUT / tile', prim: '8x RAMB36E1 rxq', fill: '#F0FDFA', br: '#0F766E' },
                  { key: 'l2_ctrl_bank', x: 264, y: 266, w: 195, h: 158, title: 'u_l2 + u_bank', line1: '3-Src RR Arbiter', line2: '7 RAMB36 + 1 RAMB18', line3: '776..778 LUT / tile', prim: '7.5 BRAM36 / tile', fill: '#FFFFFF', br: '#0F766E' },
                  { key: 'l2_mem_adapter', x: 34, y: 266, w: 185, h: 158, title: `u_adp -> mem[${selectedTileId}]`, line1: 'q_wdata BRAM (7.5 BR36)', line2: 'mem_ready + fill_cap', line3: '799..804 + 580 Mem LUT', prim: '7.5 BRAM36 + WB LUT', fill: '#EFF6FF', br: '#1D4ED8' },
                ].map((b) => {
                  const sel = selectedBlock === b.key;
                  return (
                    <g
                      key={b.key}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleSelectBlock(b.key, selectedTileId)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') handleSelectBlock(b.key, selectedTileId);
                      }}
                      className="cursor-pointer"
                    >
                      <rect
                        x={b.x}
                        y={b.y}
                        width={b.w}
                        height={b.h}
                        rx="6"
                        fill={sel ? '#CCFBF1' : b.fill}
                        stroke={sel ? '#0F766E' : b.br}
                        strokeWidth={sel ? 2.4 : 1.5}
                      />
                      <text x={b.x + 12} y={b.y + 24} fontSize="11.5" fontWeight="700" fill="#0F172A">{b.title}</text>
                      <text x={b.x + 12} y={b.y + 46} fontSize="10" fill="#334155">{b.line1}</text>
                      <text x={b.x + 12} y={b.y + 66} fontSize="10" fill="#334155">{b.line2}</text>
                      <text x={b.x + 12} y={b.y + 94} fontSize="9.6" fontFamily="JetBrains Mono" fill="#0F766E" fontWeight="600">{b.line3}</text>
                      <text x={b.x + 12} y={b.y + 116} fontSize="9.2" fontFamily="JetBrains Mono" fill="#475569">
                        {b.prim}
                      </text>
                    </g>
                  );
                })}

                <line x1="219" y1="136" x2="264" y2="136" stroke="#1D4ED8" strokeWidth="2" markerStart="url(#hld-arr-blue)" markerEnd="url(#hld-arr-blue)" />
                <text x="241" y="126" textAnchor="middle" fontSize="8.5" fontFamily="JetBrains Mono" fill="#1D4ED8">512b</text>
                <line x1="459" y1="136" x2="504" y2="136" stroke="#0F766E" strokeWidth="2" markerStart="url(#hld-arr-teal)" markerEnd="url(#hld-arr-teal)" />
                <text x="481" y="126" textAnchor="middle" fontSize="8.5" fontFamily="JetBrains Mono" fill="#0F766E">64b flit</text>
                <line x1="699" y1="136" x2="744" y2="136" stroke="#D97706" strokeWidth="2" markerStart="url(#hld-arr-amber)" markerEnd="url(#hld-arr-amber)" />
                <text x="721" y="126" textAnchor="middle" fontSize="8.5" fontFamily="JetBrains Mono" fill="#B45309">VC[1:0]</text>
                <line x1="841" y1="206" x2="841" y2="266" stroke="#1D4ED8" strokeWidth="2" markerStart="url(#hld-arr-blue)" markerEnd="url(#hld-arr-blue)" />
                <text x="833" y="236" textAnchor="end" fontSize="8.5" fontFamily="JetBrains Mono" fill="#1D4ED8">LOCAL (64b + cr)</text>
                <line x1="602" y1="206" x2="602" y2="266" stroke="#0F766E" strokeWidth="2" markerStart="url(#hld-arr-teal)" markerEnd="url(#hld-arr-teal)" />
                <text x="610" y="236" fontSize="8.5" fontFamily="JetBrains Mono" fill="#0F766E">rx_vc_occ[3:0] + 64b</text>
                <line x1="504" y1="345" x2="459" y2="345" stroke="#0F766E" strokeWidth="2" markerStart="url(#hld-arr-teal)" markerEnd="url(#hld-arr-teal)" />
                <text x="481" y="335" textAnchor="middle" fontSize="8.5" fontFamily="JetBrains Mono" fill="#0F766E">512b</text>
                <line x1="264" y1="345" x2="219" y2="345" stroke="#1D4ED8" strokeWidth="2" markerStart="url(#hld-arr-blue)" markerEnd="url(#hld-arr-blue)" />
                <text x="241" y="335" textAnchor="middle" fontSize="8.5" fontFamily="JetBrains Mono" fill="#1D4ED8">512b</text>

                {activePackets.length > 0 && (() => {
                  const p = activePackets[0];
                  const waypoints = [
                    { x: 126, y: 136 },
                    { x: 361, y: 136 },
                    { x: 602, y: 136 },
                    { x: 841, y: 136 },
                    { x: 841, y: 345 },
                    { x: 602, y: 345 },
                    { x: 361, y: 345 },
                  ];
                  const f = Math.min(waypoints.length - 1.001, p.progress * (waypoints.length - 1));
                  const idx = Math.floor(f);
                  const lt = f - idx;
                  const cx = waypoints[idx].x + (waypoints[idx + 1].x - waypoints[idx].x) * lt;
                  const cy = waypoints[idx].y + (waypoints[idx + 1].y - waypoints[idx].y) * lt;
                  return (
                    <g>
                      <circle cx={cx} cy={cy} r="9" fill="#0F766E" fillOpacity="0.25" stroke="#0F766E" strokeWidth="2" />
                      <circle cx={cx} cy={cy} r="4" fill="#0F766E" />
                    </g>
                  );
                })()}
              </g>
            </svg>
          )}

          {mode === 'system_overview' && (
            <svg
              ref={svgRef}
              viewBox="0 0 980 470"
              className="mx-auto h-auto w-full min-w-[720px] rounded border border-slate-200 bg-white select-none"
              role="img"
              aria-label="Macro System Overview of ZedBoard 2x2 Mesh"
            >
              <defs>
                <marker id="ov-arr-teal" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#0F766E" />
                </marker>
                <marker id="ov-arr-blue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#1D4ED8" />
                </marker>
                <marker id="ov-arr-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#D97706" />
                </marker>
              </defs>
              <g fontFamily="Public Sans, system-ui, sans-serif">
                <g role="button" tabIndex={0} onClick={() => handleSelectBlock('fpga_top', selectedTileId)} className="cursor-pointer">
                  <rect x="16" y="14" width="948" height="442" rx="6" fill="#F8FAFC" stroke={selectedBlock === 'fpga_top' ? '#0F766E' : '#94A3B8'} strokeWidth={selectedBlock === 'fpga_top' ? 2.2 : 1.3} strokeDasharray="6 4" />
                  <text x="30" y="36" fontSize="12.5" fontWeight="700" fill="#0F172A">
                    fpga_top · XC7Z020-CLG484-1 · Routed 47,870 LUTs (89.98%) · 23,696 FFs · 122 BRAM · 1.030 W
                  </text>
                </g>
                <g role="button" tabIndex={0} onClick={() => handleSelectBlock('reset_sync', selectedTileId)} className="cursor-pointer">
                  <rect x="32" y="58" width="202" height="104" rx="6" fill={selectedBlock === 'reset_sync' ? '#FEF3C7' : '#FFFBEB'} stroke="#D97706" strokeWidth="1.5" />
                  <text x="44" y="80" fontSize="12" fontWeight="700" fill="#92400E">u_rst_sync (reset_sync)</text>
                  <text x="44" y="99" fontSize="10.5" fill="#78350F">BTNC (P16) ACTIVE_HIGH=1</text>
                  <text x="44" y="117" fontSize="10.5" fill="#78350F">2-FF ASYNC_REG -&gt; rst_n</text>
                  <text x="44" y="144" fontSize="10" fontFamily="JetBrains Mono" fill="#B45309">0 LUT · 2 FFs · rst_n={sample?.rstN ?? 0}</text>
                </g>
                <g role="button" tabIndex={0} onClick={() => handleSelectBlock('core_proc', selectedTileId)} className="cursor-pointer">
                  <rect x="32" y="182" width="202" height="146" rx="6" fill={selectedBlock === 'core_proc' ? '#DBEAFE' : '#EFF6FF'} stroke="#2563EB" strokeWidth="1.5" />
                  <text x="44" y="204" fontSize="12" fontWeight="700" fill="#1E40AF">g_core[0..3] (core_proc)</text>
                  <text x="44" y="223" fontSize="10.5" fill="#1E3A8A">T0: SELF_TEST=1 (42 LUT)</text>
                  <text x="44" y="241" fontSize="10.5" fill="#1E3A8A">T1..T3: Passive (Pruned)</text>
                  <text x="44" y="261" fontSize="10.5" fontFamily="JetBrains Mono" fill="#1D4ED8">req_valid / ready + wline[512]</text>
                  <text x="44" y="279" fontSize="10.5" fontFamily="JetBrains Mono" fill="#1D4ED8">rsp_hit / ack + rline[512]</text>
                  <text x="44" y="309" fontSize="10" fontFamily="JetBrains Mono" fill="#334155">core_req={sample ? '0b' + sample.coreReqMask.toString(2).padStart(4, '0') : '0b0000'}</text>
                </g>
                <g role="button" tabIndex={0} onClick={() => handleSelectBlock('fpga_top', selectedTileId)} className="cursor-pointer">
                  <rect x="32" y="346" width="202" height="90" rx="6" fill="#FFFFFF" stroke="#64748B" strokeWidth="1.5" />
                  <text x="42" y="367" fontSize="11.5" fontWeight="700" fill="#0F172A">ZedBoard Bank 33 LEDs</text>
                  <text x="42" y="386" fontSize="9.2" fontFamily="JetBrains Mono" fill="#334155">LD0(T22): 1.49 Hz Heartbeat</text>
                  <text x="42" y="403" fontSize="9.2" fontFamily="JetBrains Mono" fill="#334155">LD1: PASS · LD2: ERR · LD3: 2x2</text>
                  <text x="42" y="422" fontSize="9.5" fontFamily="JetBrains Mono" fontWeight="700" fill="#0F766E">LED[3:0] = {sample ? sample.led.toString(2).padStart(4, '0') : '0000'}</text>
                </g>
                <rect x="256" y="54" width="444" height="386" rx="6" fill="#FFFFFF" stroke="#0F766E" strokeWidth="1.5" />
                <text x="270" y="75" fontSize="11.5" fontWeight="700" fill="#0F766E">u_mesh (mesh_top · 45,508 LUTs · 0.860 W · XY · 4 VCs)</text>

                {[1, 3, 0, 2].map((id) => {
                  const tp = OVERVIEW_TILE_POS[id];
                  const st = sample?.l1States[id] ?? 'I';
                  const dst = sample?.dirStates[id] ?? 'DIR_I';
                  const isEndpoint = activePackets.some((p) => p.src === id || p.dest === id);
                  return (
                    <g key={id} role="button" tabIndex={0} onClick={() => handleSelectBlock('router', id)} className="cursor-pointer">
                      <rect x={tp.x} y={tp.y} width="174" height="116" rx="6" fill={isEndpoint ? '#CCFBF1' : '#F0FDFA'} stroke={selectedTileId === id ? '#1D4ED8' : '#0D9488'} strokeWidth={selectedTileId === id ? 2.4 : 1.4} />
                      <text x={tp.x + 10} y={tp.y + 20} fontSize="11.2" fontWeight="700" fill="#0F172A">Tile {id} {tp.coord} · {tp.home}</text>
                      <text x={tp.x + 10} y={tp.y + 38} fontSize="9.5" fontFamily="JetBrains Mono" fill="#0F766E">PORT_MASK={tp.mask} (3P)</text>
                      <text x={tp.x + 10} y={tp.y + 56} fontSize="9.8" fill="#334155">L1: {st} · Dir: {dst.replace('DIR_', '')}</text>
                      <text x={tp.x + 10} y={tp.y + 74} fontSize="9.2" fontFamily="JetBrains Mono" fill="#334155">{tp.luts} · 7.5 BRAM36</text>
                      <text x={tp.x + 10} y={tp.y + 91} fontSize="9" fontFamily="JetBrains Mono" fill="#475569">dir: 8x4 PLRU + 8 BRAM36</text>
                      <text x={tp.x + 10} y={tp.y + 108} fontSize="9.2" fill="#1D4ED8" fontWeight="600">Select tile →</text>
                    </g>
                  );
                })}

                <line x1="448" y1="146" x2="506" y2="146" stroke="#0F766E" strokeWidth="2.2" markerStart="url(#ov-arr-teal)" markerEnd="url(#ov-arr-teal)" />
                <line x1="448" y1="324" x2="506" y2="324" stroke="#0F766E" strokeWidth="2.2" markerStart="url(#ov-arr-teal)" markerEnd="url(#ov-arr-teal)" />
                <line x1="361" y1="204" x2="361" y2="266" stroke="#0F766E" strokeWidth="2.2" markerStart="url(#ov-arr-teal)" markerEnd="url(#ov-arr-teal)" />
                <line x1="593" y1="204" x2="593" y2="266" stroke="#0F766E" strokeWidth="2.2" markerStart="url(#ov-arr-teal)" markerEnd="url(#ov-arr-teal)" />

                <g role="button" tabIndex={0} onClick={() => handleSelectBlock('fpga_mem', selectedTileId)} className="cursor-pointer">
                  <rect x="728" y="54" width="220" height="386" rx="6" fill={selectedBlock === 'fpga_mem' ? '#DBEAFE' : '#F8FAFC'} stroke="#1D4ED8" strokeWidth="1.5" />
                  <text x="742" y="75" fontSize="11.5" fontWeight="700" fill="#1E40AF">g_mem[0..3] (fpga_mem)</text>
                  <text x="742" y="92" fontSize="9.2" fontFamily="JetBrains Mono" fill="#475569">2,320 LUTs · 30 BRAM36 · 0.038W</text>
                  {[1, 3, 0, 2].map((idx, row) => (
                    <g key={idx}>
                      <rect x="742" y={104 + row * 82} width="192" height="68" rx="5" fill="#EFF6FF" stroke="#3B82F6" strokeWidth="1.2" />
                      <text x="752" y={125 + row * 82} fontSize="10.8" fontWeight="700" fill="#1E3A8A">mem[{idx}] · 256×512b BRAM</text>
                      <text x="752" y={142 + row * 82} fontSize="9" fontFamily="JetBrains Mono" fill="#1D4ED8">7 RAMB36 + 1 RAMB18 · 580 LUT</text>
                    </g>
                  ))}
                </g>

                {activePackets.map((pkt) => {
                  const pt = interpolateOverviewPath(pkt.path, pkt.progress);
                  const color = vcStrokeColor(pkt.vc);
                  return (
                    <g key={pkt.id}>
                      <circle cx={pt.x} cy={pt.y} r="10" fill={color} fillOpacity="0.22" stroke={color} strokeWidth="2" />
                      <circle cx={pt.x} cy={pt.y} r="4.5" fill={color} />
                      <rect x={pt.x - 42} y={pt.y - 29} width="84" height="16" rx="3" fill="#0F172A" />
                      <text x={pt.x} y={pt.y - 18} textAnchor="middle" fontSize="9" fontFamily="JetBrains Mono" fontWeight="700" fill="#FFFFFF">
                        {pkt.msg} ({pkt.len}F)
                      </text>
                    </g>
                  );
                })}
              </g>
            </svg>
          )}
        </div>

        {/* Bottom Tile & Module Quick-Select Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 font-medium text-slate-500">Module:</span>
            {Object.values(V4_BLOCK_SPECS).map((blk) => (
              <button
                key={blk.id}
                type="button"
                onClick={() => handleSelectBlock(blk.id, selectedTileId)}
                className={`whitespace-nowrap shrink-0 rounded border px-2 py-1 font-mono text-[11px] transition-colors ${
                  selectedBlock === blk.id
                    ? 'border-teal-600 bg-teal-50 font-semibold text-teal-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {blk.shortLabel}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <span className="mr-1 font-medium text-slate-500">Tile:</span>
            {[0, 1, 2, 3].map((tid) => (
              <button
                key={tid}
                type="button"
                onClick={() => setSelectedTileId(tid)}
                className={`whitespace-nowrap shrink-0 rounded border px-2 py-1 font-mono text-[11px] transition-colors ${
                  selectedTileId === tid
                    ? 'border-blue-600 bg-blue-50 font-semibold text-blue-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                T{tid} {TILE_LAYOUTS[tid].coord}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 3. Tile-Aware Block Inspector (Left 6 Cols) + Cycle Event Jumper & Live Wire Flits (Right 6 Cols) */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        <div className="lg:col-span-6">
          <BlockInspectorPanel
            blockId={selectedBlock}
            onJumpToRtl={onJumpToRtl}
            titlePrefix="V4 Post-Route Block Inspector"
            tileContext={{
              tileId: selectedTileId,
              coord: activeLayout.coord,
              l1State: sample?.l1States[selectedTileId] ?? 'I',
              dirState: sample?.dirStates[selectedTileId] ?? 'DIR_I',
              portMask: activeLayout.portsLabel,
            }}
          />
        </div>

        <div className="space-y-4 lg:col-span-6">
          {/* Active In-Flight Flits Telemetry Table */}
          <div className="rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
              <h3 className="text-sm font-semibold text-slate-900">
                Active In-Flight Packets &amp; Link Lock State (Cycle {sample?.cycle ?? 0})
              </h3>
              <span className="font-mono text-[11px] text-teal-700 tabular-nums">
                {activePackets.length} active
              </span>
            </div>
            {activePackets.length === 0 ? (
              <div className="px-4 py-4 text-xs text-slate-500">
                No packet flits in transit on Cycle {sample?.cycle ?? 0} ({sample?.timeNs ?? 0} ns). Click <strong>Run</strong>, <strong>Step</strong>, or click an event row below to inspect active routing.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Msg &amp; Flit</th>
                      <th className="px-3 py-2 font-semibold">VC</th>
                      <th className="px-3 py-2 font-semibold">Stage</th>
                      <th className="px-3 py-2 font-semibold">XY Path</th>
                      <th className="px-3 py-2 font-semibold">Addr</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                    {activePackets.map((pkt) => (
                      <tr key={pkt.id}>
                        <td className="px-3 py-2 font-semibold text-slate-900 whitespace-nowrap">
                          {pkt.msg} F{pkt.flitIndex}/{pkt.len}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap font-semibold" style={{ color: vcStrokeColor(pkt.vc) }}>
                          {pkt.vc}
                        </td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap">{stageBadgeText(pkt)}</td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                          {pkt.path.map((t) => `T${t}`).join('→')}
                        </td>
                        <td className="px-3 py-2 text-slate-600 tabular-nums">{pkt.addrHex}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Clickable Cycle Event Timeline Jumper */}
          <div className="rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
              <h3 className="text-sm font-semibold text-slate-900">
                Transaction Event Timeline (Click any row to seek cycle)
              </h3>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                {sim.events.length} events
              </span>
            </div>
            <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
              {sim.events.slice(0, 60).map((ev, idx) => {
                const isNearCurrent = ev.cycle === (sample?.cycle ?? -1);
                return (
                  <button
                    key={`${ev.cycle}-${idx}`}
                    type="button"
                    onClick={() => {
                      setPlaying(false);
                      setCycleIdx(Math.min(maxIdx, ev.cycle));
                      setSelectedTileId(ev.tile);
                    }}
                    className={`flex w-full items-start justify-between gap-3 px-4 py-2 text-left text-xs transition-colors ${
                      isNearCurrent ? 'bg-teal-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 font-mono text-[11px] text-teal-800">
                        <span className="font-semibold tabular-nums">c{ev.cycle}</span>
                        <span className="text-slate-400">·</span>
                        <span>T{ev.tile}</span>
                        <span className="text-slate-400">·</span>
                        <span>{ev.block}</span>
                      </div>
                      <div className="mt-0.5 truncate text-slate-700">{ev.detail}</div>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">
                      {ev.timeNs} ns
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Tile End-of-Run L1 Cache Ways Snapshot */}
          <div className="rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
              <h3 className="text-sm font-semibold text-slate-900">
                Tile {selectedTileId} {activeLayout.coord} Final L1 Cache Contents
              </h3>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                {tileWayRows.length} active line{tileWayRows.length === 1 ? '' : 's'}
              </span>
            </div>
            {tileWayRows.length === 0 ? (
              <div className="px-4 py-3 text-xs text-slate-500">
                All L1 cache ways on Tile {selectedTileId} settled in state I (Invalid) after this scenario.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-[11px]">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-1.5 font-semibold">Set/Way</th>
                      <th className="px-3 py-1.5 font-semibold">MESI</th>
                      <th className="px-3 py-1.5 font-semibold">Addr</th>
                      <th className="px-3 py-1.5 font-semibold">64b Word</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {tileWayRows.map((w) => (
                      <tr key={`${w.set}-${w.way}`}>
                        <td className="px-3 py-1.5 tabular-nums">S{w.set}/W{w.way}</td>
                        <td className="px-3 py-1.5 font-semibold text-teal-800">{w.state}</td>
                        <td className="px-3 py-1.5 tabular-nums">{w.addrHex}</td>
                        <td className="px-3 py-1.5 text-slate-600">{w.dataHex}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 4. Vivado 2024.2 Post-Route Instance Hierarchy & Cell Map */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Vivado 2024.2 Post-Route Instance Hierarchy &amp; Cell Map
            </h2>
            <p className="text-xs text-slate-500">
              Verified routed cell utilization across all tiles, backing stores, and top-level ZedBoard pins
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-teal-700">
            impl_1 · xc7z020clg484-1
          </span>
        </div>

        <div className="border-b border-slate-200 bg-slate-50 px-5 py-2.5 text-xs text-slate-600 tabular-nums">
          <strong className="font-semibold text-slate-800">Post-Route Verification:</strong> Hardware bitstream{' '}
          <code className="font-mono text-slate-800">fpga_top.bit</code> compiled cleanly with{' '}
          <code className="font-mono text-slate-800">47,870 / 53,200</code> Slice LUTs (
          <code className="font-mono text-teal-800">89.98%</code>),{' '}
          <code className="font-mono text-slate-800">23,696</code> FFs (0 Latches),{' '}
          <code className="font-mono text-slate-800">122 / 140</code> BRAM36 tiles (
          <code className="font-mono text-teal-800">87.14%</code>), Hold slack{' '}
          <code className="font-mono text-teal-800">+0.029 ns</code> (MET), and{' '}
          <code className="font-mono text-slate-800">1.030 W</code> total on-chip power. Click any row below to inspect that block.
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Vivado Hierarchical Cell</th>
                <th className="px-4 py-2.5 font-semibold">Post-Route LUTs / FFs / BRAM</th>
                <th className="px-4 py-2.5 font-semibold">Block ID</th>
                <th className="px-4 py-2.5 font-semibold">Role in V4 Design</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {[
                { cell: 'u_rst_sync', metrics: '0 LUT · 2 FFs · 0 BRAM', id: 'reset_sync', fn: 'Active-HIGH BTNC (P16) 2-FF synchronizer releasing rst_n cleanly across all 4 tiles.' },
                { cell: 'g_core[0] / g_core[1..3]', metrics: '42 LUT (T0) · 0 LUT (T1-T3 passive)', id: 'core_proc', fn: 'Autonomous SELF_TEST=1 engine on T0; T1-T3 ext_req_valid=0 in fpga_top sweeps idle T1-T3 TX arrays while tb_mesh_2x2 drives all 4.' },
                { cell: 'u_router (x4 tiles)', metrics: '12,416 LUTs · 4,940 FFs', id: 'router', fn: '5P x 4VC XY router pruned to 3 active ports via PORT_MASK per corner + link_rem atomicity.' },
                { cell: 'u_dir (x4 tiles)', metrics: '9,212 LUTs · 5,604 FFs · 32 RAMB36', id: 'dir_ctrl', fn: '8x4 Tree-PLRU coherence directory + 8 BRAM36 rxq_data lanes (eliminates 141-level CAM).' },
                { cell: 'u_mux + u_nic (x4 tiles)', metrics: '8,104 + 1,703 LUTs · 4,625 FFs', id: 'intra_tile_mux', fn: '12x 1W+1R RAM32M banked switch + 4-bit push-side route bits + 4-VC credit bridge.' },
                { cell: 'u_l1 (x4 tiles)', metrics: '5,592 (T0) + 971 (T1-T3 snoop) = 6,563 LUTs', id: 'l1_mesi', fn: '4-set x 4-way Tree-PLRU L1 MESI controller; T1-T3 retain snoop/response logic (321-327 LUTs) while passive CPU TX logic sweeps in fpga_top.' },
                { cell: 'u_l2 + u_adp + g_mem', metrics: '8,639 LUTs · 90 RAMB36 equivalence', id: 'l2_mem_adapter', fn: 'Unreset synchronous BRAM36 arrays in L2 bank, adapter q_wdata, and 16 KB backing store.' },
              ].map((row) => (
                <tr
                  key={row.cell}
                  onClick={() => handleSelectBlock(row.id, selectedTileId)}
                  className="cursor-pointer hover:bg-teal-50/50"
                >
                  <td className="whitespace-nowrap px-4 py-2 font-mono font-semibold text-slate-900">{row.cell}</td>
                  <td className="whitespace-nowrap px-4 py-2 font-mono text-teal-800 tabular-nums">{row.metrics}</td>
                  <td className="whitespace-nowrap px-4 py-2 font-mono text-blue-700">{row.id}</td>
                  <td className="px-4 py-2 text-slate-600">{row.fn}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
