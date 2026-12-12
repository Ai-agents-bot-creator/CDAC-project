import React from 'react';
import { Code2 } from 'lucide-react';
import { V4_BLOCK_SPECS, type V4BlockSpec } from '../data/projectArtifacts';

interface TileInspectContext {
  tileId: number;
  coord: string;
  l1State: string;
  dirState: string;
  portMask: string;
}

interface BlockInspectorPanelProps {
  blockId: string;
  onJumpToRtl?: (artifactId: string) => void;
  titlePrefix?: string;
  tileContext?: TileInspectContext;
}

export const BlockInspectorPanel: React.FC<BlockInspectorPanelProps> = ({
  blockId,
  onJumpToRtl,
  titlePrefix = 'Block Inspector',
  tileContext,
}) => {
  const spec: V4BlockSpec = V4_BLOCK_SPECS[blockId] ?? V4_BLOCK_SPECS.router;

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-teal-700">
            {titlePrefix}{tileContext ? ` · Tile ${tileContext.tileId} ${tileContext.coord}` : ''}
          </div>
          <h3 className="mt-0.5 text-sm font-semibold text-slate-900">{spec.name}</h3>
          <div className="mt-0.5 font-mono text-[11px] text-slate-500">
            {spec.rtlFile} · {spec.vivadoInstance}
          </div>
        </div>
        {onJumpToRtl && (
          <button
            type="button"
            onClick={() => onJumpToRtl(spec.artifactId)}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            <Code2 className="h-3.5 w-3.5 text-teal-700" />
            Source RTL
          </button>
        )}
      </div>

      {tileContext && (
        <div className="mt-3 grid grid-cols-3 divide-x divide-slate-200 border border-slate-200 bg-teal-50/50 text-xs">
          <div className="px-2.5 py-1.5">
            <div className="text-[10px] font-medium text-slate-500">Live Tile L1</div>
            <div className="font-mono text-[11px] font-semibold text-teal-800">{tileContext.l1State}</div>
          </div>
          <div className="px-2.5 py-1.5">
            <div className="text-[10px] font-medium text-slate-500">Live Tile Dir</div>
            <div className="font-mono text-[11px] font-semibold text-teal-800">{tileContext.dirState.replace('DIR_', '')}</div>
          </div>
          <div className="px-2.5 py-1.5">
            <div className="text-[10px] font-medium text-slate-500">Router PORT_MASK</div>
            <div className="font-mono text-[11px] font-semibold text-slate-900">{tileContext.portMask}</div>
          </div>
        </div>
      )}

      {tileContext && (blockId === 'l1_mesi' || blockId === 'core_proc') && tileContext.tileId > 0 && (
        <div className="mt-2.5 rounded border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] leading-relaxed text-amber-950">
          <strong>fpga_top vs tb_mesh_2x2 Note:</strong> In hardware <code className="font-mono">fpga_top</code>, <code className="font-mono">g_core[{tileContext.tileId}]</code> has <code className="font-mono">SELF_TEST=0</code> and <code className="font-mono">ext_req_valid=0</code>, so Vivado keeps the snoop/response L1 path (<code className="font-mono">321–327 LUTs</code>) and prunes only the unused CPU injection arrays—while <code className="font-mono">u_router</code>, <code className="font-mono">u_dir</code>, <code className="font-mono">u_l2</code>, <code className="font-mono">u_adp</code>, and <code className="font-mono">mem[{tileContext.tileId}]</code> remain 100% present. In <code className="font-mono">tb_mesh_2x2</code>, all 4 tiles are actively driven.
        </div>
      )}

      {/* Post-Route Silicon Metrics (clean hairline grid, no nested rounded card shells) */}
      <div className="mt-3 grid grid-cols-2 divide-x divide-y divide-slate-200 border border-slate-200 bg-slate-50/70 text-xs">
        <div className="p-2">
          <div className="text-[10px] font-medium text-slate-500">Post-Route LUTs</div>
          <div className="mt-0.5 font-mono text-[11px] font-semibold text-slate-900 tabular-nums">
            {spec.luts}
          </div>
        </div>
        <div className="p-2">
          <div className="text-[10px] font-medium text-slate-500">Flip-Flops</div>
          <div className="mt-0.5 font-mono text-[11px] font-semibold text-slate-900 tabular-nums">
            {spec.ffs}
          </div>
        </div>
        <div className="p-2">
          <div className="text-[10px] font-medium text-slate-500">Block RAM Primitives</div>
          <div className="mt-0.5 font-mono text-[11px] font-semibold text-teal-800 tabular-nums">
            {spec.bram}
          </div>
        </div>
        <div className="p-2">
          <div className="text-[10px] font-medium text-slate-500">Dynamic Power</div>
          <div className="mt-0.5 font-mono text-[11px] font-semibold text-slate-900 tabular-nums">
            {spec.powerW}
          </div>
        </div>
      </div>

      <div className="mt-3 space-y-3 text-xs">
        <div>
          <div className="font-semibold text-slate-700">Architectural Role</div>
          <p className="mt-1 leading-relaxed text-slate-600">{spec.role}</p>
        </div>

        <div>
          <div className="font-semibold text-slate-700">Internal Sub-Blocks &amp; Stages</div>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-600">
            {spec.subBlocks.map((sb) => (
              <li key={sb}>{sb}</li>
            ))}
          </ul>
        </div>

        <div>
          <div className="font-semibold text-slate-700">Key Pin-Level Interfaces</div>
          <ul className="mt-1 space-y-1 font-mono text-[10.5px] text-slate-700">
            {spec.ports.map((p) => (
              <li key={p} className="border-b border-slate-100 pb-1 last:border-b-0">
                {p}
              </li>
            ))}
          </ul>
        </div>

        <div>
          <div className="font-semibold text-slate-700">V0 → V4 Optimizations Applied</div>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-teal-900">
            {spec.optimizations.map((opt) => (
              <li key={opt}>{opt}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};
