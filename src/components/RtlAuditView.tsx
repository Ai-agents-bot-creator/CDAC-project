import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, Search } from 'lucide-react';
import {
  BUG_FIX_ITEMS,
  PROJECT_ARTIFACTS,
  RESOURCE_COMPARISON,
  VIVADO_LOG_AUDITS,
  type ArtifactCategory,
} from '../data/projectArtifacts';

const CATEGORIES: ('All' | ArtifactCategory)[] = [
  'All',
  'RTL',
  'Single-Tile (1x1)',
  'FPGA / XDC',
  'Formal SVA',
  'Testbench & Audit',
  'Reports',
];

export const RtlAuditView: React.FC<{
  selectedArtifactId?: string;
  onSelectArtifact?: (id: string) => void;
}> = ({ selectedArtifactId, onSelectArtifact }) => {
  const [category, setCategory] = useState<'All' | ArtifactCategory>('All');
  const [query, setQuery] = useState<string>('');
  const [activeId, setActiveId] = useState<string>(selectedArtifactId || 'l1_mesi');
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    if (selectedArtifactId) {
      setCategory('All');
      setActiveId(selectedArtifactId);
    }
  }, [selectedArtifactId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return PROJECT_ARTIFACTS.filter((a) => {
      if (category !== 'All' && a.category !== category) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.path.toLowerCase().includes(q) ||
        a.highlight.toLowerCase().includes(q)
      );
    });
  }, [category, query]);

  const activeArtifact =
    PROJECT_ARTIFACTS.find((a) => a.id === activeId) ?? filtered[0] ?? PROJECT_ARTIFACTS[0];

  const handleSelect = (id: string) => {
    setActiveId(id);
    onSelectArtifact?.(id);
  };

  const handleCopy = async () => {
    if (!activeArtifact) return;
    try {
      await navigator.clipboard.writeText(activeArtifact.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable in headless browser
    }
  };

  const handleDownload = () => {
    if (!activeArtifact) return;
    const blob = new Blob([activeArtifact.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeArtifact.path.split('/').pop() || `${activeArtifact.id}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const lines = useMemo(() => activeArtifact.content.split('\n'), [activeArtifact]);

  return (
    <div className="space-y-6">
      {/* 0. Verified Tool Execution Summary */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Tool Verification Matrix (Vivado 2024.2 Post-Route Bitstream &amp; Formal/Lint Checks)
            </h2>
            <p className="text-xs text-slate-500">
              47,870 / 53,200 Slice LUTs (89.98%) · 23,696 FFs (0 Latches) · 122 / 140 BRAM36 (87.14%) · fpga_top.bit built cleanly
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/optimization_journey/index.html"
              target="_blank"
              rel="noopener noreferrer"
              className="whitespace-nowrap shrink-0 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Optimization Journey HTML
            </a>
            <button
              type="button"
              onClick={() => handleSelect('opt_journey')}
              className="whitespace-nowrap shrink-0 rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Journey (.md)
            </button>
            <button
              type="button"
              onClick={() => handleSelect('verify_outputs')}
              className="whitespace-nowrap shrink-0 rounded border border-teal-600 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
            >
              View Raw Tool Logs
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-3">
          {[
            {
              tool: 'YoWASP-Yosys 0.70 (WASM)',
              status: 'PASS (2x2 & 1x1)',
              detail: '2x2 BRAM (120/140 BRAM36 eq.), intra_tile_mux -99.1% CARRY4; 1x1 single_tile_top: 30,521 cells, 0 latches, 30 BRAM36 (21.4%)',
            },
            {
              tool: 'Microsoft Z3 (WASM SMT2)',
              status: 'PROVED (UNSAT + Cover)',
              detail: 'home_decode 64b exhaustive unsat; reset_sync BMC k=0..12 & 4-ind unsat; core_proc BMC k=0..16, 4-ind & cover k=18',
            },
            {
              tool: 'sv_audit.py & tsx --test',
              status: 'PASS (0 issues · 12/12)',
              detail: '16 2x2 RTL + 16 single_tile RTL + ZedBoard XDCs verified; TS golden model 12/12 PASS + 60-random + FAIL traps passing',
            },
            {
              tool: 'Vivado 2024.2 Post-Route',
              status: 'PASS (fpga_top.bit)',
              detail: '47,870 LUTs (89.98%), 23,696 FFs, 122 BRAM36 (87.14%), WHS +0.029ns (MET), 1.030W, 0 DRC errors; 50 MHz safe (led[2] OBUF skew)',
            },
            {
              tool: 'Vivado XSIM & Synthesis',
              status: 'READY (2x2 & 1x1)',
              detail: 'Per-line 60-random tb_mesh_2x2 + tb_fpga_top + standalone single_tile/syn/fpga/vivado_synth.tcl ready',
            },
            {
              tool: 'SymbiYosys, Icarus & cocotb',
              status: 'READY (Offline Script)',
              detail: 'Multi-seed random (101/202/303) + fault-injection TBs for both 2x2 and single_tile/ targets',
            },
          ].map((v) => (
            <div key={v.tool} className="p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                <span className="text-xs font-semibold text-slate-900">{v.tool}</span>
                <span className="whitespace-nowrap font-mono text-[11px] font-semibold text-teal-700">{v.status}</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{v.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 0.5 Uploaded Vivado 2024.2 Log Audit & Honest Ratings */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {VIVADO_LOG_AUDITS.map((log) => (
          <div key={log.logFile} className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
              <h3 className="font-mono text-xs font-bold text-slate-900">{log.logFile}</h3>
              <span
                className={`rounded px-2.5 py-0.5 font-mono text-xs font-bold ${
                  log.tone === 'rose'
                    ? 'border border-rose-300 bg-rose-50 text-rose-800'
                    : log.tone === 'teal'
                      ? 'border border-teal-300 bg-teal-50 text-teal-800'
                      : 'border border-amber-300 bg-amber-50 text-amber-800'
                }`}
              >
                Audit Rating: {log.score}
              </span>
            </div>
            <p className="mt-2.5 text-xs font-medium text-slate-700">{log.summary}</p>
            <ul className="mt-2 space-y-1 text-xs text-slate-600 list-disc pl-4">
              {log.findings.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
            <div className="mt-3 rounded border border-teal-200 bg-teal-50/70 px-3 py-2 text-xs text-teal-950">
              <strong>Fixes Applied:</strong> {log.resolution}
            </div>
          </div>
        ))}
      </section>

      {/* 1. XC7Z020 Before vs. After vs. Single-Tile Resource Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              XC7Z020 Silicon Budget: V1 Baseline Pre-Opt vs. V4 Post-Route (Routed) vs. Standalone 1x1
            </h2>
            <p className="text-xs text-slate-500">
              8x4 Tree-PLRU dir_ctrl + BRAM rxq_data + PORT_MASK corner pruning fit 2x2 cleanly inside ZedBoard (47,870 LUTs / 89.98%, fpga_top.bit built).
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-teal-700">
            Target: xc7z020clg484-1 (impl_1 Routed)
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold">FPGA Resource</th>
                <th className="px-4 py-2.5 font-semibold">ZedBoard Limit</th>
                <th className="px-4 py-2.5 font-semibold">V1 Baseline (Pre-Opt)</th>
                <th className="px-4 py-2.5 font-semibold">V4 Post-Route (Vivado Routed)</th>
                <th className="px-4 py-2.5 font-semibold">Standalone 1x1 (/single_tile/)</th>
                <th className="px-4 py-2.5 font-semibold">Engineering Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {RESOURCE_COMPARISON.map((r) => {
                const pctAfter = ((r.after / r.limit) * 100).toFixed(1);
                const pctBefore = ((r.before / r.limit) * 100).toFixed(1);
                const pctSingle = ((r.singleTile / r.limit) * 100).toFixed(1);
                return (
                  <tr key={r.metric} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{r.metric}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600 tabular-nums">
                      {r.limit.toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-rose-700 tabular-nums">
                      {r.before.toLocaleString()} ({pctBefore}%)
                    </td>
                    <td className="px-4 py-2.5 font-mono font-bold text-teal-700 tabular-nums">
                      {r.after.toLocaleString()} ({pctAfter}%)
                    </td>
                    <td className="px-4 py-2.5 font-mono font-bold text-blue-700 tabular-nums">
                      {r.singleTile.toLocaleString()} ({pctSingle}%)
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{r.note}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. Existing vs Proposed Hardware & XDC Bug Fixes */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3">
          <h2 className="text-base font-semibold text-slate-900">
            Verified Hardware, Protocol &amp; Constraints Fixes
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Module / File</th>
                <th className="px-4 py-2.5 font-semibold">Original Defect</th>
                <th className="px-4 py-2.5 font-semibold">Corrected Implementation</th>
                <th className="px-4 py-2.5 font-semibold">Hardware Impact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {BUG_FIX_ITEMS.map((item) => (
                <tr key={item.module} className="align-top hover:bg-slate-50/70">
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono font-semibold text-slate-900">
                    {item.module}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">{item.defect}</td>
                  <td className="px-4 py-2.5 text-slate-800">{item.fix}</td>
                  <td className="px-4 py-2.5 font-medium text-teal-800">{item.impact}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3. Full RTL / XDC / Formal / TB Source Browser */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className={`whitespace-nowrap rounded border px-2.5 py-1 text-xs font-medium ${
                  category === c
                    ? 'border-teal-600 bg-teal-50 text-teal-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              aria-label="Filter source deliverables"
              placeholder="Search RTL, XDC, formal..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full rounded border border-slate-300 bg-white py-1.5 pl-8 pr-2.5 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* Deliverable List */}
          <div className="max-h-[540px] overflow-y-auto divide-y divide-slate-100 lg:col-span-4">
            {filtered.map((art) => {
              const isSel = art.id === activeArtifact?.id;
              return (
                <button
                  key={art.id}
                  type="button"
                  onClick={() => handleSelect(art.id)}
                  className={`flex w-full flex-col items-start gap-1 px-4 py-2.5 text-left transition-colors ${
                    isSel ? 'bg-teal-50/80' : 'bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className={`text-xs font-semibold ${isSel ? 'text-teal-900' : 'text-slate-900'}`}>
                      {art.title}
                    </span>
                    <span className="font-mono text-[10.5px] text-slate-500 tabular-nums">
                      {art.lines}L
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-teal-700">{art.path}</div>
                  <div className="text-[11px] text-slate-600">{art.highlight}</div>
                </button>
              );
            })}
            {filtered.length === 0 && (
              <div className="p-4 text-center text-xs text-slate-500">
                No files matched your filter.
              </div>
            )}
          </div>

          {/* Monospace File Viewer */}
          <div className="flex flex-col lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
              <div>
                <div className="font-mono text-xs font-bold text-slate-900">{activeArtifact.path}</div>
                <div className="text-[11px] text-slate-600">{activeArtifact.highlight}</div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-teal-700" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy Code'}
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </button>
              </div>
            </div>

            <div className="max-h-[485px] overflow-auto bg-slate-950 p-3 font-mono text-[11.5px] leading-relaxed text-slate-100">
              <table className="w-full border-collapse">
                <tbody>
                  {lines.map((line, i) => (
                    <tr key={i} className="hover:bg-slate-900/70">
                      <td className="w-10 select-none pr-3 text-right text-slate-500 tabular-nums">
                        {i + 1}
                      </td>
                      <td className="whitespace-pre text-slate-100">{line}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
