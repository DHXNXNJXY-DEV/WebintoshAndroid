import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Code2,
  Database,
  FileCode2,
  Globe,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Terminal as TerminalIcon,
  Trash2,
  X,
} from 'lucide-react';
import { FileItem } from '../../types/os';

interface DevToolsAppProps {
  files: FileItem[];
  onOpenFileInVSCode?: (fileId: string) => void;
}

type ToolTab =
  | 'elements'
  | 'console'
  | 'sources'
  | 'network'
  | 'performance'
  | 'application'
  | 'device'
  | 'audit';

interface ConsoleEntry {
  id: number;
  level: 'log' | 'warn' | 'error' | 'input' | 'result';
  text: string;
  time: string;
}

interface NetEntry {
  name: string;
  shortName: string;
  type: string;
  duration: number;
  startTime: number;
  size: number;
}

interface DomSnapshot {
  tag: string;
  id: string;
  cls: string;
  textPreview: string;
  node: Element;
  depth: number;
  children: DomSnapshot[];
}

function buildDomSnapshot(el: Element, depth = 0, maxDepth = 5): DomSnapshot {
  const kids: DomSnapshot[] = [];
  if (depth < maxDepth) {
    for (let i = 0; i < el.children.length && i < 30; i += 1) {
      const child = el.children[i];
      if (child.tagName === 'SCRIPT' || child.tagName === 'STYLE') continue;
      kids.push(buildDomSnapshot(child, depth + 1, maxDepth));
    }
  }
  const rawText =
    el.children.length === 0 && el.textContent ? el.textContent.trim().slice(0, 42) : '';
  return {
    tag: el.tagName.toLowerCase(),
    id: el.id || '',
    cls:
      typeof el.className === 'string'
        ? el.className.split(/\s+/).filter(Boolean).slice(0, 2).join('.')
        : '',
    textPreview: rawText,
    node: el,
    depth,
    children: kids,
  };
}

