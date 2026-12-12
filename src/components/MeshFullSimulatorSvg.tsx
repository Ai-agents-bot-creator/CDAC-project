import React from 'react';
import type { ActivePacketFrame, CycleSample } from '../simulation/noc2x2';

export type TileModuleKey =
  | 'core'
  | 'l1'
  | 'mux'
  | 'nic'
  | 'router'
  | 'dir'
  | 'l2'
  | 'adp'
  | 'mem';

export const MOD_TO_BLOCK_ID: Record<TileModuleKey, string> = {
  core: 'core_proc',
  l1: 'l1_mesi',
  mux: 'intra_tile_mux',
  nic: 'nic',
  router: 'router',
  dir: 'dir_ctrl',
  l2: 'l2_ctrl_bank',
  adp: 'l2_mem_adapter',
  mem: 'fpga_mem',
};

export interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

interface TileLayout {
  id: number;
  coord: string;
  homeBase: string;
  portsLabel: string;
  portMask: string;
  tileLut: string;
  outer: { x: number; y: number; w: number; h: number };
  headerY: number;
  isBottomRow: boolean;
  isRightCol: boolean;
  boxes: Record<TileModuleKey, RectBox>;
}

function makeBox(x: number, y: number, w: number, h: number): RectBox {
  return { x, y, w, h, cx: x + w / 2, cy: y + h / 2 };
}

function buildTileLayout(id: number): TileLayout {
  const isRightCol = id === 2 || id === 3;
  const isBottomRow = id === 0 || id === 2;

  const ox = isRightCol ? 706 : 124;
  const oy = isBottomRow ? 454 : 70;
  const ow = 450;
  const oh = 318;

  const cols = isRightCol ? [726, 834, 942, 1050] : [138, 246, 354, 462];
  // Outer row is y=110 (top tiles) or y=624 (bottom tiles); inner row facing mesh is y=252 or y=468
  const outerRowY = isBottomRow ? 624 : 110;
  const innerRowY = isBottomRow ? 468 : 252;
  const outerH = 104;
  const innerH = 118;

  const w = 90;
  const cIdx = (leftOrder: number) => (isRightCol ? 3 - leftOrder : leftOrder);

  const core = makeBox(cols[cIdx(0)], outerRowY, w, outerH);
  const l1 = makeBox(cols[cIdx(1)], outerRowY, w, outerH);
  const mux = makeBox(cols[cIdx(2)], outerRowY, w, outerH);
  const nic = makeBox(cols[cIdx(3)], outerRowY, w, outerH);

  const adp = makeBox(cols[cIdx(0)], innerRowY, w, innerH);
  const l2 = makeBox(cols[cIdx(1)], innerRowY, w, innerH);
  const dir = makeBox(cols[cIdx(2)], innerRowY, w, innerH);
  const router = makeBox(cols[cIdx(3)], innerRowY, w, innerH);

  const memX = isRightCol ? 1172 : 14;
  const mem = makeBox(memX, innerRowY, 94, innerH);

  const meta: Record<number, { coord: string; homeBase: string; portsLabel: string; portMask: string; tileLut: string }> = {
    1: { coord: '(0,1)', homeBase: '0x0800', portsLabel: 'L, E, S (3P)', portMask: "5'b01101", tileLut: '9,715 LUT' },
    3: { coord: '(1,1)', homeBase: '0x1800', portsLabel: 'L, W, S (3P)', portMask: "5'b10101", tileLut: '10,246 LUT' },
    0: { coord: '(0,0)', homeBase: '0x0000', portsLabel: 'L, E, N (3P)', portMask: "5'b01011", tileLut: '15,401 LUT' },
    2: { coord: '(1,0)', homeBase: '0x1000', portsLabel: 'L, W, N (3P)', portMask: "5'b10011", tileLut: '10,171 LUT' },
  };

  return {
    id,
    ...meta[id],
    outer: { x: ox, y: oy, w: ow, h: oh },
    headerY: isBottomRow ? oy + 303 : oy + 22,
    isBottomRow,
    isRightCol,
    boxes: { core, l1, mux, nic, router, dir, l2, adp, mem },
  };
}

export const TILE_LAYOUTS: Record<number, TileLayout> = {
  0: buildTileLayout(0),
  1: buildTileLayout(1),
  2: buildTileLayout(2),
  3: buildTileLayout(3),
};

