import React, { useEffect, useMemo, useState } from 'react';
import { Info, OctagonX, Search, X } from 'lucide-react';
import { FileItem, WindowState } from '../../types/os';

interface SystemMonitorProps {
  windows: WindowState[];
  files: FileItem[];
  bootTime: number;
  onKillWindow: (windowId: string) => void;
}

type MonitorTab = 'CPU' | 'Memory' | 'Energy' | 'Disk' | 'Network';

interface ProcessRow {
  pid: number;
  name: string;
  user: string;
  cpu: number;
  memMB: number;
  threads: number;
  energy: number;
  diskMB: number;
  networkKB: number;
  windowId?: string;
  system?: boolean;
}

type SortKey = 'name' | 'cpu' | 'memMB' | 'threads' | 'pid' | 'energy';

function readHeapMB(): { used: number; total: number } | null {
  const perf = performance as Performance & {
    memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
  };
  if (perf.memory) {
    return {
      used: Math.round(perf.memory.usedJSHeapSize / (1024 * 1024)),
      total: Math.round(perf.memory.jsHeapSizeLimit / (1024 * 1024)),
    };
  }
  return null;
}

export const SystemMonitorApp: React.FC<SystemMonitorProps> = ({
  windows,
  files,
  bootTime,
  onKillWindow,
}) => {
  const [tab, setTab] = useState<MonitorTab>('CPU');
  const [query, setQuery] = useState('');
  const [selectedPid, setSelectedPid] = useState<number | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>('cpu');
  const [sortDesc, setSortDesc] = useState(true);
  const [inspectProc, setInspectProc] = useState<ProcessRow | null>(null);
  const [confirmKill, setConfirmKill] = useState<ProcessRow | null>(null);

  const [tick, setTick] = useState(0);
  const [cpuSeries, setCpuSeries] = useState<number[]>(() => Array.from({ length: 40 }, () => 14));
  const [sysSeries, setSysSeries] = useState<number[]>(() => Array.from({ length: 40 }, () => 5));
  const [memSeries, setMemSeries] = useState<number[]>(() => Array.from({ length: 40 }, () => 42));
  const [netSeries, setNetSeries] = useState<number[]>(() => Array.from({ length: 40 }, () => 8));

  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 8 : 8;
  const deviceRAMGB =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory || 8
      : 8;
  const heap = readHeapMB();
  const storageKB = useMemo(() => {
    try {
      return Math.max(
        1,
        Math.round(
          Object.keys(localStorage).reduce(
            (sum, k) => sum + (localStorage.getItem(k)?.length || 0),
            0
          ) / 1024
        )
      );
    } catch {
      return 12;
    }
  }, [files.length, tick]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setTick((t) => t + 1);
      const loadFactor = Math.min(85, 8 + windows.length * 4.5 + Math.random() * 8);
      const sysFactor = Math.min(35, 3 + windows.length * 1.1 + Math.random() * 3.5);
      const realHeap = readHeapMB();
      const memPct = realHeap
        ? Math.min(92, Math.max(20, (realHeap.used / Math.max(128, realHeap.total * 0.15)) * 45 + windows.length * 3))
        : Math.min(88, 36 + windows.length * 4 + Math.random() * 4);
      const netVal = Math.max(2, Math.round(4 + Math.random() * (windows.some((w) => w.appId === 'safari') ? 48 : 12)));

      setCpuSeries((prev) => [...prev.slice(1), loadFactor]);
      setSysSeries((prev) => [...prev.slice(1), sysFactor]);
      setMemSeries((prev) => [...prev.slice(1), memPct]);
      setNetSeries((prev) => [...prev.slice(1), netVal]);
    }, 1200);
    return () => window.clearInterval(id);
  }, [windows]);

  const processes = useMemo<ProcessRow[]>(() => {
    const j = (base: number, spread: number) =>
      Math.max(0.1, Number((base + Math.sin(tick * 0.9 + base) * spread + (Math.random() - 0.5) * spread).toFixed(1)));

    const base: ProcessRow[] = [
      { pid: 0, name: 'kernel_task', user: 'root', cpu: j(2.4, 0.9), memMB: 512, threads: 142, energy: 4.1, diskMB: 18.4, networkKB: 0, system: true },
      { pid: 92, name: 'WindowServer', user: '_windowserver', cpu: j(4.8 + windows.length * 0.6, 1.4), memMB: 196 + windows.length * 14, threads: 14, energy: 8.4, diskMB: 0.4, networkKB: 0, system: true },
      { pid: 148, name: 'Dock', user: 'catalina-user', cpu: j(0.6, 0.3), memMB: 62, threads: 5, energy: 0.9, diskMB: 0.1, networkKB: 0, system: true },
      { pid: 162, name: 'SystemUIServer', user: 'catalina-user', cpu: j(0.5, 0.2), memMB: 44, threads: 4, energy: 0.5, diskMB: 0, networkKB: 2.1, system: true },
      { pid: 194, name: 'Finder', user: 'catalina-user', cpu: j(1.1, 0.4), memMB: 98 + files.length * 2, threads: 7, energy: 1.2, diskMB: 4.2, networkKB: 0, system: true },
    ];

    windows.forEach((w, idx) => {
      const isSafari = w.appId === 'safari';
      const isMonitor = w.appId === 'monitor';
      const isTerm = w.appId === 'terminal';
      base.push({
        pid: 310 + idx * 17,
        name: w.title,
        user: 'catalina-user',
        cpu: j(isSafari ? 6.2 : isMonitor ? 3.1 : isTerm ? 1.4 : 1.8, isSafari ? 2.2 : 0.6),
        memMB: Math.round((isSafari ? 268 : isMonitor ? 112 : isTerm ? 64 : 118) + (heap ? heap.used * 0.12 : 0)),
        threads: isSafari ? 22 : isTerm ? 6 : 11,
        energy: j(isSafari ? 11.4 : isMonitor ? 4.2 : 1.8, 0.8),
        diskMB: isSafari ? 22.1 : isTerm ? 3.4 : 5.6,
        networkKB: isSafari ? Math.round(18 + Math.random() * 64) : 0,
        windowId: w.id,
      });
    });

    const q = query.trim().toLowerCase();
    return base
      .filter((p) => !q || p.name.toLowerCase().includes(q) || p.user.toLowerCase().includes(q))
      .sort((a, b) => {
        const av = a[sortKey];
        const bv = b[sortKey];
        if (typeof av === 'string' && typeof bv === 'string') {
          return sortDesc ? bv.localeCompare(av) : av.localeCompare(bv);
        }
        return sortDesc ? (bv as number) - (av as number) : (av as number) - (bv as number);
      });
  }, [windows, files.length, query, sortKey, sortDesc, tick, heap]);

  const selectedProc = processes.find((p) => p.pid === selectedPid) || null;
  const totalUserCPU = cpuSeries[cpuSeries.length - 1];
  const totalSysCPU = sysSeries[sysSeries.length - 1];
  const memPct = memSeries[memSeries.length - 1];

  const uptimeSec = Math.floor((Date.now() - bootTime) / 1000);
  const uptimeStr = `${Math.floor(uptimeSec / 60)}m ${uptimeSec % 60}s`;

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDesc((d) => !d);
    else {
      setSortKey(key);
      setSortDesc(key !== 'name');
    }
  };

  const renderGraph = (values: number[], color: string, secondary?: number[], secColor?: string) => {
    const w = 260;
    const h = 58;
    const toPath = (arr: number[]) =>
      arr
        .map((v, i) => {
          const x = (i / (arr.length - 1)) * w;
          const y = h - Math.min(100, Math.max(0, v)) * (h / 100);
          return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');
    const area = `${toPath(values)} L${w},${h} L0,${h} Z`;
    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[58px] bg-[#16181c] rounded border border-white/10" preserveAspectRatio="none">
        <path d={area} fill={color} fillOpacity="0.28" />
        <path d={toPath(values)} fill="none" stroke={color} strokeWidth="1.5" />
        {secondary && secColor && (
          <>
            <path d={`${toPath(secondary)} L${w},${h} L0,${h} Z`} fill={secColor} fillOpacity="0.25" />
            <path d={toPath(secondary)} fill="none" stroke={secColor} strokeWidth="1.5" />
          </>
        )}
      </svg>
    );
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-white dark:bg-[#1e1e20] text-neutral-900 dark:text-neutral-100 text-[12.5px]">
      {/* Authentic Catalina Activity Monitor Toolbar */}
      <div className="h-[44px] shrink-0 px-3 border-b border-black/10 dark:border-white/10 bg-[#ececee] dark:bg-[#2c2c2f] flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!selectedProc || selectedProc.system}
            title={selectedProc?.system ? 'System process cannot be quit' : 'Quit Process'}
            onClick={() => selectedProc && setConfirmKill(selectedProc)}
            className="p-1.5 rounded-[5px] border border-black/15 dark:border-white/15 bg-white dark:bg-neutral-700 disabled:opacity-35 hover:bg-neutral-100"
          >
            <OctagonX className="w-3.5 h-3.5 text-neutral-700 dark:text-neutral-200" />
          </button>
          <button
            type="button"
            disabled={!selectedProc}
            title="Inspect Process"
            onClick={() => selectedProc && setInspectProc(selectedProc)}
            className="p-1.5 rounded-[5px] border border-black/15 dark:border-white/15 bg-white dark:bg-neutral-700 disabled:opacity-35 hover:bg-neutral-100"
          >
            <Info className="w-3.5 h-3.5 text-neutral-700 dark:text-neutral-200" />
          </button>
        </div>

        {/* Segmented tabs */}
        <div className="flex items-center bg-black/10 dark:bg-white/10 p-0.5 rounded-[6px] text-[12px] font-medium">
          {(['CPU', 'Memory', 'Energy', 'Disk', 'Network'] as MonitorTab[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`px-3 py-1 rounded-[5px] transition-colors ${
                tab === t
                  ? 'bg-white dark:bg-neutral-600 text-neutral-900 dark:text-white shadow-sm'
                  : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-900'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="flex items-center gap-1.5 bg-white dark:bg-neutral-700 border border-black/15 dark:border-white/15 rounded-[5px] px-2 h-6 w-40">
          <Search className="w-3 h-3 text-neutral-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            className="flex-1 min-w-0 bg-transparent text-[11.5px] outline-none"
          />
        </div>
      </div>

      {/* Process table */}
      <div className="flex-1 overflow-auto mac-scrollbar">
        <table className="w-full border-collapse text-left text-[12px]">
          <thead className="sticky top-0 bg-[#f6f6f7] dark:bg-[#252528] border-b border-black/10 dark:border-white/10 text-neutral-600 dark:text-neutral-300">
            <tr>
              <th onClick={() => toggleSort('name')} className="py-1.5 px-3 font-medium cursor-pointer hover:bg-black/5">
                Process Name {sortKey === 'name' ? (sortDesc ? '▾' : '▴') : ''}
              </th>
              <th onClick={() => toggleSort('cpu')} className="py-1.5 px-3 font-medium text-right cursor-pointer hover:bg-black/5">
                % CPU {sortKey === 'cpu' ? (sortDesc ? '▾' : '▴') : ''}
              </th>
              <th onClick={() => toggleSort('memMB')} className="py-1.5 px-3 font-medium text-right cursor-pointer hover:bg-black/5">
                Memory {sortKey === 'memMB' ? (sortDesc ? '▾' : '▴') : ''}
              </th>
              <th onClick={() => toggleSort('energy')} className="py-1.5 px-3 font-medium text-right cursor-pointer hover:bg-black/5">
                Energy {sortKey === 'energy' ? (sortDesc ? '▾' : '▴') : ''}
              </th>
              <th onClick={() => toggleSort('threads')} className="py-1.5 px-3 font-medium text-right cursor-pointer hover:bg-black/5">
                Threads {sortKey === 'threads' ? (sortDesc ? '▾' : '▴') : ''}
              </th>
              <th onClick={() => toggleSort('pid')} className="py-1.5 px-3 font-medium text-right cursor-pointer hover:bg-black/5">
                PID {sortKey === 'pid' ? (sortDesc ? '▾' : '▴') : ''}
              </th>
              <th className="py-1.5 px-3 font-medium">User</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/5 dark:divide-white/5">
            {processes.map((p) => {
              const selected = p.pid === selectedPid;
              return (
                <tr
                  key={p.pid}
                  onClick={() => setSelectedPid(p.pid)}
                  onDoubleClick={() => setInspectProc(p)}
                  className={`cursor-default ${
                    selected
                      ? 'bg-[var(--mac-accent)] text-white'
                      : 'odd:bg-white even:bg-[#f8f8fa] dark:odd:bg-[#1e1e20] dark:even:bg-[#232326] hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  <td className="py-1.5 px-3 font-medium">{p.name}</td>
                  <td className="py-1.5 px-3 text-right tabular-nums">{p.cpu.toFixed(1)}</td>
                  <td className="py-1.5 px-3 text-right tabular-nums">{p.memMB} MB</td>
                  <td className="py-1.5 px-3 text-right tabular-nums">{p.energy.toFixed(1)}</td>
                  <td className="py-1.5 px-3 text-right tabular-nums">{p.threads}</td>
                  <td className="py-1.5 px-3 text-right tabular-nums">{p.pid}</td>
                  <td className="py-1.5 px-3 opacity-80">{p.user}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Live bottom telemetry panel */}
      <div className="shrink-0 border-t border-black/15 dark:border-white/15 bg-[#ececee] dark:bg-[#27272a] p-3 grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
        <div className="space-y-1 text-[11.5px]">
          <div className="flex justify-between">
            <span className="text-red-600 dark:text-red-400 font-medium">System:</span>
            <span className="tabular-nums font-semibold">{totalSysCPU.toFixed(1)}%</span>
          </div>
          <div className="flex justify-between">
            <span className="text-sky-600 dark:text-sky-400 font-medium">User:</span>
            <span className="tabular-nums font-semibold">{totalUserCPU.toFixed(1)}%</span>
          </div>
          <div className="flex justify-between">
            <span className="text-neutral-500">Idle:</span>
            <span className="tabular-nums font-semibold">{Math.max(0, 100 - totalUserCPU - totalSysCPU).toFixed(1)}%</span>
          </div>
        </div>

        <div className="space-y-1">
          <div className="text-[10.5px] font-semibold text-neutral-500 text-center">
            {tab === 'CPU' && `CPU LOAD (${cores} cores)`}
            {tab === 'Memory' && `MEMORY PRESSURE (${deviceRAMGB} GB Physical)`}
            {tab === 'Energy' && 'ENERGY IMPACT'}
            {tab === 'Disk' && `STORAGE (${storageKB} KB localStorage used)`}
            {tab === 'Network' && 'NETWORK THROUGHPUT'}
          </div>
          {tab === 'CPU' && renderGraph(cpuSeries, '#38bdf8', sysSeries, '#f87171')}
          {tab === 'Memory' && renderGraph(memSeries, '#4ade80')}
          {tab === 'Energy' && renderGraph(cpuSeries.map((v) => v * 0.8), '#facc15')}
          {tab === 'Disk' && renderGraph(sysSeries.map((v) => v * 1.4), '#a78bfa')}
          {tab === 'Network' && renderGraph(netSeries, '#38bdf8')}
        </div>

        <div className="space-y-1 text-[11.5px]">
          <div className="flex justify-between">
            <span className="text-neutral-500">Processes:</span>
            <span className="tabular-nums font-semibold">{processes.length}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-neutral-500">Open Windows:</span>
            <span className="tabular-nums font-semibold">{windows.length}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-neutral-500">JS Heap / Uptime:</span>
            <span className="tabular-nums font-semibold">
              {heap ? `${heap.used} MB` : `${Math.round(memPct)}%`} · {uptimeStr}
            </span>
          </div>
        </div>
      </div>

      {/* Inspect modal */}
      {inspectProc && (
        <div onClick={() => setInspectProc(null)} className="fixed inset-0 z-[995] bg-black/25 flex items-center justify-center p-6">
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-[340px] rounded-xl bg-[#f5f5f7] dark:bg-[#2a2a2d] mac-window-shadow p-4 space-y-3 text-[12px]"
          >
            <div className="flex items-center justify-between border-b border-black/10 dark:border-white/10 pb-2">
              <span className="font-semibold text-[13px]">{inspectProc.name} ({inspectProc.pid})</span>
              <button type="button" onClick={() => setInspectProc(null)}>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-[110px_1fr] gap-y-1.5">
              <span className="text-neutral-500">Parent Process</span>
              <span>launchd (1)</span>
              <span className="text-neutral-500">User</span>
              <span>{inspectProc.user}</span>
              <span className="text-neutral-500">% CPU</span>
              <span className="tabular-nums">{inspectProc.cpu.toFixed(1)}%</span>
              <span className="text-neutral-500">Memory</span>
              <span className="tabular-nums">{inspectProc.memMB} MB</span>
              <span className="text-neutral-500">Threads</span>
              <span className="tabular-nums">{inspectProc.threads}</span>
              <span className="text-neutral-500">Architecture</span>
              <span>x86_64 (Intel)</span>
            </div>
            <div className="pt-2 flex justify-end gap-2">
              {!inspectProc.system && (
                <button
                  type="button"
                  onClick={() => {
                    const target = inspectProc;
                    setInspectProc(null);
                    setConfirmKill(target);
                  }}
                  className="px-3 py-1 rounded bg-red-500 text-white font-medium"
                >
                  Force Quit
                </button>
              )}
              <button
                type="button"
                onClick={() => setInspectProc(null)}
                className="px-3 py-1 rounded bg-black/10 dark:bg-white/10"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Force Quit modal */}
      {confirmKill && (
        <div onClick={() => setConfirmKill(null)} className="fixed inset-0 z-[996] bg-black/30 flex items-center justify-center p-6">
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-[340px] rounded-xl bg-white dark:bg-[#2c2c2f] mac-window-shadow p-5 space-y-4 text-center"
          >
            <div className="text-[14px] font-semibold">Are you sure you want to quit &ldquo;{confirmKill.name}&rdquo;?</div>
            <div className="text-[12px] text-neutral-500">This will immediately close the active window.</div>
            <div className="flex justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmKill(null)}
                className="px-4 py-1.5 rounded-md border border-black/15 dark:border-white/15 text-[12px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirmKill.windowId) onKillWindow(confirmKill.windowId);
                  setConfirmKill(null);
                  setSelectedPid(null);
                }}
                className="px-4 py-1.5 rounded-md bg-red-500 hover:bg-red-600 text-white text-[12px] font-medium"
              >
                Force Quit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
