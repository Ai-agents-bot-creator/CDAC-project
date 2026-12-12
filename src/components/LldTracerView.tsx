import React, { useEffect, useMemo, useState } from 'react';
import { Play, Pause, SkipForward, RotateCcw } from 'lucide-react';
import {
  PRESET_SCENARIOS,
  run2x2Simulation,
  type SimEvent,
} from '../simulation/noc2x2';
import { BlockInspectorPanel } from './BlockInspectorPanel';

type LayerKey = 'data' | 'control' | 'credits' | 'reset';

const TILE_CENTERS: Record<number, { cx: number; cy: number }> = {
  1: { cx: 158, cy: 84 },
  3: { cx: 642, cy: 84 },
  0: { cx: 158, cy: 196 },
  2: { cx: 642, cy: 196 },
};

function mapEventBlockToSpecKey(block: SimEvent['block']): string {
  switch (block) {
    case 'RESET_SYNC':
      return 'reset_sync';
    case 'CORE_PROC':
      return 'core_proc';
    case 'L1_MESI':
      return 'l1_mesi';
    case 'MUX_NIC':
      return 'intra_tile_mux';
    case 'ROUTER_XY':
      return 'router';
    case 'DIR_CTRL':
      return 'dir_ctrl';
    case 'L2_MEM':
      return 'l2_mem_adapter';
    case 'FPGA_TOP':
      return 'fpga_top';
  }
}

