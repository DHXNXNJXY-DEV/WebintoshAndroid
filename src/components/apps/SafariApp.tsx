import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Code2,
  ExternalLink,
  FileCode2,
  Globe,
  Lock,
  Plus,
  RotateCw,
  Search,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import { BookmarkItem, FileItem } from '../../types/os';
import {
  buildHtmlPreviewDocument,
  extractHtmlTitle,
  getFileBreadcrumbPath,
} from '../../utils/livePreview';

interface SafariProps {
  bookmarks: BookmarkItem[];
  files: FileItem[];
  liveDrafts?: Record<string, string>;
  openFileId?: string;
  openFileSeq?: number;
  openUrl?: string;
  openUrlSeq?: number;
  onAddBookmark: (label: string, url: string) => void;
  onRemoveBookmark: (id: string) => void;
  onOpenInVSCode?: (fileId: string) => void;
}

interface SafariTab {
  id: string;
  title: string;
  history: string[];
  historyIdx: number;
}

interface WikiResult {
  title: string;
  snippet: string;
  url: string;
}

interface AndroidSafariBridgeApi {
  sync(payloadJson: string): void;
  navigate(tabId: string, url: string): void;
  goBack(tabId: string): void;
  goForward(tabId: string): void;
  reload(tabId: string): void;
  closeTab(tabId: string): void;
  destroyAll(): void;
}

declare global {
  interface Window {
    AndroidSafariBridge?: AndroidSafariBridgeApi;
    __onAndroidSafariPageChange?: (
      tabId: string,
      url: string,
      title: string,
      canGoBack: boolean,
      canGoForward: boolean
    ) => void;
  }
}