export function vcStrokeColor(vc: ActivePacketFrame['vc']): string {
  switch (vc) {
    case 'VC0_REQ':
      return '#0F766E';
    case 'VC1_FWD':
      return '#D97706';
    case 'VC2_RESP':
      return '#2563EB';
    case 'VC3_INV':
      return '#DC2626';
  }
}

function interpolatePolyline(points: { x: number; y: number }[], progress: number): { x: number; y: number } {
  if (points.length === 0) return { x: 640, y: 420 };
  if (points.length === 1) return points[0];
  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const dx = points[i + 1].x - points[i].x;
    const dy = points[i + 1].y - points[i].y;
    const d = Math.hypot(dx, dy);
    segLens.push(d);
    totalLen += d;
  }
  if (totalLen <= 0.001) return points[0];
  let target = Math.max(0, Math.min(1, progress)) * totalLen;
  for (let i = 0; i < segLens.length; i++) {
    const len = segLens[i];
    if (target <= len || i === segLens.length - 1) {
      const t = len > 0 ? target / len : 0;
      return {
        x: points[i].x + (points[i + 1].x - points[i].x) * t,
        y: points[i].y + (points[i + 1].y - points[i].y) * t,
      };
    }
    target -= len;
  }
  return points[points.length - 1];
}

function getPacketVisual(pkt: ActivePacketFrame): {
  pos: { x: number; y: number };
  waypoints: { x: number; y: number }[];
  activeEdgeKeys: Set<string>;
} {
  const srcLayout = TILE_LAYOUTS[pkt.src] ?? TILE_LAYOUTS[0];
  const dstLayout = TILE_LAYOUTS[pkt.dest] ?? TILE_LAYOUTS[0];
  const srcMod: TileModuleKey = pkt.kind === 'TO_DIR' ? 'l1' : 'dir';
  const dstMod: TileModuleKey = pkt.kind === 'TO_DIR' ? 'dir' : 'l1';
  const activeEdgeKeys = new Set<string>();

  // Intra-tile home_decode shortcut (never enters NIC/router when src === dest)
  if (pkt.src === pkt.dest) {
    const b = srcLayout.boxes;
    if (pkt.stage === 'SRC_MUX_NIC') {
      activeEdgeKeys.add(`t${pkt.src}:${srcMod}-mux`);
      const pts = [
        { x: b[srcMod].cx, y: b[srcMod].cy },
        { x: b.mux.cx, y: b.mux.cy },
      ];
      return { pos: interpolatePolyline(pts, pkt.progress), waypoints: pts, activeEdgeKeys };
    }
    if (pkt.stage === 'DST_DELIVER') {
      activeEdgeKeys.add(`t${pkt.src}:mux-${dstMod}`);
      const pts = [
        { x: b.mux.cx, y: b.mux.cy },
        { x: b[dstMod].cx, y: b[dstMod].cy },
      ];
      return { pos: interpolatePolyline(pts, pkt.progress), waypoints: pts, activeEdgeKeys };
    }
    // Single-tile packet held inside mux switching
    activeEdgeKeys.add(`t${pkt.src}:${srcMod}-mux`);
    activeEdgeKeys.add(`t${pkt.src}:mux-${dstMod}`);
    const pts = [
      { x: b[srcMod].cx, y: b[srcMod].cy },
      { x: b.mux.cx, y: b.mux.cy },
      { x: b[dstMod].cx, y: b[dstMod].cy },
    ];
    return { pos: interpolatePolyline(pts, pkt.progress), waypoints: pts, activeEdgeKeys };
  }

  if (pkt.stage === 'SRC_MUX_NIC') {
    const b = srcLayout.boxes;
    activeEdgeKeys.add(`t${pkt.src}:${srcMod}-mux`);
    activeEdgeKeys.add(`t${pkt.src}:mux-nic`);
    activeEdgeKeys.add(`t${pkt.src}:nic-router`);
    const pts = [
      { x: b[srcMod].cx, y: b[srcMod].cy },
      { x: b.mux.cx, y: b.mux.cy },
      { x: b.nic.cx, y: b.nic.cy },
      { x: b.router.cx, y: b.router.cy },
    ];
    return { pos: interpolatePolyline(pts, pkt.progress), waypoints: pts, activeEdgeKeys };
  }

  if (pkt.stage === 'DST_DELIVER') {
    const b = dstLayout.boxes;
    activeEdgeKeys.add(`t${pkt.dest}:nic-router`);
    activeEdgeKeys.add(`t${pkt.dest}:mux-nic`);
    activeEdgeKeys.add(`t${pkt.dest}:${dstMod}-mux`);
    const pts = [
      { x: b.router.cx, y: b.router.cy },
      { x: b.nic.cx, y: b.nic.cy },
      { x: b.mux.cx, y: b.mux.cy },
      { x: b[dstMod].cx, y: b[dstMod].cy },
    ];
    return { pos: interpolatePolyline(pts, pkt.progress), waypoints: pts, activeEdgeKeys };
  }

  // XY_MESH traversal across router cross
  const pts = pkt.path.map((tid) => {
    const r = (TILE_LAYOUTS[tid] ?? TILE_LAYOUTS[0]).boxes.router;
    return { x: r.cx, y: r.cy };
  });
  for (let i = 0; i < pkt.path.length - 1; i++) {
    const a = pkt.path[i];
    const b = pkt.path[i + 1];
    const key = a < b ? `mesh:${a}-${b}` : `mesh:${b}-${a}`;
    activeEdgeKeys.add(key);
  }
  return { pos: interpolatePolyline(pts, pkt.progress), waypoints: pts, activeEdgeKeys };
}

