/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import { Download } from 'lucide-react';
import { HldBlocksView } from './components/HldBlocksView';
import { LldTracerView } from './components/LldTracerView';
import { SimulatorView } from './components/SimulatorView';
import { MemoryMapView } from './components/MemoryMapView';
import { RtlAuditView } from './components/RtlAuditView';
import { PRESET_SCENARIOS, run2x2Simulation } from './simulation/noc2x2';

type WorkbenchTab = 'architecture' | 'lld' | 'simulator' | 'memory' | 'rtl';

const NAV_TABS: { id: WorkbenchTab; label: string }[] = [
  { id: 'architecture', label: 'Architecture' },
  { id: 'lld', label: 'Pin-Level LLD' },
  { id: 'simulator', label: 'Simulator' },
  { id: 'memory', label: 'Memory & Flits' },
  { id: 'rtl', label: 'RTL & Audit' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkbenchTab>('architecture');
  const [selectedArtifactId, setSelectedArtifactId] = useState<string>('l1_mesi');

  const handleJumpToRtl = (id: string) => {
    setSelectedArtifactId(id);
    setActiveTab('rtl');
  };

  const exportVerifiedMatrixLog = () => {
    const sc = PRESET_SCENARIOS.zedboard_selftest;
    const sim = run2x2Simulation({ ops: sc.ops, btncHoldCycles: sc.btncHoldCycles });
    const blob = new Blob([sim.logs.combined], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'zedboard_2x2_selftest_matrix.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* 3-Zone Top Navigation Shell */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 md:h-14 md:flex-nowrap md:px-5 md:py-0">
          {/* Left: Identity */}
          <div className="flex shrink-0 items-center gap-2.5">
            <svg
              viewBox="0 0 28 28"
              className="h-7 w-7 shrink-0"
              aria-hidden="true"
            >
              <rect x="2" y="2" width="10" height="10" rx="2" fill="#0F766E" />
              <rect x="16" y="2" width="10" height="10" rx="2" fill="#0F766E" fillOpacity="0.35" stroke="#0F766E" strokeWidth="1.5" />
              <rect x="2" y="16" width="10" height="10" rx="2" fill="#0F766E" fillOpacity="0.35" stroke="#0F766E" strokeWidth="1.5" />
              <rect x="16" y="16" width="10" height="10" rx="2" fill="#0F766E" />
              <line x1="12" y1="7" x2="16" y2="7" stroke="#0F766E" strokeWidth="1.8" />
              <line x1="12" y1="21" x2="16" y2="21" stroke="#0F766E" strokeWidth="1.8" />
              <line x1="7" y1="12" x2="7" y2="16" stroke="#0F766E" strokeWidth="1.8" />
              <line x1="21" y1="12" x2="21" y2="16" stroke="#0F766E" strokeWidth="1.8" />
            </svg>
            <div className="flex items-baseline gap-2 whitespace-nowrap">
              <h1 className="font-display text-sm font-bold text-slate-900">
                ZedBoard 2x2 NoC
              </h1>
              <span className="hidden font-mono text-xs text-slate-500 xl:inline">
                XC7Z020 · 100 MHz
              </span>
            </div>
          </div>

          {/* Center: 5 Navigation Tabs */}
          <nav
            aria-label="Primary workbench sections"
            className="order-3 flex w-full items-center gap-1 overflow-x-auto border-t border-slate-100 pt-1.5 md:order-none md:w-auto md:border-t-0 md:pt-0"
          >
            {NAV_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`whitespace-nowrap shrink-0 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-teal-50 text-teal-800 border border-teal-600/40'
                      : 'text-slate-600 border border-transparent hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Right: Single Primary Action */}
          <button
            type="button"
            onClick={exportVerifiedMatrixLog}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded bg-teal-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-teal-800"
          >
            <Download className="h-3.5 w-3.5" />
            Export Matrix Log
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-5 py-6">
        {activeTab === 'architecture' && <HldBlocksView onJumpToRtl={handleJumpToRtl} />}
        {activeTab === 'lld' && <LldTracerView onJumpToRtl={handleJumpToRtl} />}
        {activeTab === 'simulator' && <SimulatorView />}
        {activeTab === 'memory' && <MemoryMapView />}
        {activeTab === 'rtl' && (
          <RtlAuditView
            selectedArtifactId={selectedArtifactId}
            onSelectArtifact={setSelectedArtifactId}
          />
        )}
      </main>

      {/* Subtle Hardware Build Note Footer */}
      <footer className="border-t border-slate-200 bg-white px-5 py-3 text-xs text-slate-500">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
          <span>
            Routed V4 XC7Z020: 47,870 LUTs (89.98%) · 23,696 FFs (0 Latches) · 122 BRAM36 (87.14%) · 1.030 W · fpga_top.bit
          </span>
          <span className="font-mono text-[11px] text-slate-600">
            Vivado flow: vivado -mode batch -source syn/fpga/vivado_synth.tcl
          </span>
        </div>
      </footer>
    </div>
  );
}
