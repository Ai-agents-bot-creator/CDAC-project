import React, { useState } from 'react';
import { buildFlitHeader, decodeAddress, type MsgType } from '../simulation/noc2x2';

const PRESET_ADDRS = [
  { label: 'Line A (Tile 0 Home)', hex: '00000040' },
  { label: 'Line B (Tile 0 Home)', hex: '00000080' },
  { label: 'Tile 1 Home (Set 0)', hex: '00000800' },
  { label: 'Tile 2 Home (Set 2)', hex: '00001280' },
  { label: 'Tile 3 Home (B2 Tag)', hex: '00003940' },
];

const FLIT_MESSAGES: MsgType[] = [
  'GETS',
  'GETM',
  'PUTS',
  'PUTM',
  'UNBLOCK',
  'INV',
  'INVACK',
  'DATA',
  'FWD_GETS',
  'FWD_GETM',
  'DATAFWD',
  'PUTACK',
];

const ZEDBOARD_PINS = [
  { port: 'clk_100mhz', pin: 'Y9', bank: 'Bank 13', iostd: 'LVCMOS33', dir: 'IN', role: '100 MHz GCLK Oscillator' },
  { port: 'reset_btn', pin: 'P16', bank: 'Bank 34', iostd: 'LVCMOS18', dir: 'IN', role: 'BTNC Push Button (ACTIVE-HIGH)' },
  { port: 'led[0]', pin: 'T22', bank: 'Bank 33', iostd: 'LVCMOS33', dir: 'OUT', role: 'LD0 — 1.49 Hz Heartbeat (hb_cnt[25])' },
  { port: 'led[1]', pin: 'T21', bank: 'Bank 33', iostd: 'LVCMOS33', dir: 'OUT', role: 'LD1 — On-Chip Coherence Self-Test PASS' },
  { port: 'led[2]', pin: 'U22', bank: 'Bank 33', iostd: 'LVCMOS33', dir: 'OUT', role: 'LD2 — Sticky Overflow / Framing FAULT' },
  { port: 'led[3]', pin: 'U21', bank: 'Bank 33', iostd: 'LVCMOS33', dir: 'OUT', role: 'LD3 — Legal 2x2 Build (~DMA_EN)' },
];