function connectHorizontal(a: RectBox, b: RectBox): { x1: number; y1: number; x2: number; y2: number; mx: number; my: number } {
  const leftFirst = a.cx < b.cx;
  const left = leftFirst ? a : b;
  const right = leftFirst ? b : a;
  const x1 = left.x + left.w;
  const x2 = right.x;
  const y = left.cy;
  return { x1, y1: y, x2, y2: y, mx: (x1 + x2) / 2, my: y };
}

function connectVertical(a: RectBox, b: RectBox): { x1: number; y1: number; x2: number; y2: number; mx: number; my: number } {
  const topFirst = a.cy < b.cy;
  const top = topFirst ? a : b;
  const bot = topFirst ? b : a;
  const y1 = top.y + top.h;
  const y2 = bot.y;
  const x = top.cx;
  return { x1: x, y1, x2: x, y2, mx: x, my: (y1 + y2) / 2 };
}

interface MeshFullSimulatorSvgProps {
  svgRef: React.RefObject<SVGSVGElement | null>;
  sample: CycleSample | undefined;
  selectedBlock: string;
  selectedTileId: number;
  onSelectBlock: (blockId: string, tileId?: number) => void;
}

export const MeshFullSimulatorSvg: React.FC<MeshFullSimulatorSvgProps> = ({
  svgRef,
  sample,
  selectedBlock,
  selectedTileId,
  onSelectBlock,
}) => {
  const activePackets = sample?.activePackets ?? [];
  const packetVisuals = activePackets.map((pkt) => ({
    pkt,
    ...getPacketVisual(pkt),
  }));

  const activeEdgeColor = new Map<string, string>();
  const activeTileModules = new Set<string>();
  for (const pv of packetVisuals) {
    const col = vcStrokeColor(pv.pkt.vc);
    pv.activeEdgeKeys.forEach((k) => {
      if (!activeEdgeColor.has(k)) activeEdgeColor.set(k, col);
    });
    if (pv.pkt.stage === 'SRC_MUX_NIC') {
      activeTileModules.add(`${pv.pkt.src}:${pv.pkt.kind === 'TO_DIR' ? 'l1' : 'dir'}`);
      activeTileModules.add(`${pv.pkt.src}:mux`);
      activeTileModules.add(`${pv.pkt.src}:nic`);
      activeTileModules.add(`${pv.pkt.src}:router`);
    } else if (pv.pkt.stage === 'DST_DELIVER') {
      activeTileModules.add(`${pv.pkt.dest}:router`);
      activeTileModules.add(`${pv.pkt.dest}:nic`);
      activeTileModules.add(`${pv.pkt.dest}:mux`);
      activeTileModules.add(`${pv.pkt.dest}:${pv.pkt.kind === 'TO_DIR' ? 'dir' : 'l1'}`);
    } else {
      pv.pkt.path.forEach((tid) => activeTileModules.add(`${tid}:router`));
    }
  }

  const ledVal = sample?.led ?? 0;
  const ledBits = [
    { bit: 3, name: 'LD3', desc: '2x2 CFG', on: ((ledVal >> 3) & 1) === 1, onColor: '#0F766E' },
    { bit: 2, name: 'LD2', desc: 'ERR', on: ((ledVal >> 2) & 1) === 1, onColor: '#DC2626' },
    { bit: 1, name: 'LD1', desc: 'PASS', on: ((ledVal >> 1) & 1) === 1, onColor: '#16A34A' },
    { bit: 0, name: 'LD0', desc: 'HB', on: (ledVal & 1) === 1, onColor: '#D97706' },
  ];

  const meshLinks = [
    { key: 'mesh:1-3', from: 1, to: 3, label: 'E↔W · 64b + 4VC', vertical: false },
    { key: 'mesh:0-2', from: 0, to: 2, label: 'E↔W · 64b + 4VC', vertical: false },
    { key: 'mesh:0-1', from: 1, to: 0, label: 'N↔S · 64b+cr', vertical: true },
    { key: 'mesh:2-3', from: 3, to: 2, label: 'N↔S · 64b+cr', vertical: true },
  ];

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 1280 786"
      className="mx-auto h-auto w-full min-w-[960px] rounded border border-slate-200 bg-white select-none"
      role="img"
      aria-label="Full 2x2 Cache-Coherent Mesh NoC Micro-Architecture & Flit Routing Simulator"
      data-testid="mesh-full-simulator-svg"
    >
      <defs>
        <marker id="sim-arr-slate" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748B" />
        </marker>
        <marker id="sim-arr-teal" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#0F766E" />
        </marker>
        <marker id="sim-arr-blue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#2563EB" />
        </marker>
        <marker id="sim-arr-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#D97706" />
        </marker>
        <marker id="sim-arr-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#DC2626" />
        </marker>
      </defs>

      <g fontFamily="Public Sans, system-ui, sans-serif">
        {/* TOP STRIP (y = 8..54): u_rst_sync | fpga_top | Bank 33 LED[3:0] */}
        <g
          role="button"
          tabIndex={0}
          aria-label="Inspect u_rst_sync reset synchronizer"
          onClick={() => onSelectBlock('reset_sync', selectedTileId)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') onSelectBlock('reset_sync', selectedTileId);
          }}
          className="cursor-pointer"
        >
          <rect
            x="14"
            y="8"
            width="320"
            height="46"
            rx="5"
            fill={selectedBlock === 'reset_sync' ? '#FEF3C7' : '#FFFBEB'}
            stroke={selectedBlock === 'reset_sync' ? '#B45309' : '#D97706'}
            strokeWidth={selectedBlock === 'reset_sync' ? 2.2 : 1.3}
          />
          <text x="26" y="27" fontSize="10.5" fontWeight="700" fill="#92400E">
            u_rst_sync · BTNC P16 (ACTIVE_HIGH=1)
          </text>
          <text x="26" y="43" fontSize="9.2" fontFamily="JetBrains Mono" fill="#78350F">
            0 LUT · 2 FFs · btnc={sample?.btnc ?? 1} · rst_n={sample?.rstN ?? 0}
          </text>
        </g>

        <g
          role="button"
          tabIndex={0}
          aria-label="Inspect fpga_top ZedBoard top wrapper"
          onClick={() => onSelectBlock('fpga_top', selectedTileId)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') onSelectBlock('fpga_top', selectedTileId);
          }}
          className="cursor-pointer"
        >
          <rect
            x="348"
            y="8"
            width="564"
            height="46"
            rx="5"
            fill={selectedBlock === 'fpga_top' ? '#CCFBF1' : '#F8FAFC'}
            stroke={selectedBlock === 'fpga_top' ? '#0F766E' : '#64748B'}
            strokeWidth={selectedBlock === 'fpga_top' ? 2.2 : 1.3}
          />
          <text x="630" y="27" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0F172A">
            fpga_top · XC7Z020-CLG484-1 · V4 Routed Hardware Top
          </text>
          <text x="630" y="43" textAnchor="middle" fontSize="9.2" fontFamily="JetBrains Mono" fill="#0F766E">
            47,870 LUTs (89.98%) · 23,696 FFs · 122 BRAM36 · 1.030 W · fpga_top.bit
          </text>
        </g>

        <g
          role="button"
          tabIndex={0}
          aria-label="Inspect Bank 33 ZedBoard LED outputs"
          onClick={() => onSelectBlock('fpga_top', selectedTileId)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') onSelectBlock('fpga_top', selectedTileId);
          }}
          className="cursor-pointer"
        >
          <rect x="926" y="8" width="340" height="46" rx="5" fill="#FFFFFF" stroke="#64748B" strokeWidth="1.3" />
          <text x="938" y="24" fontSize="9.5" fontWeight="700" fill="#0F172A">
            ZedBoard LED[3:0]
          </text>
          <text x="938" y="42" fontSize="9.5" fontFamily="JetBrains Mono" fontWeight="700" fill="#0F766E">
            4&apos;b{ledVal.toString(2).padStart(4, '0')}
          </text>
          {ledBits.map((lb, idx) => {
            const bx = 1044 + idx * 54;
            return (
              <g key={lb.name}>
                <rect
                  x={bx}
                  y="14"
                  width="48"
                  height="34"
                  rx="3"
                  fill={lb.on ? lb.onColor : '#F1F5F9'}
                  stroke={lb.on ? lb.onColor : '#CBD5E1'}
                  strokeWidth="1"
                />
                <text x={bx + 24} y="27" textAnchor="middle" fontSize="8.4" fontFamily="JetBrains Mono" fontWeight="700" fill={lb.on ? '#FFFFFF' : '#475569'}>
                  {lb.name}={lb.on ? '1' : '0'}
                </text>
                <text x={bx + 24} y="40" textAnchor="middle" fontSize="7.6" fontFamily="JetBrains Mono" fill={lb.on ? '#F8FAFC' : '#64748B'}>
                  {lb.desc}
                </text>
              </g>
            );
          })}
        </g>

        {/* INTER-TILE XY MESH LINKS (drawn behind flit overlay, connecting the 4 center routers cleanly) */}
        {meshLinks.map((lnk) => {
          const rA = TILE_LAYOUTS[lnk.from].boxes.router;
          const rB = TILE_LAYOUTS[lnk.to].boxes.router;
          const seg = lnk.vertical ? connectVertical(rA, rB) : connectHorizontal(rA, rB);
          const col = activeEdgeColor.get(lnk.key) ?? '#0F766E';
          const active = activeEdgeColor.has(lnk.key);
          const markerId =
            col === '#D97706'
              ? 'url(#sim-arr-amber)'
              : col === '#2563EB'
              ? 'url(#sim-arr-blue)'
              : col === '#DC2626'
              ? 'url(#sim-arr-red)'
              : 'url(#sim-arr-teal)';

          return (
            <g key={lnk.key}>
              <line
                x1={seg.x1}
                y1={seg.y1}
                x2={seg.x2}
                y2={seg.y2}
                stroke={col}
                strokeWidth={active ? 4 : 2.2}
                strokeOpacity={active ? 1 : 0.65}
                markerStart={markerId}
                markerEnd={markerId}
              />
              {lnk.vertical ? (
                <text
                  x={lnk.from === 1 ? seg.mx - 10 : seg.mx + 10}
                  y={seg.my + 3}
                  textAnchor={lnk.from === 1 ? 'end' : 'start'}
                  fontSize="8.5"
                  fontFamily="JetBrains Mono"
                  fontWeight={active ? '700' : '600'}
                  fill={col}
                >
                  {lnk.label}
                </text>
              ) : (
                <text
                  x={seg.mx}
                  y={seg.my - 9}
                  textAnchor="middle"
                  fontSize="8.5"
                  fontFamily="JetBrains Mono"
                  fontWeight={active ? '700' : '600'}
                  fill={col}
                >
                  {lnk.label}
                </text>
              )}
            </g>
          );
        })}

        {/* CENTER VC COLOR KEY (compact x=562..718, y=392..446 with wide clearance from N<->S links at x=507 & x=771) */}
        <g>
          <rect x="562" y="392" width="156" height="54" rx="5" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1" />
          <text x="640" y="407" textAnchor="middle" fontSize="8.2" fontWeight="700" fill="#0F172A">
            4-VC Protocol Key
          </text>
          <text x="572" y="423" fontSize="7.8" fontFamily="JetBrains Mono" fontWeight="700" fill="#0F766E">■ VC0_REQ</text>
          <text x="644" y="423" fontSize="7.8" fontFamily="JetBrains Mono" fontWeight="700" fill="#D97706">■ VC1_FWD</text>
          <text x="572" y="438" fontSize="7.8" fontFamily="JetBrains Mono" fontWeight="700" fill="#2563EB">■ VC2_RESP</text>
          <text x="644" y="438" fontSize="7.8" fontFamily="JetBrains Mono" fontWeight="700" fill="#DC2626">■ VC3_INV</text>
        </g>

        {/* RENDER ALL 4 TILES WITH FULL MICRO-ARCHITECTURE + ATTACHED fpga_mem */}
        {[1, 3, 0, 2].map((tid) => {
          const layout = TILE_LAYOUTS[tid];
          const b = layout.boxes;
          const l1State = sample?.l1States[tid] ?? 'I';
          const dirState = sample?.dirStates[tid] ?? 'DIR_I';
          const coreReqActive = ((sample?.coreReqMask ?? 0) & (1 << tid)) !== 0;
          const coreRspActive = ((sample?.coreRspMask ?? 0) & (1 << tid)) !== 0;
          const memRdActive = ((sample?.memRdMask ?? 0) & (1 << tid)) !== 0;
          const memWrActive = ((sample?.memWrMask ?? 0) & (1 << tid)) !== 0;
          const isTileActive = activePackets.some((p) => p.src === tid || p.dest === tid || p.path.includes(tid));

          // Internal wires
          const edges: {
            key: string;
            a: RectBox;
            b: RectBox;
            vertical?: boolean;
            label: string;
            baseColor: string;
            forceActive?: boolean;
          }[] = [
            { key: `t${tid}:core-l1`, a: b.core, b: b.l1, label: '512b', baseColor: '#2563EB', forceActive: coreReqActive || coreRspActive },
            { key: `t${tid}:l1-mux`, a: b.l1, b: b.mux, label: '64b', baseColor: '#0F766E' },
            { key: `t${tid}:mux-nic`, a: b.mux, b: b.nic, label: 'VC', baseColor: '#D97706' },
            { key: `t${tid}:nic-router`, a: b.nic, b: b.router, vertical: true, label: 'LOCAL', baseColor: '#2563EB' },
            { key: `t${tid}:dir-mux`, a: b.dir, b: b.mux, vertical: true, label: '64b+cr', baseColor: '#0F766E' },
            { key: `t${tid}:dir-l2`, a: b.dir, b: b.l2, label: '512b', baseColor: '#0F766E', forceActive: memRdActive || memWrActive },
            { key: `t${tid}:l2-adp`, a: b.l2, b: b.adp, label: '512b', baseColor: '#0F766E', forceActive: memRdActive || memWrActive },
            { key: `t${tid}:adp-mem`, a: b.adp, b: b.mem, label: 'mem', baseColor: '#1D4ED8', forceActive: memRdActive || memWrActive },
          ];

          const renderModuleBox = (
            modKey: TileModuleKey,
            title: string,
            line1: string,
            line2: string,
            liveBadge: string,
            colors: { fill: string; stroke: string; title: string; badgeBg: string; badgeText: string }
          ) => {
            const box = b[modKey];
            const blockId = MOD_TO_BLOCK_ID[modKey];
            const isSelected =
              selectedBlock === blockId && (selectedTileId === tid || modKey === 'mem');
            const isFlowHot =
              activeTileModules.has(`${tid}:${modKey}`) ||
              (modKey === 'core' && (coreReqActive || coreRspActive)) ||
              ((modKey === 'mem' || modKey === 'adp' || modKey === 'l2') && (memRdActive || memWrActive));

            return (
              <g
                key={`${tid}-${modKey}`}
                role="button"
                tabIndex={0}
                aria-label={`Tile ${tid} ${title}`}
                onClick={() => onSelectBlock(blockId, tid)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onSelectBlock(blockId, tid);
                }}
                className="cursor-pointer"
              >
                <rect
                  x={box.x}
                  y={box.y}
                  width={box.w}
                  height={box.h}
                  rx="5"
                  fill={isSelected ? '#CCFBF1' : isFlowHot ? '#FEF3C7' : colors.fill}
                  stroke={isSelected ? '#0F766E' : isFlowHot ? '#D97706' : colors.stroke}
                  strokeWidth={isSelected || isFlowHot ? 2.2 : 1.2}
                />
                <text x={box.x + box.w / 2} y={box.y + 18} textAnchor="middle" fontSize="9.6" fontWeight="700" fill={colors.title}>
                  {title}
                </text>
                <text x={box.x + box.w / 2} y={box.y + 35} textAnchor="middle" fontSize="8.2" fill="#334155">
                  {line1}
                </text>
                <text x={box.x + box.w / 2} y={box.y + 50} textAnchor="middle" fontSize="8" fontFamily="JetBrains Mono" fill="#475569">
                  {line2}
                </text>
                <rect
                  x={box.x + 7}
                  y={box.y + box.h - 26}
                  width={box.w - 14}
                  height="18"
                  rx="3"
                  fill={isFlowHot ? '#D97706' : colors.badgeBg}
                />
                <text
                  x={box.x + box.w / 2}
                  y={box.y + box.h - 14}
                  textAnchor="middle"
                  fontSize="8"
                  fontFamily="JetBrains Mono"
                  fontWeight="700"
                  fill={isFlowHot ? '#FFFFFF' : colors.badgeText}
                >
                  {liveBadge}
                </text>
              </g>
            );
          };

          const pktLockHere = activePackets.find((p) => p.path.includes(tid) && p.len > 1);
          const routerLiveLabel = pktLockHere
            ? `LOCK ${Math.max(1, pktLockHere.len - pktLockHere.flitIndex + 1)}F`
            : layout.portsLabel;

          return (
            <g key={tid}>
              {/* Outer Tile Container */}
              <rect
                x={layout.outer.x}
                y={layout.outer.y}
                width={layout.outer.w}
                height={layout.outer.h}
                rx="7"
                fill={isTileActive ? '#F0FDFA' : '#F8FAFC'}
                stroke={selectedTileId === tid ? '#0F766E' : isTileActive ? '#0D9488' : '#94A3B8'}
                strokeWidth={selectedTileId === tid ? 2 : 1.4}
              />
              <text x={layout.outer.x + 14} y={layout.headerY} fontSize="10.5" fontWeight="700" fill="#0F172A">
                Tile {tid} {layout.coord} · Home {layout.homeBase} · {layout.tileLut} · 22.5 BRAM36
              </text>
              <text
                x={layout.outer.x + layout.outer.w - 14}
                y={layout.headerY}
                textAnchor="end"
                fontSize="9"
                fontFamily="JetBrains Mono"
                fontWeight="700"
                fill="#0F766E"
              >
                L1:{l1State} · DIR:{dirState.replace('DIR_', '')}
              </text>

              {/* Internal & mem Wires */}
              {edges.map((ed) => {
                const seg = ed.vertical ? connectVertical(ed.a, ed.b) : connectHorizontal(ed.a, ed.b);
                const pktCol = activeEdgeColor.get(ed.key);
                const isActive = Boolean(pktCol) || Boolean(ed.forceActive);
                const strokeCol = pktCol ?? (ed.forceActive ? '#D97706' : ed.baseColor);
                return (
                  <g key={ed.key}>
                    <line
                      x1={seg.x1}
                      y1={seg.y1}
                      x2={seg.x2}
                      y2={seg.y2}
                      stroke={strokeCol}
                      strokeWidth={isActive ? 3.2 : 1.5}
                      strokeOpacity={isActive ? 1 : 0.55}
                    />
                    {ed.vertical ? (
                      <text
                        x={seg.mx + 4}
                        y={seg.my + 3}
                        fontSize="7.4"
                        fontFamily="JetBrains Mono"
                        fontWeight={isActive ? '700' : '500'}
                        fill={strokeCol}
                        paintOrder="stroke"
                        stroke="#F8FAFC"
                        strokeWidth="3"
                      >
                        {ed.label}
                      </text>
                    ) : (
                      <text
                        x={seg.mx}
                        y={seg.my - 5}
                        textAnchor="middle"
                        fontSize="6.8"
                        fontFamily="JetBrains Mono"
                        fontWeight={isActive ? '700' : '500'}
                        fill={strokeCol}
                        paintOrder="stroke"
                        stroke="#F8FAFC"
                        strokeWidth="3"
                      >
                        {ed.label}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* 8 Internal Modules + Attached Backing Memory */}
              {renderModuleBox(
                'core',
                `g_core[${tid}]`,
                tid === 0 ? 'SELF_TEST=1 FSM' : 'SELF_TEST=0 (ext)',
                tid === 0 ? '42 LUT · 23 FF' : 'TB active / 0 Top',
                coreReqActive ? 'REQ TX' : coreRspActive ? 'RSP RX' : tid === 0 ? 'MASTER T0' : 'SLAVE/TB',
                { fill: '#EFF6FF', stroke: '#3B82F6', title: '#1E3A8A', badgeBg: '#DBEAFE', badgeText: '#1E40AF' }
              )}
              {renderModuleBox(
                'l1',
                'u_l1 (MESI)',
                '4S × 4W PLRU',
                tid === 0 ? '5,592 LUT · LUTRAM' : '321-327 (T1-3)*',
                `ST: ${l1State}`,
                { fill: '#F0FDFA', stroke: '#0D9488', title: '#0F172A', badgeBg: '#CCFBF1', badgeText: '#0F766E' }
              )}
              {renderModuleBox(
                'mux',
                'u_mux',
                '12× RAM32M Banks',
                tid === 0 ? '2,160 LUT · 0BR' : '1,972..98 LUT',
                'home_dec + VC',
                { fill: '#FFFFFF', stroke: '#475569', title: '#0F172A', badgeBg: '#F1F5F9', badgeText: '#334155' }
              )}
              {renderModuleBox(
                'nic',
                'u_nic',
                '1F/9F SerDes',
                '425 LUT · 4VC',
                'credit bridge',
                { fill: '#FFFBEB', stroke: '#D97706', title: '#92400E', badgeBg: '#FEF3C7', badgeText: '#92400E' }
              )}
              {renderModuleBox(
                'router',
                'u_router (XY)',
                `PM: ${layout.portMask}`,
                tid === 0 ? '3,014 LUT · 4VC' : tid === 1 ? '2,887 LUT · 4VC' : '3.2k LUT · 4VC',
                routerLiveLabel,
                { fill: '#EFF6FF', stroke: '#1D4ED8', title: '#1E3A8A', badgeBg: '#DBEAFE', badgeText: '#1E40AF' }
              )}
              {renderModuleBox(
                'dir',
                'u_dir',
                '8×4 Tree-PLRU',
                '2.3k LUT · 8 BR',
                `ST: ${dirState.replace('DIR_', '')}`,
                { fill: '#F0FDFA', stroke: '#0F766E', title: '#0F172A', badgeBg: '#CCFBF1', badgeText: '#0F766E' }
              )}
              {renderModuleBox(
                'l2',
                'u_l2 + bank',
                '3-Src RR Arb',
                '778 LUT · 7.5 BR',
                'L2 512b BRAM',
                { fill: '#FFFFFF', stroke: '#0D9488', title: '#0F172A', badgeBg: '#F1F5F9', badgeText: '#0F766E' }
              )}
              {renderModuleBox(
                'adp',
                'u_adp',
                'q_wdata BRAM',
                '803 LUT · 7.5 BR',
                'mem_ready FSM',
                { fill: '#EFF6FF', stroke: '#2563EB', title: '#1E3A8A', badgeBg: '#DBEAFE', badgeText: '#1D4ED8' }
              )}
              {renderModuleBox(
                'mem',
                `mem[${tid}]`,
                'fpga_mem',
                '256×512b BRAM',
                memRdActive ? 'MEM RD' : memWrActive ? 'MEM WR' : '580 LUT · 7.5B',
                { fill: '#F8FAFC', stroke: '#1D4ED8', title: '#1E3A8A', badgeBg: '#EFF6FF', badgeText: '#1D4ED8' }
              )}
            </g>
          );
        })}

        {/* ANIMATED FLIT TOKENS OVERLAY (travels inside tile micro-architecture AND across XY router links!) */}
        {packetVisuals.map((pv, idx) => {
          const { pkt, pos } = pv;
          const color = vcStrokeColor(pkt.vc);
          const rem = pkt.len > 1 ? Math.max(1, pkt.len - pkt.flitIndex + 1) : 1;
          const label =
            pkt.len === 1
              ? `${pkt.msg} [1F · ${pkt.vc}]`
              : `${pkt.msg} F${pkt.flitIndex}/${pkt.len} [rem=${rem}]`;
          const badgeW = Math.max(114, label.length * 6.2 + 14);
          // Offset badges cleanly outward when traversing N<->S links so they never collide with center VC key
          const inCenterVertZone = pos.y >= 365 && pos.y <= 472;
          const xOff = inCenterVertZone ? (pos.x < 640 ? -badgeW / 2 - 18 : badgeW / 2 + 18) : 0;
          const yOff = inCenterVertZone
            ? idx % 2 === 0
              ? -9
              : 10
            : (idx % 2 === 0 ? -26 : 18) + (pos.y < 140 ? 40 : 0);
          const bx = Math.max(10, Math.min(1270 - badgeW, pos.x + xOff - badgeW / 2));
          const by = Math.max(8, Math.min(760, pos.y + yOff));

          return (
            <g key={pkt.id} data-testid={`flit-token-${pkt.id}`}>
              <circle cx={pos.x} cy={pos.y} r="13" fill={color} fillOpacity="0.20" stroke={color} strokeWidth="2.2" />
              <circle cx={pos.x} cy={pos.y} r="5.5" fill={color} />
              <rect x={bx} y={by} width={badgeW} height="18" rx="4" fill="#0F172A" stroke={color} strokeWidth="1.2" />
              <text
                x={bx + badgeW / 2}
                y={by + 12.2}
                textAnchor="middle"
                fontSize="8.8"
                fontFamily="JetBrains Mono"
                fontWeight="700"
                fill="#FFFFFF"
              >
                {label}
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
};
