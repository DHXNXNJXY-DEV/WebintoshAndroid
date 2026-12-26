import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Folder, Search } from 'lucide-react';
import { AppId, FileItem } from '../../types/os';
import { APPS } from '../../data/initialData';
import { AppIcon } from '../icons/CatalinaIcons';
import { getAppName, getFolderLabel, I18N, LangCode } from '../../utils/i18n';
import { AndroidInstalledApp, getAndroidLauncherBridge } from '../../utils/androidBridge';

interface SpotlightProps {
  open: boolean;
  lang: LangCode;
  files: FileItem[];
  onClose: () => void;
  onOpenApp: (appId: AppId, payload?: Record<string, unknown>) => void;
  onOpenFile: (file: FileItem) => void;
}

interface SearchHit {
  id: string;
  label: string;
  subtitle: string;
  kind: 'app' | 'file' | 'calc' | 'android-app';
  appId?: AppId;
  file?: FileItem;
  androidApp?: AndroidInstalledApp;
}

function tryEvalMath(expr: string): string | null {
  const cleaned = expr.trim();
  if (!cleaned || !/^[0-9+\-*/().\s%^]+$/.test(cleaned) || !/[+\-*/%^]/.test(cleaned)) return null;
  try {
    const result = Function(`"use strict"; return (${cleaned.replace(/\^/g, '**')});`)();
    if (typeof result === 'number' && Number.isFinite(result)) {
      return Number.isInteger(result) ? result.toLocaleString() : result.toFixed(6).replace(/\.?0+$/, '');
    }
    return null;
  } catch {
    return null;
  }
}

export const Spotlight: React.FC<SpotlightProps> = ({
  open,
  lang,
  files,
  onClose,
  onOpenApp,
  onOpenFile,
}) => {
  const t = I18N[lang];
  const androidLauncher = useMemo(() => getAndroidLauncherBridge(), []);
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [mounted, setMounted] = useState(open);
  const [androidApps, setAndroidApps] = useState<AndroidInstalledApp[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setQuery('');
      setSelectedIdx(0);
      if (androidLauncher) {
        try {
          const parsed = JSON.parse(androidLauncher.getInstalledAppsJson()) as AndroidInstalledApp[];
          setAndroidApps(Array.isArray(parsed) ? parsed : []);
        } catch {
          setAndroidApps([]);
        }
      }
      const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
      return () => window.clearTimeout(timer);
    }
    if (mounted) {
      const timer = window.setTimeout(() => setMounted(false), 170);
      return () => window.clearTimeout(timer);
    }
  }, [open, mounted, androidLauncher]);

  const results = useMemo<SearchHit[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return APPS.filter((a) => a.id !== 'launchpad').map((app) => ({
        id: `app-${app.id}`,
        label: getAppName(app.id, lang),
        subtitle: t.application,
        kind: 'app',
        appId: app.id,
      }));
    }

    const hits: SearchHit[] = [];
    const mathRes = tryEvalMath(query);
    if (mathRes !== null) {
      hits.push({
        id: 'calc-res',
        label: mathRes,
        subtitle: `${query.trim()} =`,
        kind: 'calc',
      });
    }

    APPS.filter((a) => {
      const loc = getAppName(a.id, lang).toLowerCase();
      return a.name.toLowerCase().includes(q) || loc.includes(q) || a.category.toLowerCase().includes(q);
    }).forEach((a) =>
      hits.push({
        id: `app-${a.id}`,
        label: getAppName(a.id, lang),
        subtitle: t.application,
        kind: 'app',
        appId: a.id,
      })
    );

    if (androidLauncher) {
      androidApps
        .filter(
          (a) =>
            a.label.toLowerCase().includes(q) || a.packageName.toLowerCase().includes(q)
        )
        .slice(0, 6)
        .forEach((a) =>
          hits.push({
            id: `android-app-${a.packageName}`,
            label: a.label,
            subtitle: lang === 'ja' ? 'Androidアプリ' : 'Android App',
            kind: 'android-app',
            androidApp: a,
          })
        );
    }

    files
      .filter((f) => f.parentId !== 'trash' && f.name.toLowerCase().includes(q))
      .slice(0, 6)
      .forEach((f) =>
        hits.push({
          id: `file-${f.id}`,
          label: f.name,
          subtitle: `${t.file} · ${getFolderLabel(f.parentId, lang, f.parentId)}`,
          kind: 'file',
          file: f,
        })
      );

    return hits.slice(0, 10);
  }, [query, files, lang, t.application, t.file, androidLauncher, androidApps]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  if (!mounted) return null;

  const activate = (hit: SearchHit | undefined) => {
    if (!hit) return;
    if (hit.kind === 'android-app' && hit.androidApp && androidLauncher) {
      androidLauncher.launchApp(hit.androidApp.packageName);
    } else if (hit.kind === 'file' && hit.file) {
      onOpenFile(hit.file);
    } else if (hit.appId) {
      onOpenApp(hit.appId);
    }
    onClose();
  };

  return (
    <div
      className={`fixed inset-0 z-[980] flex items-start justify-center pt-[130px] ${
        open ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
      onMouseDown={onClose}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className={`mac-popover w-[620px] max-w-[92%] rounded-[11px] overflow-hidden border border-black/15 dark:border-white/15 ${
          open ? 'animate-mac-spotlight-in' : 'animate-mac-spotlight-out'
        }`}
      >
        <div className="flex items-center gap-3 px-4 h-[54px]">
          <Search className="w-5 h-5 text-neutral-500 shrink-0" strokeWidth={2} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(results.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') activate(results[selectedIdx]);
            }}
            placeholder={t.spotlightPlaceholder}
            className="flex-1 bg-transparent text-[20px] font-light text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 outline-none"
          />
        </div>

        {results.length > 0 && (
          <div className="border-t border-black/10 dark:border-white/10 py-1.5 max-h-[320px] overflow-y-auto mac-scrollbar">
            {results.map((hit, idx) => (
              <button
                key={hit.id}
                type="button"
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => activate(hit)}
                className={`w-full px-4 py-2 flex items-center gap-3 text-left ${
                  idx === selectedIdx
                    ? 'bg-[var(--mac-accent)] text-white'
                    : 'text-neutral-900 dark:text-neutral-100'
                }`}
              >
                <div className="w-7 h-7 flex items-center justify-center shrink-0">
                  {hit.kind === 'android-app' && hit.androidApp?.icon ? (
                    <img
                      src={hit.androidApp.icon}
                      alt={hit.label}
                      className="w-[26px] h-[26px] rounded-[6px] object-cover"
                    />
                  ) : hit.kind === 'file' ? (
                    hit.file?.kind === 'folder' ? <Folder className="w-5 h-5" /> : <FileText className="w-5 h-5" />
                  ) : hit.appId ? (
                    <AppIcon appId={hit.appId} size={26} />
                  ) : (
                    <Search className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className={`text-[14px] truncate ${hit.kind === 'calc' ? 'font-semibold text-[18px]' : 'font-medium'}`}>
                    {hit.label}
                  </div>
                  <div className={`text-[11px] truncate ${idx === selectedIdx ? 'text-white/80' : 'text-neutral-500'}`}>
                    {hit.subtitle}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