export const SafariApp: React.FC<SafariProps> = ({
  bookmarks,
  files,
  liveDrafts,
  openFileId,
  openFileSeq,
  openUrl,
  openUrlSeq,
  onAddBookmark,
  onRemoveBookmark,
  onOpenInVSCode,
}) => {
  const [tabs, setTabs] = useState<SafariTab[]>([
    { id: 't-1', title: 'Favorites', history: ['start://'], historyIdx: 0 },
  ]);
  const [activeId, setActiveId] = useState('t-1');
  const [address, setAddress] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [autoReload, setAutoReload] = useState(true);
  const [wikiResults, setWikiResults] = useState<WikiResult[]>([]);
  const [wikiLoading, setWikiLoading] = useState(false);
  const [wikiError, setWikiError] = useState<string | null>(null);
  const [weatherData, setWeatherData] = useState<{ temp: number; wind: number; label: string } | null>(null);
  const [nativeNavState, setNativeNavState] = useState<Record<string, { canGoBack: boolean; canGoForward: boolean }>>({});
  const nativeViewportRef = useRef<HTMLDivElement | null>(null);
  const androidBridge =
    typeof window !== 'undefined' && window.AndroidSafariBridge ? window.AndroidSafariBridge : null;
  const isAndroidNative = Boolean(androidBridge);

  const activeTab = tabs.find((t) => t.id === activeId) || tabs[0];
  const currentUrl = activeTab.history[activeTab.historyIdx];

  const htmlProjects = useMemo(
    () =>
      files.filter(
        (f) => f.parentId !== 'trash' && f.kind !== 'folder' && /\.html?$/i.test(f.name)
      ),
    [files]
  );

  const formatLocalDisplayUrl = (file: FileItem) =>
    `local://${getFileBreadcrumbPath(file, files)}`;

  const loadWiki = async (query: string) => {
    setWikiLoading(true);
    setWikiError(null);
    try {
      const res = await fetch(
        `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&origin=*&srlimit=8`
      );
      if (!res.ok) throw new Error('Network error');
      const data = await res.json();
      const hits: WikiResult[] = (data?.query?.search || []).map(
        (item: { title: string; snippet: string }) => ({
          title: item.title,
          snippet: item.snippet.replace(/<[^>]+>/g, ''),
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, '_'))}`,
        })
      );
      setWikiResults(hits);
    } catch {
      setWikiError('Live search could not reach Wikipedia right now. Try entering a full website URL or opening a bookmark.');
      setWikiResults([]);
    } finally {
      setWikiLoading(false);
    }
  };

  const loadWeather = async () => {
    try {
      const res = await fetch(
        'https://api.open-meteo.com/v1/forecast?latitude=33.3428&longitude=-118.3282&current=temperature_2m,wind_speed_10m&temperature_unit=fahrenheit'
      );
      if (!res.ok) throw new Error();
      const d = await res.json();
      setWeatherData({
        temp: Math.round(d.current.temperature_2m),
        wind: Math.round(d.current.wind_speed_10m),
        label: 'Live · Avalon, Catalina Island',
      });
    } catch {
      setWeatherData({ temp: 68, wind: 8, label: 'Avalon, Catalina Island' });
    }
  };

  const resolveLocalFileFromInput = (input: string): FileItem | null => {
    const clean = input.trim();
    if (clean.startsWith('local-file://')) {
      const fid = clean.replace('local-file://', '');
      return files.find((f) => f.id === fid && f.parentId !== 'trash') || null;
    }
    if (/^(local:\/\/|localhost(:[0-9]+)?\/|file:\/\/)/i.test(clean)) {
      const stripped = clean
        .replace(/^(local:\/\/|localhost(:[0-9]+)?\/|file:\/\/\/?)/i, '')
        .toLowerCase();
      if (!stripped) return htmlProjects[0] || null;
      return (
        files.find(
          (f) =>
            f.parentId !== 'trash' &&
            f.kind !== 'folder' &&
            (f.id.toLowerCase() === stripped ||
              getFileBreadcrumbPath(f, files).toLowerCase() === stripped ||
              f.name.toLowerCase() === stripped)
        ) || null
      );
    }
    if (/\.(html?|svg)$/i.test(clean) && !clean.includes(' ')) {
      return (
        files.find(
          (f) =>
            f.parentId !== 'trash' &&
            f.kind !== 'folder' &&
            (f.name.toLowerCase() === clean.toLowerCase() ||
              getFileBreadcrumbPath(f, files).toLowerCase() === clean.toLowerCase())
        ) || null
      );
    }
    return null;
  };

  const toAddressString = (url: string): string => {
    if (url === 'start://') return '';
    if (url.startsWith('search://')) return url.replace('search://', '');
    if (url.startsWith('local-file://')) {
      const fid = url.replace('local-file://', '');
      const f = files.find((item) => item.id === fid);
      return f ? formatLocalDisplayUrl(f) : url;
    }
    return url;
  };

  const navigate = (rawInput: string) => {
    const trimmed = rawInput.trim();
    let target = trimmed || 'start://';
    let title = 'Favorites';

    const localMatch = resolveLocalFileFromInput(target);
    if (localMatch) {
      target = `local-file://${localMatch.id}`;
      const rawHtml =
        (liveDrafts && liveDrafts[localMatch.id] !== undefined
          ? liveDrafts[localMatch.id]
          : localMatch.content) || '';
      title = /\.html?$/i.test(localMatch.name)
        ? extractHtmlTitle(rawHtml, localMatch.name)
        : localMatch.name;
    } else if (target === 'start://') {
      title = 'Favorites';
    } else if (target === 'apple://catalina') {
      title = 'Webintosh';
    } else if (target === 'web://weather') {
      title = 'Catalina Weather';
      void loadWeather();
    } else if (target === 'web://mdn') {
      title = 'Web Reference';
    } else if (target.startsWith('search://')) {
      const q = target.replace('search://', '');
      title = `${q} — Search`;
      void loadWiki(q);
    } else if (/^https?:\/\//i.test(target)) {
      try {
        title = new URL(target).hostname.replace(/^www\./, '');
      } catch {
        title = target;
      }
    } else if (/^[a-zA-Z0-9-]+\.[a-zA-Z]{2,}/.test(target) && !target.includes(' ')) {
      target = `https://${target}`;
      try {
        title = new URL(target).hostname.replace(/^www\./, '');
      } catch {
        title = target;
      }
    } else {
      title = `${target} — Search`;
      const q = target;
      target = `search://${q}`;
      void loadWiki(q);
    }

    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== activeTab.id) return t;
        const sliced = t.history.slice(0, t.historyIdx + 1);
        sliced.push(target);
        return { ...t, title, history: sliced, historyIdx: sliced.length - 1 };
      })
    );
    setAddress(toAddressString(target));
  };

  // Handle opening a local file or project folder directly in Safari Live Preview
  const lastOpenReqRef = useRef<string | null>(null);
  useEffect(() => {
    if (!openFileId) return;
    const reqKey = `${openFileId}:${openFileSeq ?? 0}`;
    if (lastOpenReqRef.current === reqKey) return;
    let target = files.find((f) => f.id === openFileId && f.parentId !== 'trash');
    if (!target) return;
    if (target.kind === 'folder') {
      const childHtml =
        files.find((f) => f.parentId === target!.id && f.name.toLowerCase() === 'index.html') ||
        files.find((f) => f.parentId === target!.id && /\.html?$/i.test(f.name));
      if (!childHtml) return;
      target = childHtml;
    }
    lastOpenReqRef.current = reqKey;

    const targetUrl = `local-file://${target.id}`;
    const rawHtml =
      (liveDrafts && liveDrafts[target.id] !== undefined ? liveDrafts[target.id] : target.content) ||
      '';
    const nextTitle = /\.html?$/i.test(target.name)
      ? extractHtmlTitle(rawHtml, target.name)
      : target.name;

    const existingTab = tabs.find((t) => t.history[t.historyIdx] === targetUrl);
    if (existingTab) {
      setActiveId(existingTab.id);
      setAddress(formatLocalDisplayUrl(target));
      return;
    }

    if (currentUrl === 'start://') {
      setTabs((prev) =>
        prev.map((t) =>
          t.id === activeTab.id
            ? {
                ...t,
                title: nextTitle,
                history: [...t.history.slice(0, t.historyIdx + 1), targetUrl],
                historyIdx: t.historyIdx + 1,
              }
            : t
        )
      );
      setAddress(formatLocalDisplayUrl(target));
    } else {
      const newTabId = `t-${Date.now()}`;
      setTabs((prev) => [
        ...prev,
        { id: newTabId, title: nextTitle, history: [targetUrl], historyIdx: 0 },
      ]);
      setActiveId(newTabId);
      setAddress(formatLocalDisplayUrl(target));
    }
  }, [openFileId, openFileSeq, files]);

  // Allow external launchers (e.g. Siri) to navigate Safari to a URL or search query
  const lastOpenUrlRef = useRef<string | null>(null);
  useEffect(() => {
    if (!openUrl) return;
    const reqKey = `${openUrl}:${openUrlSeq ?? 0}`;
    if (lastOpenUrlRef.current === reqKey) return;
    lastOpenUrlRef.current = reqKey;
    navigate(openUrl);
  }, [openUrl, openUrlSeq]);

  const goBack = () => {
    if (isAndroidNative && isExternalUrl && nativeNavState[activeTab.id]?.canGoBack) {
      androidBridge?.goBack(activeTab.id);
      return;
    }
    if (activeTab.historyIdx === 0) return;
    const nextIdx = activeTab.historyIdx - 1;
    const url = activeTab.history[nextIdx];
    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTab.id
          ? { ...t, historyIdx: nextIdx, title: url === 'start://' ? 'Favorites' : t.title }
          : t
      )
    );
    setAddress(toAddressString(url));
  };

  const goForward = () => {
    if (isAndroidNative && isExternalUrl && nativeNavState[activeTab.id]?.canGoForward) {
      androidBridge?.goForward(activeTab.id);
      return;
    }
    if (activeTab.historyIdx >= activeTab.history.length - 1) return;
    const nextIdx = activeTab.historyIdx + 1;
    const url = activeTab.history[nextIdx];
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTab.id ? { ...t, historyIdx: nextIdx } : t))
    );
    setAddress(toAddressString(url));
  };

  const addTab = () => {
    const id = `t-${Date.now()}`;
    setTabs((prev) => [...prev, { id, title: 'Favorites', history: ['start://'], historyIdx: 0 }]);
    setActiveId(id);
    setAddress('');
  };

  const closeTab = (id: string) => {
    if (isAndroidNative) {
      androidBridge?.closeTab(id);
    }
    if (tabs.length === 1) {
      navigate('start://');
      return;
    }
    const next = tabs.filter((t) => t.id !== id);
    setTabs(next);
    if (activeId === id) {
      const target = next[next.length - 1];
      setActiveId(target.id);
      const u = target.history[target.historyIdx];
      setAddress(toAddressString(u));
    }
  };

  const isExternalUrl = /^https?:\/\//i.test(currentUrl);
  const isLocalFileUrl = currentUrl.startsWith('local-file://');
  const localFileId = isLocalFileUrl ? currentUrl.replace('local-file://', '') : null;
  const localFile = localFileId
    ? files.find((f) => f.id === localFileId && f.parentId !== 'trash') || null
    : null;

  // Android-only native Chromium WebView synchronization (completely skipped on web)
  const tabsRef = useRef(tabs);
  const activeTabRef = useRef(activeTab);
  const currentUrlRef = useRef(currentUrl);
  tabsRef.current = tabs;
  activeTabRef.current = activeTab;
  currentUrlRef.current = currentUrl;

  useEffect(() => {
    if (!androidBridge) return;
    window.__onAndroidSafariPageChange = (tabId, url, title, canGoBack, canGoForward) => {
      setNativeNavState((prev) => ({ ...prev, [tabId]: { canGoBack, canGoForward } }));
      if (!url || !/^https?:\/\//i.test(url)) return;
      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== tabId) return t;
          const cur = t.history[t.historyIdx];
          let hostTitle = title?.trim() || t.title;
          if (!hostTitle) {
            try {
              hostTitle = new URL(url).hostname.replace(/^www\./, '');
            } catch {
              hostTitle = url;
            }
          }
          if (cur === url) {
            return { ...t, title: hostTitle };
          }
          const nextHist = [...t.history.slice(0, t.historyIdx + 1), url];
          return { ...t, title: hostTitle, history: nextHist, historyIdx: nextHist.length - 1 };
        })
      );
      if (activeTabRef.current.id === tabId) {
        setAddress(url);
      }
    };
    return () => {
      delete window.__onAndroidSafariPageChange;
      try {
        androidBridge.destroyAll();
      } catch {
        // ignore
      }
    };
  }, [androidBridge]);

  useEffect(() => {
    if (!androidBridge) return;
    if (isExternalUrl) {
      try {
        androidBridge.navigate(activeTab.id, currentUrl);
      } catch {
        // ignore
      }
    }
  }, [androidBridge, activeTab.id, currentUrl, isExternalUrl]);

  useEffect(() => {
    if (!androidBridge) return;
    let rafId = 0;
    let lastJson = '';

    const parseZ = (el: Element): number => {
      const z = parseFloat(window.getComputedStyle(el).zIndex);
      return Number.isFinite(z) ? z : 0;
    };

    const isShown = (el: Element): boolean => {
      const cs = window.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) {
        return false;
      }
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    };

    const tick = () => {
      const vp = nativeViewportRef.current;
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      const extUrl = /^https?:\/\//i.test(currentUrlRef.current);

      let visible = false;
      let rect = { left: 0, top: 0, right: 0, bottom: 0 };
      const occluded: Array<[number, number, number, number]> = [];

      if (vp && extUrl && isShown(vp)) {
        const winFrame = vp.closest('.mac-window-frame');
        const hiddenByWin =
          !winFrame ||
          winFrame.getAttribute('aria-hidden') === 'true' ||
          !isShown(winFrame);

        if (!hiddenByWin && winFrame) {
          const r = vp.getBoundingClientRect();
          const cl = Math.max(0, r.left);
          const ct = Math.max(0, r.top);
          const cr = Math.min(vw, r.right);
          const cb = Math.min(vh, r.bottom);
          if (cr - cl > 2 && cb - ct > 2) {
            rect = { left: cl / vw, top: ct / vh, right: cr / vw, bottom: cb / vh };
            visible = true;

            const safariZ = parseZ(winFrame);
            const candidates = document.querySelectorAll(
              '.mac-window-frame, .mac-dock, .mac-menubar, .downloads-stack-popover, [data-overlay-blocker], .fixed'
            );
            candidates.forEach((el) => {
              if (el === winFrame || el.contains(winFrame) || winFrame.contains(el)) return;
              if (!isShown(el)) return;
              const cs = window.getComputedStyle(el);
              if (cs.pointerEvents === 'none') return;
              const z = parseZ(el);
              if (z <= safariZ) return;
              // Skip full-screen transparent containers that only hold floating children (check bg or inset modal)
              const er = el.getBoundingClientRect();
              const ol = Math.max(cl, er.left);
              const ot = Math.max(ct, er.top);
              const or_ = Math.min(cr, er.right);
              const ob = Math.min(cb, er.bottom);
              if (or_ - ol < 2 || ob - ot < 2) return;
              const coversNearlyAll = (or_ - ol) * (ob - ot) >= (cr - cl) * (cb - ct) * 0.96;
              if (coversNearlyAll) {
                visible = false;
              } else {
                occluded.push([ol / vw, ot / vh, or_ / vw, ob / vh]);
              }
            });
          }
        }
      }

      const payload = JSON.stringify({
        visible,
        activeTabId: activeTabRef.current.id,
        url: extUrl ? currentUrlRef.current : '',
        tabIds: tabsRef.current.map((t) => t.id),
        rect,
        occluded,
      });

      if (payload !== lastJson) {
        lastJson = payload;
        try {
          androidBridge.sync(payload);
        } catch {
          // ignore
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      try {
        androidBridge.sync(JSON.stringify({ visible: false, activeTabId: '', url: '', tabIds: [], rect: { left: 0, top: 0, right: 0, bottom: 0 }, occluded: [] }));
      } catch {
        // ignore
      }
    };
  }, [androidBridge]);

  const liveLocalSrcDoc = useMemo(() => {
    if (!localFile) return '';
    if (!autoReload && reloadKey >= 0) {
      return buildHtmlPreviewDocument(localFile, files);
    }
    return buildHtmlPreviewDocument(localFile, files, liveDrafts);
  }, [localFile, files, liveDrafts, autoReload, reloadKey]);

  const localIsHtml = localFile ? /\.html?$/i.test(localFile.name) : false;
  const localIsImage = localFile
    ? localFile.kind === 'image' || /\.(png|jpe?g|gif|webp|bmp|ico|avif|svg)$/i.test(localFile.name)
    : false;
  const localIsPdf = localFile
    ? localFile.kind === 'pdf' || /\.pdf$/i.test(localFile.name)
    : false;

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-white dark:bg-[#1e1e20] text-neutral-900 dark:text-neutral-100">
      {/* Toolbar */}
      <div className="h-[40px] shrink-0 bg-[#f0f0f2] dark:bg-[#2d2d30] border-b border-black/10 dark:border-white/10 px-2.5 flex items-center gap-2">
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            aria-label="Back"
            disabled={
              isAndroidNative && isExternalUrl
                ? !nativeNavState[activeTab.id]?.canGoBack && activeTab.historyIdx === 0
                : activeTab.historyIdx === 0
            }
            onClick={goBack}
            className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-35"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Forward"
            disabled={
              isAndroidNative && isExternalUrl
                ? !nativeNavState[activeTab.id]?.canGoForward &&
                  activeTab.historyIdx >= activeTab.history.length - 1
                : activeTab.historyIdx >= activeTab.history.length - 1
            }
            onClick={goForward}
            className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-35"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          title="Home / Favorites"
          onClick={() => navigate('start://')}
          className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 text-neutral-500"
        >
          <Shield className="w-3.5 h-3.5" />
        </button>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            navigate(address);
          }}
          className="flex-1 max-w-[580px] mx-auto flex items-center gap-1.5 h-[26px] px-2.5 rounded-[6px] bg-black/[0.06] dark:bg-white/10 focus-within:ring-2 focus-within:ring-[var(--mac-accent)]/50"
        >
          {isExternalUrl || isLocalFileUrl ? (
            <Lock className={`w-3 h-3 shrink-0 ${isLocalFileUrl ? 'text-sky-500' : 'text-emerald-600'}`} />
          ) : (
            <Search className="w-3 h-3 text-neutral-500 shrink-0" />
          )}
          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Search Wikipedia, enter URL, or open local://index.html"
            className="flex-1 bg-transparent text-[12px] text-center focus:text-left outline-none"
          />
          <button
            type="button"
            aria-label="Reload"
            onClick={() => {
              if (isAndroidNative && isExternalUrl) {
                androidBridge?.reload(activeTab.id);
              } else {
                setReloadKey((k) => k + 1);
              }
            }}
            className="text-neutral-500 hover:text-neutral-800 dark:hover:text-white"
          >
            <RotateCw className="w-3 h-3" />
          </button>
        </form>

        {(isExternalUrl || (isLocalFileUrl && localFile)) && (
          <>
            <button
              type="button"
              title="Add Bookmark"
              onClick={() =>
                onAddBookmark(
                  localFile ? localFile.name : activeTab.title,
                  localFile ? formatLocalDisplayUrl(localFile) : currentUrl
                )
              }
              className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 text-neutral-600 dark:text-neutral-300"
            >
              <Bookmark className="w-3.5 h-3.5" />
            </button>
            {isExternalUrl && (
              <a
                href={currentUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Open in new browser tab if site blocks embedding"
                className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 text-neutral-600 dark:text-neutral-300"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </>
        )}

        <button
          type="button"
          aria-label="New Tab"
          onClick={addTab}
          className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {/* Tabs */}
      {tabs.length > 1 && (
        <div className="h-[26px] shrink-0 flex bg-[#e4e4e7] dark:bg-[#232325] border-b border-black/10 dark:border-white/10 text-[11.5px]">
          {tabs.map((tab) => (
            <div
              key={tab.id}
              onClick={() => {
                setActiveId(tab.id);
                const u = tab.history[tab.historyIdx];
                setAddress(toAddressString(u));
              }}
              className={`group flex-1 flex items-center justify-center relative px-6 border-r border-black/10 dark:border-white/10 cursor-default ${
                tab.id === activeTab.id
                  ? 'bg-white dark:bg-[#1e1e20] font-medium'
                  : 'text-neutral-600 dark:text-neutral-400 hover:bg-black/5'
              }`}
            >
              <button
                type="button"
                aria-label="Close tab"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.id);
                }}
                className="absolute left-2 opacity-0 group-hover:opacity-100 hover:bg-black/10 rounded p-0.5"
              >
                <X className="w-2.5 h-2.5" />
              </button>
              <span className="truncate">{tab.title}</span>
            </div>
          ))}
        </div>
      )}

      {/* Viewport */}
      <div className="flex-1 overflow-y-auto mac-scrollbar flex flex-col">
        {currentUrl === 'start://' ? (
          <div className="max-w-2xl w-full mx-auto px-8 py-10 space-y-9">
            <div>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-[14px] font-semibold text-neutral-700 dark:text-neutral-300">Favorites</h2>
                <span className="text-[11px] text-neutral-500">Type any URL, search query, or index.html above</span>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-5">
                {bookmarks.map((bm) => (
                  <div key={bm.id} className="group relative flex flex-col items-center">
                    <button
                      type="button"
                      onClick={() => navigate(bm.url)}
                      className="flex flex-col items-center gap-2"
                    >
                      <div
                        className="w-14 h-14 rounded-xl flex items-center justify-center text-white text-[20px] font-semibold shadow-sm group-hover:scale-105 transition-transform"
                        style={{ backgroundColor: bm.color }}
                      >
                        {bm.label[0]?.toUpperCase() || 'W'}
                      </div>
                      <span className="text-[11.5px] text-neutral-700 dark:text-neutral-300 truncate max-w-[84px]">
                        {bm.label}
                      </span>
                    </button>
                    {bookmarks.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Remove ${bm.label}`}
                        onClick={() => onRemoveBookmark(bm.id)}
                        className="absolute -top-1 right-2 w-4 h-4 rounded-full bg-neutral-700 text-white opacity-0 group-hover:opacity-100 flex items-center justify-center"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {htmlProjects.length > 0 && (
              <div className="pt-4 border-t border-black/10 dark:border-white/10">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-[14px] font-semibold text-neutral-700 dark:text-neutral-300 flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    Local Live Preview
                  </h2>
                  <span className="text-[11px] text-neutral-500">Auto-reloads as you edit in VS Code</span>
                </div>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  {htmlProjects.map((htmlFile) => (
                    <button
                      key={htmlFile.id}
                      type="button"
                      onClick={() => navigate(`local-file://${htmlFile.id}`)}
                      className="flex items-center gap-3 p-2.5 rounded-xl bg-neutral-100 dark:bg-white/[0.06] hover:bg-[var(--mac-accent)]/12 border border-black/5 dark:border-white/10 text-left transition-colors"
                    >
                      <div className="w-9 h-9 rounded-lg bg-[var(--mac-accent)]/15 text-[var(--mac-accent)] flex items-center justify-center shrink-0">
                        <FileCode2 className="w-4.5 h-4.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-semibold truncate">{htmlFile.name}</div>
                        <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                          {getFileBreadcrumbPath(htmlFile, files)}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-4 border-t border-black/10 dark:border-white/10">
              <h2 className="text-[14px] font-semibold mb-3 text-neutral-700 dark:text-neutral-300">Quick Search</h2>
              <div className="flex flex-wrap gap-2">
                {['Webintosh', 'Santa Catalina Island', 'Unix shell', 'Operating system'].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => navigate(q)}
                    className="px-3 py-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-[12.5px] flex items-center gap-1.5"
                  >
                    <Globe className="w-3.5 h-3.5 text-[var(--mac-accent)]" />
                    {q}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : isLocalFileUrl ? (
          localFile ? (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="px-3 py-1.5 bg-neutral-100 dark:bg-[#252528] border-b border-black/10 dark:border-white/10 text-[11px] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      autoReload ? 'bg-emerald-500 animate-pulse' : 'bg-neutral-400'
                    }`}
                  />
                  <span className="font-semibold text-neutral-700 dark:text-neutral-200 shrink-0">
                    Live Preview
                  </span>
                  <span className="text-neutral-500 dark:text-neutral-400 truncate">
                    {getFileBreadcrumbPath(localFile, files)}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {localIsHtml && (
                    <label className="flex items-center gap-1 text-neutral-600 dark:text-neutral-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoReload}
                        onChange={(e) => setAutoReload(e.target.checked)}
                        className="accent-[var(--mac-accent)]"
                      />
                      <span>Live Sync</span>
                    </label>
                  )}
                  {onOpenInVSCode && (
                    <button
                      type="button"
                      onClick={() => onOpenInVSCode(localFile.id)}
                      className="px-2 py-0.5 rounded bg-[var(--mac-accent)] hover:bg-[var(--mac-accent-hover)] text-white font-medium flex items-center gap-1"
                    >
                      <Code2 className="w-3 h-3" />
                      <span>Edit in VS Code</span>
                    </button>
                  )}
                </div>
              </div>

              {localIsHtml ? (
                <iframe
                  key={`${localFile.id}-${reloadKey}`}
                  title={localFile.name}
                  sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                  srcDoc={liveLocalSrcDoc}
                  className="flex-1 w-full bg-white border-0"
                />
              ) : localIsImage ? (
                <div className="flex-1 overflow-auto flex items-center justify-center p-6 bg-[#18181b]">
                  {localFile.name.toLowerCase().endsWith('.svg') && localFile.content ? (
                    <div
                      className="max-w-full max-h-full bg-white p-4 rounded-lg shadow"
                      dangerouslySetInnerHTML={{ __html: localFile.content }}
                    />
                  ) : localFile.imageSrc ? (
                    <img
                      src={localFile.imageSrc}
                      alt={localFile.name}
                      className="max-w-full max-h-full object-contain rounded shadow-lg"
                    />
                  ) : null}
                </div>
              ) : localIsPdf && localFile.pdfDataUrl ? (
                <iframe
                  title={localFile.name}
                  src={localFile.pdfDataUrl}
                  className="flex-1 w-full bg-white border-0"
                />
              ) : (
                <pre className="flex-1 p-5 overflow-auto font-mono text-[12.5px] whitespace-pre-wrap bg-white dark:bg-[#1e1e20]">
                  {(liveDrafts && liveDrafts[localFile.id]) ?? localFile.content ?? ''}
                </pre>
              )}
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-neutral-500 gap-2">
              <div className="text-[14px] font-semibold">Local file not found</div>
              <button
                type="button"
                onClick={() => navigate('start://')}
                className="text-[12px] text-[var(--mac-accent)] hover:underline"
              >
                Return to Favorites
              </button>
            </div>
          )
        ) : currentUrl.startsWith('search://') ? (
          <div className="max-w-2xl w-full mx-auto p-8 space-y-5">
            <div>
              <div className="text-[11.5px] text-neutral-500">Live Wikipedia Search</div>
              <h1 className="text-[24px] font-semibold">{currentUrl.replace('search://', '')}</h1>
            </div>
            {wikiLoading ? (
              <div className="text-[13px] text-neutral-500">Searching…</div>
            ) : wikiError ? (
              <div className="p-4 rounded-lg bg-amber-500/10 text-amber-800 dark:text-amber-300 text-[13px]">
                {wikiError}
              </div>
            ) : wikiResults.length === 0 ? (
              <div className="text-[13px] text-neutral-500">No articles found.</div>
            ) : (
              <div className="space-y-4">
                {wikiResults.map((hit) => (
                  <button
                    key={hit.url}
                    type="button"
                    onClick={() => navigate(hit.url)}
                    className="block w-full text-left p-4 rounded-xl bg-neutral-100/75 dark:bg-white/5 hover:bg-neutral-200/60 dark:hover:bg-white/10"
                  >
                    <div className="text-[15px] font-semibold text-[var(--mac-accent)]">{hit.title}</div>
                    <div className="text-[12.5px] text-neutral-600 dark:text-neutral-300 mt-1 leading-relaxed">
                      {hit.snippet}…
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : currentUrl === 'apple://catalina' ? (
          <div>
            <div className="relative h-64 overflow-hidden bg-black flex flex-col justify-end p-8 text-white">
              <div className="text-[12px] opacity-75">Webintosh 10.15 · Build 19A583</div>
              <h1 className="text-[36px] font-semibold tracking-tight">Webintosh</h1>
            </div>
            <div className="max-w-2xl mx-auto p-8 space-y-4 text-[14px] leading-relaxed">
              <p>
                This workspace focuses on real desktop utilities: Finder, Launchpad, Safari, VS Code, Terminal, and System Monitor.
              </p>
              <p className="text-neutral-600 dark:text-neutral-300">
                Try editing <code className="px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10 font-mono text-[12px]">Documents/Projects/index.html</code> in VS Code and previewing it live right in Safari.
              </p>
            </div>
          </div>
        ) : currentUrl === 'web://weather' ? (
          <div className="max-w-xl mx-auto p-10 space-y-6 w-full">
            <div className="rounded-xl p-6 bg-gradient-to-br from-sky-500 to-blue-700 text-white">
              <div className="text-[14px] opacity-85">{weatherData?.label || 'Avalon, Catalina Island'}</div>
              <div className="text-[58px] font-extralight leading-tight tabular-nums">
                {weatherData ? `${weatherData.temp}°F` : '68°F'}
              </div>
              <div className="text-[14px]">Wind: {weatherData ? `${weatherData.wind} mph` : '8 mph'}</div>
            </div>
          </div>
        ) : currentUrl === 'web://mdn' ? (
          <div className="max-w-2xl mx-auto p-8 space-y-4 text-[13.5px]">
            <h1 className="text-[24px] font-semibold">Terminal &amp; Web Quick Reference</h1>
            <div className="grid sm:grid-cols-2 gap-3">
              {[
                ['ls -la', 'List files with permissions and sizes'],
                ['cat <file>', 'Display file contents'],
                ['echo "text" > f', 'Write text directly into a file'],
                ['grep <pat> <file>', 'Search text lines inside a file'],
                ['tree', 'Display full folder hierarchy'],
                ['top / ps', 'Inspect running OS processes'],
              ].map(([cmd, desc]) => (
                <div key={cmd} className="p-3 rounded-lg bg-neutral-100 dark:bg-white/5">
                  <div className="font-mono font-semibold text-[12px] text-[var(--mac-accent)]">{cmd}</div>
                  <div className="text-[12px] text-neutral-500 mt-0.5">{desc}</div>
                </div>
              ))}
            </div>
          </div>
        ) : isExternalUrl ? (
          isAndroidNative ? (
            <div ref={nativeViewportRef} data-safari-native-viewport className="flex-1 w-full min-h-0 bg-white" />
          ) : (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="px-3 py-1.5 bg-neutral-100 dark:bg-neutral-800 border-b border-black/10 dark:border-white/10 text-[11px] text-neutral-500 flex items-center justify-between gap-2">
                <span className="truncate">Viewing {currentUrl} (Iframe Engine with CORS)</span>
                <a
                  href={currentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--mac-accent)] hover:underline whitespace-nowrap shrink-0 flex items-center gap-1"
                >
                  Open directly <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <iframe
                key={`${currentUrl}-${reloadKey}`}
                src={currentUrl}
                title={activeTab.title}
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                className="flex-1 w-full bg-white border-0"
              />
            </div>
          )
        ) : null}
      </div>
    </div>
  );
};