export const LldTracerView: React.FC<{ onJumpToRtl?: (id: string) => void }> = ({ onJumpToRtl }) => {
  const [scenarioId, setScenarioId] = useState<string>('mesi_sharing_inv');
  const [layers, setLayers] = useState<Record<LayerKey, boolean>>({
    data: true,
    control: true,
    credits: true,
    reset: false,
  });
  const [selectedMod, setSelectedMod] = useState<string>('router');
  const [stepIdx, setStepIdx] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(false);

  const sim = useMemo(() => {
    const sc = PRESET_SCENARIOS[scenarioId] ?? PRESET_SCENARIOS.mesi_sharing_inv;
    return run2x2Simulation({
      ops: sc.ops,
      btncHoldCycles: sc.btncHoldCycles,
      faultMode: sc.faultMode ?? 'none',
    });
  }, [scenarioId]);

  const events = sim.events;
  const activeEvent: SimEvent | undefined = events[Math.min(stepIdx, Math.max(0, events.length - 1))];

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev + 1 >= events.length) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 800);
    return () => window.clearInterval(timer);
  }, [playing, events.length]);

  const toggleLayer = (k: LayerKey) => setLayers((prev) => ({ ...prev, [k]: !prev[k] }));
  const isTileHighlighted = (tileId: number) =>
    activeEvent?.tile === tileId ||
    activeEvent?.destTile === tileId ||
    (activeEvent?.routePath?.includes(tileId) ?? false);
  const isBlockHighlighted = (blockKey: SimEvent['block']) => activeEvent?.block === blockKey;

  // Compute polyline coordinates for active XY route in Section A
  const routePolyline = useMemo(() => {
    const path = activeEvent?.routePath;
    if (!path || path.length < 2) return null;
    return path
      .map((tid) => {
        const c = TILE_CENTERS[tid] ?? TILE_CENTERS[0];
        return `${c.cx},${c.cy}`;
      })
      .join(' ');
  }, [activeEvent]);

  return (
    <div className="space-y-5">
      {/* Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-600">Flow:</span>
          <select
            aria-label="Coherence flow scenario"
            value={scenarioId}
            onChange={(e) => {
              setScenarioId(e.target.value);
              setStepIdx(0);
              setPlaying(false);
            }}
            className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
          >
            {Object.values(PRESET_SCENARIOS).map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5 pl-1">
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? 'Pause' : 'Play Flow'}
            </button>
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                const next = Math.min(events.length - 1, stepIdx + 1);
                setStepIdx(next);
                if (events[next]) setSelectedMod(mapEventBlockToSpecKey(events[next].block));
              }}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <SkipForward className="h-3.5 w-3.5" />
              Step
            </button>
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setStepIdx(0);
              }}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          </div>
        </div>

        {/* Signal Layer Toggles */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-medium text-slate-500">Layers:</span>
          {([
            ['data', 'Data 512b/64b'],
            ['control', 'Coherence Ctrl'],
            ['credits', 'VC & Credits'],
            ['reset', 'Reset Tree'],
          ] as [LayerKey, string][]).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => toggleLayer(key)}
              className={`whitespace-nowrap shrink-0 rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                layers[key]
                  ? 'border-teal-600 bg-teal-50 text-teal-800'
                  : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split: From-Scratch Orthogonal V4 LLD Schematic + Detailed Block Inspector */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        <div className="rounded-lg border border-slate-200 bg-white p-4 lg:col-span-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                V4 Pin-Level LLD · 2×2 PORT_MASK Mesh &amp; 10-Block Tile Datapath
              </h2>
              <p className="text-xs text-slate-500">
                Click any tile or internal sub-block to inspect its Post-Route LUT/BRAM/FF footprint and pin-level ports
              </p>
            </div>
            <div className="font-mono text-xs text-slate-600 tabular-nums">
              Step {events.length > 0 ? stepIdx + 1 : 0}/{events.length} · c{activeEvent?.cycle ?? 0} ({activeEvent?.timeNs ?? 0} ns)
            </div>
          </div>

          <svg
            viewBox="0 0 800 545"
            className="h-auto w-full rounded border border-slate-200 bg-slate-50/40 select-none"
            role="img"
            aria-label="Pin-level 2x2 XY Mesh and V4 Tile Internal Datapath Diagram"
          >
            <defs>
              <marker id="lld-arr-teal" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#0F766E" />
              </marker>
              <marker id="lld-arr-blue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#1D4ED8" />
              </marker>
              <marker id="lld-arr-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#D97706" />
              </marker>
            </defs>

            {/* Section A Header */}
            <text x="16" y="22" fontSize="11.5" fontWeight="700" fill="#0F172A">
              A. Physical 2×2 XY Mesh (mesh_top · PORT_MASK Pruned Corner Routers + Pruned Edge Markers)
            </text>

            {/* Bidirectional Orthogonal Inter-Tile Links */}
            <line x1="276" y1="84" x2="524" y2="84" stroke={layers.data ? '#0F766E' : '#CBD5E1'} strokeWidth="2.4" markerStart="url(#lld-arr-teal)" markerEnd="url(#lld-arr-teal)" />
            <text x="400" y="72" textAnchor="middle" fontSize="9.5" fontFamily="JetBrains Mono" fill="#0F766E">
              {layers.credits ? 'E↔W flit[63:0] + vc[1:0] + cr[3:0]' : 'E↔W 64b Link'}
            </text>

            <line x1="276" y1="196" x2="524" y2="196" stroke={layers.data ? '#0F766E' : '#CBD5E1'} strokeWidth="2.4" markerStart="url(#lld-arr-teal)" markerEnd="url(#lld-arr-teal)" />
            <text x="400" y="184" textAnchor="middle" fontSize="9.5" fontFamily="JetBrains Mono" fill="#0F766E">
              {layers.credits ? 'E↔W flit[63:0] + vc[1:0] + cr[3:0]' : 'E↔W 64b Link'}
            </text>

            <line x1="158" y1="122" x2="158" y2="158" stroke={layers.control ? '#1D4ED8' : '#CBD5E1'} strokeWidth="2.4" markerStart="url(#lld-arr-blue)" markerEnd="url(#lld-arr-blue)" />
            <text x="168" y="143" fontSize="9" fontFamily="JetBrains Mono" fill="#1D4ED8">N↔S</text>

            <line x1="642" y1="122" x2="642" y2="158" stroke={layers.control ? '#1D4ED8' : '#CBD5E1'} strokeWidth="2.4" markerStart="url(#lld-arr-blue)" markerEnd="url(#lld-arr-blue)" />
            <text x="652" y="143" fontSize="9" fontFamily="JetBrains Mono" fill="#1D4ED8">N↔S</text>

            {/* 4 Corner Tiles */}
            {[
              { id: 1, title: 'Tile 1 (0,1)', x: 40, y: 46, mask: "PORT_MASK=5'b01101", pruned: 'N,W X', stats: '9,715 LUT · Home 0x0800' },
              { id: 3, title: 'Tile 3 (1,1)', x: 524, y: 46, mask: "PORT_MASK=5'b10101", pruned: 'N,E X', stats: '10,246 LUT · Home 0x1800' },
              { id: 0, title: 'Tile 0 (0,0)', x: 40, y: 158, mask: "PORT_MASK=5'b01011", pruned: 'S,W X', stats: '15,401 LUT · Home 0x0000' },
              { id: 2, title: 'Tile 2 (1,0)', x: 524, y: 158, mask: "PORT_MASK=5'b10011", pruned: 'S,E X', stats: '10,171 LUT · Home 0x1000' },
            ].map((t) => {
              const active = isTileHighlighted(t.id);
              return (
                <g
                  key={t.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedMod('router')}
                  className="cursor-pointer"
                >
                  <rect
                    x={t.x}
                    y={t.y}
                    width="236"
                    height="76"
                    rx="5"
                    fill={active ? '#F0FDFA' : '#FFFFFF'}
                    stroke={active ? '#0F766E' : '#94A3B8'}
                    strokeWidth={active ? 2.4 : 1.3}
                  />
                  <text x={t.x + 10} y={t.y + 20} fontSize="11.5" fontWeight="700" fill="#0F172A">
                    {t.title}
                  </text>
                  <text x={t.x + 226} y={t.y + 20} textAnchor="end" fontSize="9.5" fontFamily="JetBrains Mono" fontWeight="700" fill="#DC2626">
                    {t.pruned}
                  </text>
                  <text x={t.x + 10} y={t.y + 40} fontSize="9.8" fontFamily="JetBrains Mono" fill="#0F766E">
                    {t.mask}
                  </text>
                  <text x={t.x + 10} y={t.y + 60} fontSize="9.5" fontFamily="JetBrains Mono" fill="#475569">
                    {t.stats}
                  </text>
                </g>
              );
            })}

            {/* Highlighted Active XY Hop Overlay */}
            {routePolyline && (
              <polyline
                points={routePolyline}
                fill="none"
                stroke="#D97706"
                strokeWidth="3.2"
                strokeDasharray="6 4"
                markerEnd="url(#lld-arr-amber)"
              />
            )}

            {/* Reset Tree Overlay */}
            {layers.reset && (
              <g>
                <path
                  d="M 18 248 L 18 84 L 40 84 M 18 196 L 40 196 M 18 248 L 782 248 L 782 84 L 760 84 M 782 196 L 760 196"
                  fill="none"
                  stroke="#D97706"
                  strokeWidth="1.6"
                  strokeDasharray="4 3"
                />
                <text x="400" y="243" textAnchor="middle" fontSize="9.5" fontFamily="JetBrains Mono" fontWeight="700" fill="#B45309">
                  u_rst_sync (ACTIVE_HIGH BTNC P16) -&gt; rst_n fanout
                </text>
              </g>
            )}

            {/* Divider */}
            <line x1="16" y1="258" x2="784" y2="258" stroke="#CBD5E1" strokeWidth="1" />
            <text x="16" y="276" fontSize="11.5" fontWeight="700" fill="#0F172A">
              B. Complete 10-Block V4 Inside-Tile &amp; Memory Pin Datapath (Click any block)
            </text>

            {/* Row 1 (y=292..392): reset_sync -> core_proc -> l1_mesi <-> intra_tile_mux <-> nic <-> router */}
            {[
              { key: 'reset_sync', x: 16, y: 292, w: 108, h: 98, title: 'u_rst_sync', sub: '0 LUT · 2 FF', p1: 'BTNC P16 (100M)', p2: 'rst_n sync rel', blk: 'RESET_SYNC' as const },
              { key: 'core_proc', x: 142, y: 292, w: 112, h: 98, title: 'core_proc', sub: '42 LUT (T0)', p1: 'req_valid/ready', p2: 'rsp_hit / ack', blk: 'CORE_PROC' as const },
              { key: 'l1_mesi', x: 274, y: 292, w: 116, h: 98, title: 'u_l1 (MESI)', sub: '5.6k T0 / 321 T1-3', p1: 'noc_req_ready', p2: '4x4 PLRU LUT', blk: 'L1_MESI' as const },
              { key: 'intra_tile_mux', x: 412, y: 292, w: 120, h: 98, title: 'u_mux (3x4)', sub: '2,026 LUT/tile', p1: '12x RAM32M', p2: 'dir_credit_ok', blk: 'MUX_NIC' as const },
              { key: 'nic', x: 554, y: 292, w: 106, h: 98, title: 'u_nic', sub: '426 LUT/tile', p1: '1F / 9F serdes', p2: 'len_mismatch', blk: 'MUX_NIC' as const },
              { key: 'router', x: 678, y: 292, w: 106, h: 98, title: 'u_router', sub: '3.1k LUT/tile', p1: 'PORT_MASK 3P', p2: 'link_rem[o]', blk: 'ROUTER_XY' as const },
            ].map((b) => {
              const isSel = selectedMod === b.key;
              const isEvt = isBlockHighlighted(b.blk);
              return (
                <g
                  key={b.key}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedMod(b.key)}
                  className="cursor-pointer"
                >
                  <rect
                    x={b.x}
                    y={b.y}
                    width={b.w}
                    height={b.h}
                    rx="5"
                    fill={isEvt ? '#FEF3C7' : isSel ? '#EFF6FF' : '#FFFFFF'}
                    stroke={isEvt ? '#D97706' : isSel ? '#1D4ED8' : '#94A3B8'}
                    strokeWidth={isSel || isEvt ? 2.2 : 1.2}
                  />
                  <text x={b.x + 8} y={b.y + 20} fontSize="10.5" fontWeight="700" fill="#0F172A">{b.title}</text>
                  <text x={b.x + 8} y={b.y + 37} fontSize="9.2" fontFamily="JetBrains Mono" fill="#0F766E">{b.sub}</text>
                  <text x={b.x + 8} y={b.y + 62} fontSize="8.8" fontFamily="JetBrains Mono" fill="#475569">{b.p1}</text>
                  <text x={b.x + 8} y={b.y + 80} fontSize="8.8" fontFamily="JetBrains Mono" fill="#64748B">{b.p2}</text>
                </g>
              );
            })}

            {/* Row 1 Orthogonal Connections */}
            <line x1="124" y1="341" x2="142" y2="341" stroke="#D97706" strokeWidth="1.8" markerEnd="url(#lld-arr-amber)" />
            <line x1="254" y1="341" x2="274" y2="341" stroke="#1D4ED8" strokeWidth="1.8" markerStart="url(#lld-arr-blue)" markerEnd="url(#lld-arr-blue)" />
            <line x1="390" y1="341" x2="412" y2="341" stroke="#0F766E" strokeWidth="1.8" markerStart="url(#lld-arr-teal)" markerEnd="url(#lld-arr-teal)" />
            <line x1="532" y1="341" x2="554" y2="341" stroke="#0F766E" strokeWidth="1.8" markerStart="url(#lld-arr-teal)" markerEnd="url(#lld-arr-teal)" />
            <line x1="660" y1="341" x2="678" y2="341" stroke="#1D4ED8" strokeWidth="1.8" markerStart="url(#lld-arr-blue)" markerEnd="url(#lld-arr-blue)" />

            {/* Vertical Drop from u_mux (x=472) -> Row 2 u_dir */}
            <line x1="472" y1="390" x2="472" y2="430" stroke="#0F766E" strokeWidth="2" markerStart="url(#lld-arr-teal)" markerEnd="url(#lld-arr-teal)" />
            <text x="480" y="414" fontSize="8.8" fontFamily="JetBrains Mono" fill="#0F766E">noc_req/rsp[63:0] + rx_vc_occ[3:0]</text>

            {/* Row 2 (y=430..528): g_mem <- u_adp <- u_l2 <- u_dir */}
            {[
              { key: 'fpga_mem', x: 16, y: 430, w: 120, h: 98, title: 'g_mem (BRAM)', sub: '580 LUT · 7.5 BR36', p1: 'mem[256x512b]', p2: 'written[] 0-fill', blk: 'L2_MEM' as const },
              { key: 'l2_mem_adapter', x: 162, y: 430, w: 130, h: 98, title: 'u_adp (Adapter)', sub: '802 LUT · 7.5 BR36', p1: 'q_wdata BRAM', p2: 'mem_ready wait', blk: 'L2_MEM' as const },
              { key: 'l2_ctrl_bank', x: 318, y: 430, w: 130, h: 98, title: 'u_l2 + u_bank', sub: '778 LUT · 7.5 BR36', p1: '3-src RR arb', p2: 'way_data[32x512]', blk: 'L2_MEM' as const },
              { key: 'dir_ctrl', x: 472, y: 430, w: 150, h: 98, title: 'u_dir (8x4 PLRU)', sub: '2.3k LUT · 8 BRAM36', p1: 'rxq_data RAMB36', p2: 'zero-CAM WNS fix', blk: 'DIR_CTRL' as const },
            ].map((b) => {
              const isSel = selectedMod === b.key;
              const isEvt = isBlockHighlighted(b.blk);
              return (
                <g
                  key={b.key}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedMod(b.key)}
                  className="cursor-pointer"
                >
                  <rect
                    x={b.x}
                    y={b.y}
                    width={b.w}
                    height={b.h}
                    rx="5"
                    fill={isEvt ? '#FEF3C7' : isSel ? '#EFF6FF' : '#FFFFFF'}
                    stroke={isEvt ? '#D97706' : isSel ? '#1D4ED8' : '#94A3B8'}
                    strokeWidth={isSel || isEvt ? 2.2 : 1.2}
                  />
                  <text x={b.x + 8} y={b.y + 20} fontSize="10.5" fontWeight="700" fill="#0F172A">{b.title}</text>
                  <text x={b.x + 8} y={b.y + 37} fontSize="9.2" fontFamily="JetBrains Mono" fill="#0F766E">{b.sub}</text>
                  <text x={b.x + 8} y={b.y + 62} fontSize="8.8" fontFamily="JetBrains Mono" fill="#475569">{b.p1}</text>
                  <text x={b.x + 8} y={b.y + 80} fontSize="8.8" fontFamily="JetBrains Mono" fill="#64748B">{b.p2}</text>
                </g>
              );
            })}

            {/* Row 2 Orthogonal Arrows */}
            <line x1="136" y1="479" x2="162" y2="479" stroke="#1D4ED8" strokeWidth="1.8" markerStart="url(#lld-arr-blue)" markerEnd="url(#lld-arr-blue)" />
            <line x1="292" y1="479" x2="318" y2="479" stroke="#1D4ED8" strokeWidth="1.8" markerStart="url(#lld-arr-blue)" markerEnd="url(#lld-arr-blue)" />
            <line x1="448" y1="479" x2="472" y2="479" stroke="#0F766E" strokeWidth="1.8" markerStart="url(#lld-arr-teal)" markerEnd="url(#lld-arr-teal)" />

            {/* Return feedback line from u_router down/right showing external XY NoC attachment */}
            <path d="M 731 390 L 731 479 L 622 479" fill="none" stroke="#94A3B8" strokeWidth="1.4" strokeDasharray="4 3" />
            <text x="645" y="471" fontSize="8.5" fontFamily="JetBrains Mono" fill="#64748B">To N/S/E/W Mesh</text>
          </svg>

          {/* Active Transition Readout */}
          <div className="mt-3 rounded border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <span className="font-semibold text-slate-900">Active Transition: </span>
            {activeEvent ? (
              <span className="font-mono text-slate-700">
                [{activeEvent.timeNs} ns · T{activeEvent.tile} · {activeEvent.block}
                {activeEvent.routePath ? ` · XY:${activeEvent.routePath.map((t) => `T${t}`).join('->')}` : ''}] {activeEvent.detail}
              </span>
            ) : (
              <span className="text-slate-500">Click Play Flow or Step to inspect individual pin/flit hops.</span>
            )}
          </div>
        </div>

        {/* Right 4 Cols: Detailed Block Inspector + Step Event Sequence */}
        <div className="space-y-4 lg:col-span-4">
          <BlockInspectorPanel
            blockId={selectedMod}
            onJumpToRtl={onJumpToRtl}
            titlePrefix="Selected Pin-Level Block"
          />

          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Event Sequence ({events.length} events)
            </h3>
            <div className="mt-2 max-h-56 space-y-1 overflow-y-auto pr-1">
              {events.map((ev, i) => (
                <button
                  key={`${ev.cycle}-${i}`}
                  type="button"
                  onClick={() => {
                    setPlaying(false);
                    setStepIdx(i);
                    setSelectedMod(mapEventBlockToSpecKey(ev.block));
                  }}
                  className={`w-full rounded border px-2.5 py-1.5 text-left text-[11px] transition-colors ${
                    i === stepIdx
                      ? 'border-teal-600 bg-teal-50 text-teal-950'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between font-mono text-[10px] text-slate-500">
                    <span>{ev.timeNs} ns · T{ev.tile}</span>
                    <span>{ev.block}</span>
                  </div>
                  <div className="mt-0.5 truncate font-medium">{ev.detail}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