export const MemoryMapView: React.FC = () => {
  const [addrInput, setAddrInput] = useState<string>('00000040');
  const [msg, setMsg] = useState<MsgType>('DATA');
  const [srcTile, setSrcTile] = useState<number>(0);
  const [destTile, setDestTile] = useState<number>(3);
  const [weFlag, setWeFlag] = useState<boolean>(false);
  const [exclFlag, setExclFlag] = useState<boolean>(true);

  const parsed = Number.parseInt(addrInput.replace(/^0x/i, '') || '0', 16);
  const addrNum = Number.isNaN(parsed) ? 0 : parsed >>> 0;
  const decoded = decodeAddress(addrNum);
  const flit = buildFlitHeader({
    destTile,
    srcTile,
    msg,
    addr: addrNum,
    we: weFlag,
    excl: exclFlag,
  });

  return (
    <div className="space-y-6">
      {/* 1. 32-bit Address Map & Tag Slicing */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              32-Bit Coherence Address Decoder (2x2 Tile Geometry)
            </h2>
            <p className="text-xs text-slate-500">
              Non-contiguous L2 tag &#123;addr[31:13], addr[7:6]&#125; matches tile_pkg.sv and fpga_mem 256-line BRAM window.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {PRESET_ADDRS.map((p) => (
              <button
                key={p.hex}
                type="button"
                onClick={() => setAddrInput(p.hex)}
                className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <label className="block text-xs font-semibold text-slate-700" htmlFor="addr-hex-input">
              32-Bit Byte Address (Hex)
            </label>
            <div className="mt-1.5 flex items-center rounded border border-slate-300 bg-white px-3 py-2">
              <span className="font-mono text-xs text-slate-400">0x</span>
              <input
                id="addr-hex-input"
                type="text"
                value={addrInput}
                maxLength={10}
                onChange={(e) => setAddrInput(e.target.value.replace(/[^0-9a-fA-FxX]/g, ''))}
                className="ml-1 w-full font-mono text-sm font-semibold text-slate-900 focus:outline-none"
              />
            </div>
            <div className="mt-3 space-y-1.5 text-xs">
              <div className="flex justify-between border-b border-slate-100 py-1">
                <span className="text-slate-500">Aligned Line Address</span>
                <span className="font-mono font-semibold text-slate-900">{decoded.alignedHex}</span>
              </div>
              <div className="flex justify-between border-b border-slate-100 py-1">
                <span className="text-slate-500">Home Tile (XY Coord)</span>
                <span className="font-mono font-semibold text-teal-700">
                  Tile {decoded.homeTile} {decoded.homeCoord}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-slate-500">fpga_mem 256-line Window (&lt; 16 KB)</span>
                <span className={`font-mono font-semibold ${decoded.inFpgaWindow ? 'text-teal-700' : 'text-amber-700'}`}>
                  {decoded.inFpgaWindow ? 'Direct (No Alias)' : 'Wrapped Index'}
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-8">
            <div className="grid grid-cols-5 gap-2 text-center">
              {[
                { bits: '[31:13]', name: 'L1/Dir Upper Tag', val: decoded.tagHex, cls: 'bg-slate-50 border-slate-300 text-slate-900' },
                { bits: '[12:11]', name: 'HOME Tile ID', val: `Tile ${decoded.homeTile}`, cls: 'bg-teal-50 border-teal-400 text-teal-900' },
                { bits: '[10:8]', name: 'L2 Set Index', val: `Set ${decoded.l2Set} / 7`, cls: 'bg-blue-50 border-blue-300 text-blue-900' },
                { bits: '[7:6]', name: 'L1 Set Index', val: `Set ${decoded.l1Set} / 3`, cls: 'bg-amber-50 border-amber-300 text-amber-900' },
                { bits: '[5:0]', name: 'Byte Offset', val: `0x${decoded.offset.toString(16).toUpperCase().padStart(2, '0')}`, cls: 'bg-slate-50 border-slate-200 text-slate-700' },
              ].map((f) => (
                <div key={f.bits} className={`rounded border p-3 ${f.cls}`}>
                  <div className="font-mono text-[11px] font-semibold opacity-75">{f.bits}</div>
                  <div className="mt-1 text-xs font-semibold">{f.name}</div>
                  <div className="mt-2 font-mono text-sm font-bold tabular-nums">{f.val}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 2. 64-Bit Flit Layout Encoder */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="border-b border-slate-200 pb-3">
          <h2 className="text-base font-semibold text-slate-900">
            64-Bit NoC Flit Framing &amp; Virtual Channel Mapping
          </h2>
          <p className="text-xs text-slate-500">
            TAIL=1 only on 1-flit control packets; 9-flit cache-line transfers use LEN=9 with pure 64-bit payload body flits.
          </p>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-6">
          <div>
            <label className="block text-xs font-medium text-slate-600">Message</label>
            <select
              value={msg}
              onChange={(e) => setMsg(e.target.value as MsgType)}
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs"
            >
              {FLIT_MESSAGES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">SRC Tile</label>
            <select
              value={srcTile}
              onChange={(e) => setSrcTile(Number(e.target.value))}
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs"
            >
              {[0, 1, 2, 3].map((t) => (
                <option key={t} value={t}>
                  Tile {t}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600">DEST Tile</label>
            <select
              value={destTile}
              onChange={(e) => setDestTile(Number(e.target.value))}
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs"
            >
              {[0, 1, 2, 3].map((t) => (
                <option key={t} value={t}>
                  Tile {t}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-end gap-2 pb-1.5 text-xs font-medium text-slate-700">
            <input type="checkbox" checked={weFlag} onChange={(e) => setWeFlag(e.target.checked)} />
            HDR_WE (dirty)
          </label>
          <label className="flex items-end gap-2 pb-1.5 text-xs font-medium text-slate-700">
            <input type="checkbox" checked={exclFlag} onChange={(e) => setExclFlag(e.target.checked)} />
            HDR_EXCL
          </label>
          <div className="flex flex-col justify-end pb-1">
            <span className="text-[11px] text-slate-500">Assigned VC · Length</span>
            <span className="font-mono text-xs font-bold text-teal-700">
              {flit.vc} · {flit.len} flit{flit.len > 1 ? 's' : ''}
            </span>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <div className="grid min-w-[700px] grid-cols-10 gap-1.5 text-center font-mono text-[11px]">
            {[
              { bits: '63:56', name: 'DEST', val: String(flit.destTile) },
              { bits: '55:48', name: 'SRC', val: String(flit.srcTile) },
              { bits: '47:44', name: 'MSG', val: flit.msg },
              { bits: '43:42', name: 'VC', val: flit.vc.slice(0, 3) },
              { bits: '41', name: 'HEAD', val: '1' },
              { bits: '40', name: 'TAIL', val: flit.tail ? '1' : '0' },
              { bits: '39', name: 'WE', val: flit.we ? '1' : '0' },
              { bits: '38', name: 'EXCL', val: flit.excl ? '1' : '0' },
              { bits: '37:32', name: 'LEN', val: String(flit.len) },
              { bits: '31:0', name: 'ADDR', val: flit.addrHex },
            ].map((cell) => (
              <div key={cell.bits} className="rounded border border-slate-200 bg-slate-50 px-1.5 py-2">
                <div className="text-[10px] text-slate-400">[{cell.bits}]</div>
                <div className="font-semibold text-slate-700">{cell.name}</div>
                <div className="mt-1 font-bold text-slate-900">{cell.val}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-3 rounded border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700">
          Encoded 64-bit Header Word: <span className="font-bold text-slate-900">{flit.rawHex}</span>
        </div>
      </section>

      {/* 3. ZedBoard Physical Pinout Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3">
          <h2 className="text-base font-semibold text-slate-900">
            ZedBoard XC7Z020-CLG484-1 Verified Physical Constraints (zedboard_board.xdc)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-semibold">RTL Port</th>
                <th className="px-4 py-2.5 font-semibold">Package Pin</th>
                <th className="px-4 py-2.5 font-semibold">I/O Bank</th>
                <th className="px-4 py-2.5 font-semibold">IOSTANDARD</th>
                <th className="px-4 py-2.5 font-semibold">Dir</th>
                <th className="px-4 py-2.5 font-semibold">Hardware Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ZEDBOARD_PINS.map((row) => (
                <tr key={row.port} className="hover:bg-slate-50/80">
                  <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{row.port}</td>
                  <td className="px-4 py-2.5 font-mono font-bold text-teal-700">{row.pin}</td>
                  <td className="px-4 py-2.5 text-slate-600">{row.bank}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-700">{row.iostd}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-600">{row.dir}</td>
                  <td className="px-4 py-2.5 text-slate-700">{row.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