function formatBytes(b: number): string {
  if (!b) return '—';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

function formatValue(val: unknown): string {
  if (val === undefined) return 'undefined';
  if (val === null) return 'null';
  if (typeof val === 'string') return val;
  if (typeof val === 'function') return `[Function: ${val.name || 'anonymous'}]`;
  try {
    return JSON.stringify(val, null, 2);
  } catch {
    return String(val);
  }
}

export const DevToolsApp: React.FC<DevToolsAppProps> = ({ files, onOpenFileInVSCode }) => {
  const [tab, setTab] = useState<ToolTab>('elements');

  // Elements state
  const [domRoot, setDomRoot] = useState<DomSnapshot | null>(null);
  const [selectedEl, setSelectedEl] = useState<Element | null>(null);
  const [expandedSet, setExpandedSet] = useState<Set<Element>>(() => new Set());
  const [styleFilter, setStyleFilter] = useState('');

  // Console state
  const [logs, setLogs] = useState<ConsoleEntry[]>(() => [
    {
      id: 1,
      level: 'log',
      text: 'DevTools attached to live page runtime. Type JavaScript below and press Enter.',
      time: new Date().toLocaleTimeString(),
    },
  ]);
  const [consoleFilter, setConsoleFilter] = useState<'all' | 'log' | 'warn' | 'error'>('all');
  const [cmdInput, setCmdInput] = useState('');
  const [cmdHistory, setCmdHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const consoleEndRef = useRef<HTMLDivElement>(null);

  // Sources state
  const [selectedSourceId, setSelectedSourceId] = useState<string>('');

  // Network state
  const [netEntries, setNetEntries] = useState<NetEntry[]>([]);
  const [netFilter, setNetFilter] = useState<'all' | 'script' | 'css' | 'img' | 'fetch'>('all');

  // Performance state
  const [fpsHistory, setFpsHistory] = useState<number[]>(() => Array(36).fill(60));
  const [recording, setRecording] = useState(true);
  const [domNodeCount, setDomNodeCount] = useState(0);
  const [heapMB, setHeapMB] = useState<string>('N/A');

  // Application Storage state
  const [storageKind, setStorageKind] = useState<'local' | 'session'>('local');
  const [storageTick, setStorageTick] = useState(0);
  const [newKey, setNewKey] = useState('');
  const [newVal, setNewVal] = useState('');

  // Responsive Device Tester state
  const [simViewport, setSimViewport] = useState<'desktop' | 'laptop' | 'tablet' | 'mobile'>('desktop');

  const refreshDom = () => {
    const snap = buildDomSnapshot(document.body, 0, 5);
    setDomRoot(snap);
    setSelectedEl((cur) => cur || document.body);
    setExpandedSet((prev) => {
      const next = new Set(prev);
      next.add(document.body);
      if (snap.children[0]) next.add(snap.children[0].node);
      return next;
    });
  };

  const refreshNetwork = () => {
    const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    setNetEntries(
      entries.map((e) => {
        const parts = e.name.split('/').filter(Boolean);
        return {
          name: e.name,
          shortName: parts[parts.length - 1]?.split('?')[0] || e.name,
          type: e.initiatorType || 'other',
          duration: Math.max(0, Math.round(e.duration)),
          startTime: Math.round(e.startTime),
          size: e.transferSize || e.encodedBodySize || 0,
        };
      })
    );
  };

  useEffect(() => {
    refreshDom();
    refreshNetwork();
  }, []);

  useEffect(() => {
    consoleEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  // Live FPS + memory sampler while Performance tab is active
  useEffect(() => {
    if (tab !== 'performance' || !recording) return;
    let rafId = 0;
    let frames = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      frames += 1;
      if (now - lastTime >= 500) {
        const fps = Math.min(120, Math.round((frames * 1000) / (now - lastTime)));
        setFpsHistory((prev) => [...prev.slice(1), fps]);
        setDomNodeCount(document.getElementsByTagName('*').length);
        const mem = (performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
        if (mem) {
          setHeapMB(`${(mem.usedJSHeapSize / (1024 * 1024)).toFixed(1)} / ${(mem.jsHeapSizeLimit / (1024 * 1024)).toFixed(0)} MB`);
        }
        frames = 0;
        lastTime = now;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [tab, recording]);

  const appendLog = (level: ConsoleEntry['level'], text: string) => {
    setLogs((prev) => [
      ...prev.slice(-199),
      { id: Date.now() + Math.random(), level, text, time: new Date().toLocaleTimeString() },
    ]);
  };

  const runConsole = (e: React.FormEvent) => {
    e.preventDefault();
    const expr = cmdInput.trim();
    if (!expr) return;
    setCmdHistory((prev) => [expr, ...prev.slice(0, 49)]);
    setHistIdx(-1);
    setCmdInput('');
    appendLog('input', expr);

    const fakeConsole = {
      log: (...args: unknown[]) => appendLog('log', args.map(formatValue).join(' ')),
      warn: (...args: unknown[]) => appendLog('warn', args.map(formatValue).join(' ')),
      error: (...args: unknown[]) => appendLog('error', args.map(formatValue).join(' ')),
      clear: () => setLogs([]),
    };

    try {
      const fn = new Function('console', `return (${expr})`);
      let ret: unknown;
      try {
        ret = fn(fakeConsole);
      } catch {
        const stmtFn = new Function('console', expr);
        ret = stmtFn(fakeConsole);
      }
      if (ret !== undefined) appendLog('result', formatValue(ret));
    } catch (err) {
      appendLog('error', String(err));
    }
  };

  const computedInfo = useMemo(() => {
    if (!selectedEl) return null;
    const cs = window.getComputedStyle(selectedEl);
    const rect = selectedEl.getBoundingClientRect();
    const keys = [
      'display',
      'position',
      'width',
      'height',
      'color',
      'background-color',
      'font-family',
      'font-size',
      'font-weight',
      'line-height',
      'padding',
      'margin',
      'border',
      'border-radius',
      'z-index',
      'opacity',
      'overflow',
      'flex-direction',
      'align-items',
      'justify-content',
    ];
    return {
      rect,
      margin: {
        t: Math.round(parseFloat(cs.marginTop) || 0),
        r: Math.round(parseFloat(cs.marginRight) || 0),
        b: Math.round(parseFloat(cs.marginBottom) || 0),
        l: Math.round(parseFloat(cs.marginLeft) || 0),
      },
      padding: {
        t: Math.round(parseFloat(cs.paddingTop) || 0),
        r: Math.round(parseFloat(cs.paddingRight) || 0),
        b: Math.round(parseFloat(cs.paddingBottom) || 0),
        l: Math.round(parseFloat(cs.paddingLeft) || 0),
      },
      props: keys
        .map((k) => ({ key: k, value: cs.getPropertyValue(k) }))
        .filter(
          (p) =>
            p.value &&
            (!styleFilter.trim() ||
              p.key.includes(styleFilter.toLowerCase()) ||
              p.value.toLowerCase().includes(styleFilter.toLowerCase()))
        ),
    };
  }, [selectedEl, styleFilter]);

  const codeFiles = useMemo(
    () => files.filter((f) => f.kind === 'code' || f.kind === 'text'),
    [files]
  );

  const selectedSource =
    codeFiles.find((f) => f.id === selectedSourceId) || codeFiles[0] || null;

  const filteredNet = useMemo(() => {
    if (netFilter === 'all') return netEntries;
    return netEntries.filter((n) => {
      if (netFilter === 'fetch') return n.type === 'fetch' || n.type === 'xmlhttprequest';
      if (netFilter === 'css') return n.type === 'link' || n.name.endsWith('.css');
      return n.type === netFilter;
    });
  }, [netEntries, netFilter]);

  const maxNetEnd = Math.max(
    1,
    ...filteredNet.map((n) => n.startTime + Math.max(10, n.duration))
  );

  const storagePairs = useMemo(() => {
    void storageTick;
    const store = storageKind === 'local' ? window.localStorage : window.sessionStorage;
    const rows: Array<{ key: string; value: string }> = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key !== null) rows.push({ key, value: store.getItem(key) || '' });
    }
    return rows.sort((a, b) => a.key.localeCompare(b.key));
  }, [storageKind, storageTick]);

  const auditReport = useMemo(() => {
    const imgs = Array.from(document.querySelectorAll('img'));
    const imgsMissingAlt = imgs.filter((i) => !i.getAttribute('alt')).length;
    const btns = Array.from(document.querySelectorAll('button'));
    const btnsUnlabeled = btns.filter((b) => !b.textContent?.trim() && !b.getAttribute('aria-label')).length;
    const totalNodes = document.getElementsByTagName('*').length;
    const hasViewport = Boolean(document.querySelector('meta[name="viewport"]'));
    const score = Math.max(
      40,
      100 - imgsMissingAlt * 8 - Math.min(20, btnsUnlabeled * 3) - (hasViewport ? 0 : 15)
    );
    return {
      score,
      totalNodes,
      imgCount: imgs.length,
      imgsMissingAlt,
      btnCount: btns.length,
      btnsUnlabeled,
      hasViewport,
      isSecure: window.isSecureContext,
      protocol: window.location.protocol,
      origin: window.location.origin,
      scriptsCount: document.scripts.length,
      stylesCount: document.styleSheets.length,
    };
  }, [tab]);

  const renderDomNode = (snap: DomSnapshot, path = '0'): React.ReactNode => {
    const isExp = expandedSet.has(snap.node);
    const hasKids = snap.children.length > 0;
    const isSel = selectedEl === snap.node;

    return (
      <div key={path}>
        <div
          onClick={() => setSelectedEl(snap.node)}
          style={{ paddingLeft: `${snap.depth * 14 + 6}px` }}
          className={`flex items-center gap-1 py-[2px] pr-2 text-[11.5px] font-mono cursor-default whitespace-nowrap ${
            isSel ? 'bg-[#1a5fb4] text-white' : 'hover:bg-white/5 text-neutral-300'
          }`}
        >
          {hasKids ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setExpandedSet((prev) => {
                  const next = new Set(prev);
                  if (next.has(snap.node)) next.delete(snap.node);
                  else next.add(snap.node);
                  return next;
                });
              }}
              className="w-3.5 h-3.5 flex items-center justify-center opacity-70 hover:opacity-100"
            >
              {isExp ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            </button>
          ) : (
            <span className="w-3.5" />
          )}
          <span className={isSel ? 'text-sky-200' : 'text-[#7dcfff]'}>&lt;{snap.tag}</span>
          {snap.id && (
            <span className={isSel ? 'text-amber-200' : 'text-[#f7b955]'}> id=&quot;{snap.id}&quot;</span>
          )}
          {snap.cls && (
            <span className={isSel ? 'text-emerald-200' : 'text-[#9ece6a]'}>
              {' '}
              class=&quot;{snap.cls}&quot;
            </span>
          )}
          <span className={isSel ? 'text-sky-200' : 'text-[#7dcfff]'}>&gt;</span>
          {snap.textPreview && (
            <span className="text-neutral-400 truncate max-w-[160px] ml-1">{snap.textPreview}</span>
          )}
        </div>
        {hasKids && isExp && snap.children.map((ch, idx) => renderDomNode(ch, `${path}.${idx}`))}
      </div>
    );
  };

  const tabs: Array<{ id: ToolTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'elements', label: 'Elements', icon: Code2 },
    { id: 'console', label: 'Console', icon: TerminalIcon },
    { id: 'sources', label: 'Sources', icon: FileCode2 },
    { id: 'network', label: 'Network', icon: Globe },
    { id: 'performance', label: 'Performance', icon: Activity },
    { id: 'application', label: 'Application', icon: Database },
    { id: 'device', label: 'Device', icon: Smartphone },
    { id: 'audit', label: 'Security & Audit', icon: ShieldCheck },
  ];

  const simDims = {
    desktop: { w: 1440, h: 900, label: 'Desktop · 1440×900' },
    laptop: { w: 1280, h: 720, label: 'MacBook · 1280×720' },
    tablet: { w: 768, h: 1024, label: 'iPad · 768×1024' },
    mobile: { w: 390, h: 844, label: 'iPhone · 390×844' },
  }[simViewport];

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#202124] text-[#e8eaed] text-[12px]">
      {/* DevTools Tab Bar */}
      <div className="h-[34px] shrink-0 flex items-center bg-[#292a2d] border-b border-white/10 overflow-x-auto">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                if (t.id === 'network') refreshNetwork();
                if (t.id === 'elements') refreshDom();
              }}
              className={`h-full px-3 flex items-center gap-1.5 border-b-2 whitespace-nowrap text-[11.5px] font-medium transition-colors ${
                active
                  ? 'border-[#8ab4f8] text-[#8ab4f8] bg-[#202124]'
                  : 'border-transparent text-[#9aa0a6] hover:text-white hover:bg-white/5'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ELEMENTS */}
      {tab === 'elements' && (
        <div className="flex-1 min-h-0 flex">
          <div className="flex-1 min-w-0 flex flex-col border-r border-white/10">
            <div className="h-7 shrink-0 px-2.5 flex items-center justify-between bg-[#252629] border-b border-white/10 text-[11px] text-neutral-400">
              <span>Live DOM Tree</span>
              <button
                type="button"
                onClick={refreshDom}
                className="flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-white/10 text-neutral-300"
              >
                <RefreshCw className="w-3 h-3" /> Refresh
              </button>
            </div>
            <div className="flex-1 overflow-auto mac-scrollbar py-1">
              {domRoot && renderDomNode(domRoot)}
            </div>
          </div>

          <div className="w-[310px] shrink-0 flex flex-col bg-[#242528]">
            <div className="h-7 shrink-0 px-2.5 flex items-center justify-between border-b border-white/10 text-[11px]">
              <span className="font-semibold text-[#8ab4f8]">Computed &amp; Box Model</span>
              <input
                type="text"
                value={styleFilter}
                onChange={(e) => setStyleFilter(e.target.value)}
                placeholder="Filter CSS"
                className="w-24 px-1.5 py-0.5 rounded bg-[#18191c] border border-white/15 text-[10.5px] outline-none"
              />
            </div>
            {computedInfo && (
              <div className="flex-1 overflow-y-auto mac-scrollbar p-3 space-y-3">
                {/* Real Box Model diagram */}
                <div className="bg-[#f9cc9d]/20 border border-dashed border-[#f9cc9d]/60 p-2 text-center text-[10px] font-mono">
                  <div className="text-[#f9cc9d] mb-0.5">margin · {computedInfo.margin.t}</div>
                  <div className="bg-[#c3d08b]/20 border border-[#c3d08b]/60 p-2">
                    <div className="text-[#c3d08b] mb-0.5">padding · {computedInfo.padding.t}</div>
                    <div className="bg-[#8cb6c0]/30 border border-[#8cb6c0] py-1.5 text-white font-semibold tabular-nums">
                      {Math.round(computedInfo.rect.width)} × {Math.round(computedInfo.rect.height)}
                    </div>
                  </div>
                </div>

                <div className="space-y-1 font-mono text-[11px]">
                  {computedInfo.props.map((p) => (
                    <div key={p.key} className="flex gap-2 border-b border-white/5 pb-0.5">
                      <span className="text-[#8ab4f8] shrink-0">{p.key}:</span>
                      <span className="text-neutral-300 truncate">{p.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* CONSOLE */}
      {tab === 'console' && (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="h-8 shrink-0 px-2.5 flex items-center gap-2 bg-[#252629] border-b border-white/10">
            <button
              type="button"
              onClick={() => setLogs([])}
              className="p-1 rounded hover:bg-white/10 text-neutral-400 hover:text-white"
              title="Clear console"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            <div className="h-4 w-px bg-white/10" />
            {(['all', 'log', 'warn', 'error'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setConsoleFilter(lvl)}
                className={`px-2 py-0.5 rounded capitalize text-[11px] ${
                  consoleFilter === lvl ? 'bg-[#8ab4f8]/20 text-[#8ab4f8]' : 'text-neutral-400 hover:text-white'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto mac-scrollbar p-2.5 font-mono text-[12px] space-y-1">
            {logs
              .filter(
                (l) =>
                  consoleFilter === 'all' ||
                  l.level === consoleFilter ||
                  (consoleFilter === 'log' && (l.level === 'input' || l.level === 'result'))
              )
              .map((l) => (
                <div
                  key={l.id}
                  className={`px-2 py-1 rounded whitespace-pre-wrap break-words ${
                    l.level === 'error'
                      ? 'bg-rose-500/15 text-rose-300'
                      : l.level === 'warn'
                      ? 'bg-amber-500/15 text-amber-200'
                      : l.level === 'input'
                      ? 'text-[#8ab4f8]'
                      : l.level === 'result'
                      ? 'text-emerald-300'
                      : 'text-neutral-200'
                  }`}
                >
                  <span className="opacity-45 mr-2">{l.level === 'input' ? '>' : l.level === 'result' ? '←' : '·'}</span>
                  {l.text}
                </div>
              ))}
            <div ref={consoleEndRef} />
          </div>

          <form onSubmit={runConsole} className="shrink-0 flex items-center gap-2 px-3 py-2 border-t border-white/10 bg-[#18191c]">
            <span className="text-[#8ab4f8] font-mono font-bold">&gt;</span>
            <input
              type="text"
              value={cmdInput}
              onChange={(e) => setCmdInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  const next = Math.min(cmdHistory.length - 1, histIdx + 1);
                  setHistIdx(next);
                  if (cmdHistory[next]) setCmdInput(cmdHistory[next]);
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  const next = Math.max(-1, histIdx - 1);
                  setHistIdx(next);
                  setCmdInput(next >= 0 ? cmdHistory[next] : '');
                }
              }}
              placeholder="Run JavaScript (e.g. document.title, navigator.userAgent, 2 ** 16)"
              className="flex-1 bg-transparent font-mono text-[12px] outline-none text-white"
            />
          </form>
        </div>
      )}

      {/* SOURCES */}
      {tab === 'sources' && (
        <div className="flex-1 min-h-0 flex">
          <div className="w-[230px] shrink-0 border-r border-white/10 overflow-y-auto mac-scrollbar bg-[#252629] p-2 space-y-1">
            <div className="text-[10.5px] uppercase tracking-wider text-neutral-400 px-2 pb-1">
              Project Files
            </div>
            {codeFiles.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSelectedSourceId(f.id)}
                className={`w-full px-2 py-1 rounded text-left truncate text-[11.5px] ${
                  selectedSource?.id === f.id ? 'bg-[#8ab4f8]/20 text-[#8ab4f8]' : 'hover:bg-white/5 text-neutral-300'
                }`}
              >
                {f.name}
              </button>
            ))}
          </div>
          <div className="flex-1 min-w-0 flex flex-col">
            <div className="h-8 shrink-0 px-3 flex items-center justify-between border-b border-white/10 bg-[#252629]">
              <span className="font-mono text-[11.5px]">{selectedSource?.name || 'No file selected'}</span>
              {selectedSource && onOpenFileInVSCode && (
                <button
                  type="button"
                  onClick={() => onOpenFileInVSCode(selectedSource.id)}
                  className="px-2 py-0.5 rounded bg-[#007acc] text-white text-[11px]"
                >
                  Open in VS Code
                </button>
              )}
            </div>
            <div className="flex-1 overflow-auto mac-scrollbar p-3 font-mono text-[11.5px] leading-relaxed">
              {(selectedSource?.content || '').split('\n').map((line, i) => (
                <div key={i} className="flex">
                  <span className="w-9 shrink-0 text-right pr-3 text-neutral-500 select-none tabular-nums">
                    {i + 1}
                  </span>
                  <span className="whitespace-pre text-neutral-200">{line}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* NETWORK */}
      {tab === 'network' && (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="h-8 shrink-0 px-2.5 flex items-center gap-2 bg-[#252629] border-b border-white/10">
            <button
              type="button"
              onClick={refreshNetwork}
              className="flex items-center gap-1 px-2 py-0.5 rounded hover:bg-white/10 text-neutral-300 text-[11px]"
            >
              <RefreshCw className="w-3 h-3" /> Refresh
            </button>
            <button
              type="button"
              onClick={() => setNetEntries([])}
              className="flex items-center gap-1 px-2 py-0.5 rounded hover:bg-white/10 text-neutral-300 text-[11px]"
            >
              <X className="w-3 h-3" /> Clear
            </button>
            <div className="h-4 w-px bg-white/10" />
            {(['all', 'script', 'css', 'img', 'fetch'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setNetFilter(f)}
                className={`px-2 py-0.5 rounded uppercase text-[10.5px] ${
                  netFilter === f ? 'bg-[#8ab4f8]/20 text-[#8ab4f8]' : 'text-neutral-400 hover:text-white'
                }`}
              >
                {f}
              </button>
            ))}
            <span className="ml-auto text-[11px] text-neutral-400 tabular-nums">
              {filteredNet.length} requests
            </span>
          </div>
          <div className="flex-1 overflow-auto mac-scrollbar">
            <table className="w-full text-left border-collapse text-[11.5px]">
              <thead className="sticky top-0 bg-[#292a2d] border-b border-white/10 text-neutral-400">
                <tr>
                  <th className="py-1.5 px-3 font-medium">Name</th>
                  <th className="py-1.5 px-2 font-medium w-20">Type</th>
                  <th className="py-1.5 px-2 font-medium w-20">Size</th>
                  <th className="py-1.5 px-2 font-medium w-20">Time</th>
                  <th className="py-1.5 px-3 font-medium w-44">Waterfall</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredNet.map((n, idx) => (
                  <tr key={`${n.name}-${idx}`} className="hover:bg-white/5">
                    <td className="py-1 px-3 truncate max-w-[300px]" title={n.name}>
                      {n.shortName}
                    </td>
                    <td className="py-1 px-2 text-neutral-400">{n.type}</td>
                    <td className="py-1 px-2 tabular-nums text-neutral-300">{formatBytes(n.size)}</td>
                    <td className="py-1 px-2 tabular-nums text-neutral-300">{n.duration} ms</td>
                    <td className="py-1 px-3">
                      <div className="relative h-2.5 w-full bg-white/5 rounded overflow-hidden">
                        <div
                          className="absolute top-0 bottom-0 bg-[#8ab4f8] rounded"
                          style={{
                            left: `${Math.min(95, (n.startTime / maxNetEnd) * 100)}%`,
                            width: `${Math.max(4, (Math.max(10, n.duration) / maxNetEnd) * 100)}%`,
                          }}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PERFORMANCE */}
      {tab === 'performance' && (
        <div className="flex-1 min-h-0 p-5 space-y-5 overflow-y-auto mac-scrollbar">
          <div className="flex items-center justify-between">
            <div className="text-[14px] font-semibold">Live Runtime Performance</div>
            <button
              type="button"
              onClick={() => setRecording((r) => !r)}
              className={`px-3 py-1 rounded text-[11.5px] font-medium ${
                recording ? 'bg-rose-600 text-white' : 'bg-[#007aff] text-white'
              }`}
            >
              {recording ? 'Stop Recording' : 'Start Recording'}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div className="p-4 rounded-lg bg-[#292a2d] border border-white/10">
              <div className="text-[11px] text-neutral-400">Frame Rate</div>
              <div className="text-[28px] font-semibold text-emerald-400 tabular-nums">
                {fpsHistory[fpsHistory.length - 1]} <span className="text-[13px] font-normal">FPS</span>
              </div>
            </div>
            <div className="p-4 rounded-lg bg-[#292a2d] border border-white/10">
              <div className="text-[11px] text-neutral-400">DOM Nodes</div>
              <div className="text-[28px] font-semibold text-sky-400 tabular-nums">{domNodeCount}</div>
            </div>
            <div className="p-4 rounded-lg bg-[#292a2d] border border-white/10">
              <div className="text-[11px] text-neutral-400">JS Heap Memory</div>
              <div className="text-[20px] font-semibold text-amber-300 tabular-nums pt-2">{heapMB}</div>
            </div>
          </div>

          <div className="p-4 rounded-lg bg-[#292a2d] border border-white/10 space-y-2">
            <div className="text-[11.5px] text-neutral-300">FPS Timeline</div>
            <svg viewBox="0 0 360 90" className="w-full h-28 bg-[#18191c] rounded">
              <polyline
                fill="none"
                stroke="#4ade80"
                strokeWidth="2"
                points={fpsHistory
                  .map((v, i) => `${(i / (fpsHistory.length - 1)) * 360},${90 - Math.min(120, v) * 0.72}`)
                  .join(' ')}
              />
            </svg>
          </div>
        </div>
      )}

      {/* APPLICATION / STORAGE */}
      {tab === 'application' && (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="h-9 shrink-0 px-3 flex items-center gap-2 bg-[#252629] border-b border-white/10">
            {(['local', 'session'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setStorageKind(k)}
                className={`px-2.5 py-1 rounded text-[11.5px] capitalize ${
                  storageKind === k ? 'bg-[#8ab4f8]/20 text-[#8ab4f8]' : 'text-neutral-400 hover:text-white'
                }`}
              >
                {k}Storage
              </button>
            ))}
            <button
              type="button"
              onClick={() => setStorageTick((t) => t + 1)}
              className="ml-auto px-2 py-0.5 rounded hover:bg-white/10 text-[11px]"
            >
              Refresh
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newKey.trim()) return;
              const store = storageKind === 'local' ? window.localStorage : window.sessionStorage;
              store.setItem(newKey.trim(), newVal);
              setNewKey('');
              setNewVal('');
              setStorageTick((t) => t + 1);
            }}
            className="shrink-0 p-2.5 flex items-center gap-2 border-b border-white/10 bg-[#242528]"
          >
            <input
              type="text"
              value={newKey}
              onChange={(e) => setNewKey(e.target.value)}
              placeholder="Key"
              className="w-40 px-2 py-1 rounded bg-[#18191c] border border-white/15 outline-none text-[11.5px]"
            />
            <input
              type="text"
              value={newVal}
              onChange={(e) => setNewVal(e.target.value)}
              placeholder="Value"
              className="flex-1 px-2 py-1 rounded bg-[#18191c] border border-white/15 outline-none text-[11.5px]"
            />
            <button type="submit" className="px-3 py-1 rounded bg-[#007aff] text-white text-[11.5px]">
              Set
            </button>
          </form>

          <div className="flex-1 overflow-auto mac-scrollbar">
            <table className="w-full text-left border-collapse text-[11.5px]">
              <thead className="sticky top-0 bg-[#292a2d] border-b border-white/10 text-neutral-400">
                <tr>
                  <th className="py-1.5 px-3 font-medium w-52">Key</th>
                  <th className="py-1.5 px-3 font-medium">Value</th>
                  <th className="py-1.5 px-2 font-medium w-12" />
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {storagePairs.map((pair) => (
                  <tr key={pair.key} className="hover:bg-white/5">
                    <td className="py-1.5 px-3 font-mono text-[#8ab4f8] align-top">{pair.key}</td>
                    <td className="py-1.5 px-3 font-mono text-neutral-300 break-all max-w-[440px]">
                      {pair.value.slice(0, 220)}
                      {pair.value.length > 220 ? '…' : ''}
                    </td>
                    <td className="py-1.5 px-2 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          const store = storageKind === 'local' ? window.localStorage : window.sessionStorage;
                          store.removeItem(pair.key);
                          setStorageTick((t) => t + 1);
                        }}
                        className="p-1 rounded hover:bg-rose-500/20 text-neutral-400 hover:text-rose-400"
                        title="Delete key"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* RESPONSIVE DEVICE */}
      {tab === 'device' && (
        <div className="flex-1 min-h-0 p-5 space-y-5 overflow-y-auto mac-scrollbar">
          <div className="flex items-center gap-2">
            {(['desktop', 'laptop', 'tablet', 'mobile'] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setSimViewport(d)}
                className={`px-3 py-1 rounded capitalize text-[12px] ${
                  simViewport === d ? 'bg-[#007aff] text-white' : 'bg-[#292a2d] hover:bg-white/10'
                }`}
              >
                {d}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-lg bg-[#292a2d] border border-white/10">
              <div className="text-[10.5px] text-neutral-400">Actual Window</div>
              <div className="text-[16px] font-semibold tabular-nums mt-0.5">
                {window.innerWidth} × {window.innerHeight}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-[#292a2d] border border-white/10">
              <div className="text-[10.5px] text-neutral-400">Screen Size</div>
              <div className="text-[16px] font-semibold tabular-nums mt-0.5">
                {window.screen.width} × {window.screen.height}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-[#292a2d] border border-white/10">
              <div className="text-[10.5px] text-neutral-400">Pixel Ratio</div>
              <div className="text-[16px] font-semibold tabular-nums mt-0.5">
                {window.devicePixelRatio || 1}×
              </div>
            </div>
            <div className="p-3 rounded-lg bg-[#292a2d] border border-white/10">
              <div className="text-[10.5px] text-neutral-400">Selected Preset</div>
              <div className="text-[13px] font-semibold tabular-nums mt-1">{simDims.label}</div>
            </div>
          </div>

          <div className="p-4 rounded-lg bg-[#292a2d] border border-white/10 flex flex-col items-center gap-3">
            <div className="text-[11.5px] text-neutral-400">Scaled Aspect Ratio Frame Preview</div>
            <div
              className="rounded-lg border-2 border-[#8ab4f8]/60 bg-black flex items-center justify-center text-[#8ab4f8] font-mono text-[13px] transition-all"
              style={{
                width: `${Math.min(480, Math.round((simDims.w / Math.max(simDims.w, simDims.h)) * 340))}px`,
                height: `${Math.min(260, Math.round((simDims.h / Math.max(simDims.w, simDims.h)) * 240))}px`,
              }}
            >
              {simDims.w} × {simDims.h}
            </div>
          </div>
        </div>
      )}

      {/* SECURITY & AUDIT */}
      {tab === 'audit' && (
        <div className="flex-1 min-h-0 p-5 space-y-5 overflow-y-auto mac-scrollbar">
          <div className="flex items-center gap-5 p-4 rounded-lg bg-[#292a2d] border border-white/10">
            <div
              className={`w-16 h-16 rounded-full border-4 flex items-center justify-center text-[22px] font-bold tabular-nums ${
                auditReport.score >= 85
                  ? 'border-emerald-400 text-emerald-400'
                  : 'border-amber-400 text-amber-400'
              }`}
            >
              {auditReport.score}
            </div>
            <div>
              <div className="text-[16px] font-semibold">Live Page Health &amp; Security Audit</div>
              <div className="text-[12px] text-neutral-400 mt-0.5">
                {auditReport.isSecure ? 'Secure Context (HTTPS / localhost)' : 'Insecure Context'} ·{' '}
                {auditReport.origin}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-[12px]">
            {[
              { label: 'DOM Elements', value: String(auditReport.totalNodes) },
              { label: 'Scripts Loaded', value: String(auditReport.scriptsCount) },
              { label: 'Stylesheets', value: String(auditReport.stylesCount) },
              { label: 'Images Missing alt', value: `${auditReport.imgsMissingAlt} / ${auditReport.imgCount}` },
              { label: 'Unlabeled Buttons', value: `${auditReport.btnsUnlabeled} / ${auditReport.btnCount}` },
              { label: 'Viewport Meta', value: auditReport.hasViewport ? 'Present' : 'Missing' },
            ].map((item) => (
              <div key={item.label} className="p-3.5 rounded-lg bg-[#292a2d] border border-white/10">
                <div className="text-[11px] text-neutral-400">{item.label}</div>
                <div className="text-[16px] font-semibold tabular-nums mt-0.5">{item.value}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
