import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Plus, Search, Settings } from 'lucide-react';
import { AppId } from '../../types/os';
import { APPS, MAX_DOCK_APPS } from '../../data/initialData';
import { AppIcon } from '../icons/CatalinaIcons';
import { getAppName, I18N, LangCode } from '../../utils/i18n';
import { ContextMenuItem } from './DesktopContextMenu';
import { clientToStage, rectToStage } from '../../utils/viewport';
import { AndroidInstalledApp, getAndroidLauncherBridge } from '../../utils/androidBridge';

interface LaunchpadProps {
  open: boolean;
  lang: LangCode;
  dockApps: AppId[];
  dockStyle?: 'docked' | 'floating';
  onClose: () => void;
  onOpenApp: (appId: AppId) => void;
  onAddToDock: (appId: AppId, insertIndex?: number) => void;
  onRemoveFromDock: (appId: AppId) => void;
  onShowContextMenu?: (x: number, y: number, items: ContextMenuItem[]) => void;
}

export const Launchpad: React.FC<LaunchpadProps> = ({
  open,
  lang,
  dockApps,
  dockStyle = 'docked',
  onClose,
  onOpenApp,
  onAddToDock,
  onRemoveFromDock,
  onShowContextMenu,
}) => {
  const t = I18N[lang];
  const ja = lang === 'ja';
  const androidLauncher = useMemo(() => getAndroidLauncherBridge(), []);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'all' | 'mac' | 'android'>('all');
  const [androidApps, setAndroidApps] = useState<AndroidInstalledApp[]>([]);
  const [mounted, setMounted] = useState(open);
  const [dragState, setDragState] = useState<{
    appId: AppId;
    stageX: number;
    stageY: number;
    overDockBar: boolean;
    insertIndex: number | null;
  } | null>(null);
  const suppressClickAppRef = useRef<AppId | null>(null);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setQuery('');
      setDragState(null);
      if (androidLauncher) {
        try {
          const parsed = JSON.parse(androidLauncher.getInstalledAppsJson()) as AndroidInstalledApp[];
          setAndroidApps(Array.isArray(parsed) ? parsed : []);
        } catch {
          setAndroidApps([]);
        }
      }
      return;
    }
    if (mounted) {
      setDragState(null);
      const timer = window.setTimeout(() => setMounted(false), 230);
      return () => window.clearTimeout(timer);
    }
  }, [open, mounted, androidLauncher]);

  if (!mounted) return null;

  const q = query.trim().toLowerCase();
  const list =
    androidLauncher && tab === 'android'
      ? []
      : APPS.filter((a) => {
          if (a.id === 'launchpad') return false;
          const locName = getAppName(a.id, lang).toLowerCase();
          return a.name.toLowerCase().includes(q) || locName.includes(q);
        });

  const filteredAndroidApps =
    androidLauncher && tab !== 'mac'
      ? androidApps.filter(
          (app) =>
            !q ||
            app.label.toLowerCase().includes(q) ||
            app.packageName.toLowerCase().includes(q)
        )
      : [];

  const handleStartIconMouseDown = (e: React.MouseEvent<HTMLButtonElement>, appId: AppId) => {
    if (e.button !== 0) return;
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    let dragging = false;

    const computeDockTarget = (clientX: number, clientY: number) => {
      const dockEl = document.querySelector<HTMLElement>('[data-launchpad-dock-bar="true"]');
      if (!dockEl) return { overDockBar: false, insertIndex: null };
      const barRect = dockEl.getBoundingClientRect();
      const hitTop = barRect.top - 22;
      const overDockBar =
        clientX >= barRect.left - 18 &&
        clientX <= barRect.right + 18 &&
        clientY >= hitTop &&
        clientY <= barRect.bottom + 20;
      if (!overDockBar) return { overDockBar: false, insertIndex: null };

      const slotEls = Array.from(dockEl.querySelectorAll<HTMLElement>('[data-launchpad-dock-idx]'));
      const stagePt = clientToStage(clientX, clientY);
      let idx = slotEls.length;
      for (const el of slotEls) {
        const i = Number(el.dataset.launchpadDockIdx);
        const r = rectToStage(el.getBoundingClientRect());
        if (stagePt.x < r.left + r.width / 2) {
          idx = i;
          break;
        }
      }
      // Keep Finder anchored at index 0
      return { overDockBar: true, insertIndex: Math.max(1, idx) };
    };

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startClientX;
      const dy = ev.clientY - startClientY;
      if (!dragging && Math.hypot(dx, dy) < 7) return;
      dragging = true;
      suppressClickAppRef.current = appId;
      const pt = clientToStage(ev.clientX, ev.clientY);
      const target = computeDockTarget(ev.clientX, ev.clientY);
      setDragState({
        appId,
        stageX: pt.x,
        stageY: pt.y,
        overDockBar: target.overDockBar,
        insertIndex: target.insertIndex,
      });
    };

    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (dragging) {
        const target = computeDockTarget(ev.clientX, ev.clientY);
        if (target.overDockBar) {
          onAddToDock(appId, target.insertIndex ?? undefined);
        }
        setDragState(null);
        window.setTimeout(() => {
          if (suppressClickAppRef.current === appId) {
            suppressClickAppRef.current = null;
          }
        }, 50);
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleIconContextMenu = (e: React.MouseEvent<HTMLButtonElement>, appId: AppId) => {
    e.preventDefault();
    e.stopPropagation();
    const label = getAppName(appId, lang);
    const inDock = dockApps.includes(appId);
    const pt = clientToStage(e.clientX, e.clientY);
    onShowContextMenu?.(pt.x, pt.y, [
      {
        label: ja ? `${label}を開く` : `Open ${label}`,
        action: () => {
          onClose();
          onOpenApp(appId);
        },
      },
      { divider: true },
      inDock
        ? appId === 'finder'
          ? { label: t.inDockBadge, disabled: true }
          : {
              label: t.removeFromDock,
              action: () => onRemoveFromDock(appId),
            }
        : {
            label: t.addToDock,
            disabled: dockApps.length >= MAX_DOCK_APPS,
            action: () => onAddToDock(appId),
          },
    ]);
  };

  const handleAndroidAppContextMenu = (
    e: React.MouseEvent<HTMLButtonElement>,
    app: AndroidInstalledApp
  ) => {
    if (!androidLauncher) return;
    e.preventDefault();
    e.stopPropagation();
    const pt = clientToStage(e.clientX, e.clientY);
    onShowContextMenu?.(pt.x, pt.y, [
      {
        label: ja ? `${app.label}を開く` : `Open ${app.label}`,
        action: () => {
          onClose();
          androidLauncher.launchApp(app.packageName);
        },
      },
      {
        label: ja ? 'アプリ情報' : 'App Info',
        action: () => {
          onClose();
          androidLauncher.openAppInfo(app.packageName);
        },
      },
    ]);
  };

  return (
    <div
      onClick={() => {
        if (dragState) return;
        onClose();
      }}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
      tabIndex={-1}
      className={`fixed inset-0 z-[940] bg-black/35 backdrop-blur-[32px] flex flex-col items-center pt-12 pb-24 px-8 select-none ${
        open ? 'animate-mac-launchpad-in pointer-events-auto' : 'animate-mac-launchpad-out pointer-events-none'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`flex flex-wrap items-center justify-center gap-3 shrink-0 ${
          androidLauncher ? 'mb-6' : 'mb-10'
        }`}
      >
        <div className="w-64 flex items-center gap-2 px-3 h-7 rounded-[6px] bg-white/15 border border-white/25 text-white">
          <Search className="w-3.5 h-3.5 text-white/75" />
          <input
            type="text"
            autoFocus={!androidLauncher}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.search}
            className="flex-1 bg-transparent text-[13px] outline-none placeholder:text-white/65"
          />
        </div>

        {androidLauncher && (
          <div className="flex items-center gap-2">
            <div className="flex items-center p-0.5 rounded-[6px] bg-white/15 border border-white/25 text-[11.5px] text-white">
              {([
                { id: 'all', label: ja ? 'すべて' : 'All' },
                { id: 'mac', label: ja ? 'Macアプリ' : 'Mac Apps' },
                { id: 'android', label: ja ? 'Androidアプリ' : 'Android Apps' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTab(opt.id)}
                  className={`px-2.5 py-0.5 rounded-[4px] transition-colors ${
                    tab === opt.id ? 'bg-white/25 font-semibold' : 'text-white/80 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                androidLauncher.openAndroidSettings();
              }}
              title={ja ? 'Android設定' : 'Android Settings'}
              className="h-7 px-2.5 rounded-[6px] bg-white/15 border border-white/25 text-white text-[11.5px] flex items-center gap-1 hover:bg-white/25"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>{ja ? '設定' : 'Settings'}</span>
            </button>
          </div>
        )}
      </div>

      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[860px] flex flex-wrap items-center justify-center gap-x-10 gap-y-8 pt-4 overflow-y-auto mac-scrollbar"
      >
        {list.map((app) => {
          const name = getAppName(app.id, lang);
          const inDock = dockApps.includes(app.id);
          const isBeingDragged = dragState?.appId === app.id;
          return (
            <div key={app.id} className="relative group flex flex-col items-center gap-2">
              <button
                type="button"
                onMouseDown={(e) => handleStartIconMouseDown(e, app.id)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (suppressClickAppRef.current === app.id) {
                    suppressClickAppRef.current = null;
                    return;
                  }
                  onClose();
                  onOpenApp(app.id);
                }}
                onContextMenu={(e) => handleIconContextMenu(e, app.id)}
                className={`flex flex-col items-center gap-2 focus:outline-none cursor-default transition-opacity ${
                  isBeingDragged ? 'opacity-30 scale-95' : ''
                }`}
              >
                <div className="transition-transform duration-150 group-hover:scale-105 group-active:scale-95 drop-shadow-[0_6px_12px_rgba(0,0,0,0.4)]">
                  <AppIcon appId={app.id} size={68} />
                </div>
                <span className="text-[12.5px] font-medium text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)] whitespace-nowrap">
                  {name}
                </span>
              </button>

              {/* Quick hover toggle to add/remove from Dock without launching */}
              {app.id !== 'finder' && !dragState && (() => {
                const dockFull = !inDock && dockApps.length >= MAX_DOCK_APPS;
                return (
                  <button
                    type="button"
                    title={inDock ? t.removeFromDock : dockFull ? t.dockFullToast(MAX_DOCK_APPS) : t.addToDock}
                    aria-label={inDock ? t.removeFromDock : dockFull ? t.dockFullToast(MAX_DOCK_APPS) : t.addToDock}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (inDock) onRemoveFromDock(app.id);
                      else onAddToDock(app.id);
                    }}
                    className={`absolute -top-1.5 right-0 w-5 h-5 rounded-full flex items-center justify-center border shadow-md transition-all cursor-default opacity-0 group-hover:opacity-100 ${
                      inDock
                        ? 'bg-[var(--mac-accent)] text-white border-white/60 hover:bg-red-500'
                        : dockFull
                        ? 'bg-neutral-900/60 text-white/45 border-white/20'
                        : 'bg-neutral-900/80 text-white border-white/40 hover:bg-[var(--mac-accent)]'
                    }`}
                  >
                    {inDock ? <Check className="w-3 h-3" strokeWidth={2.8} /> : <Plus className="w-3 h-3" strokeWidth={2.6} />}
                  </button>
                );
              })()}
            </div>
          );
        })}

        {filteredAndroidApps.map((app) => (
          <div key={app.packageName} className="relative group flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
                androidLauncher?.launchApp(app.packageName);
              }}
              onContextMenu={(e) => handleAndroidAppContextMenu(e, app)}
              className="flex flex-col items-center gap-2 focus:outline-none cursor-default w-[84px]"
            >
              <div className="transition-transform duration-150 group-hover:scale-105 group-active:scale-95 drop-shadow-[0_6px_12px_rgba(0,0,0,0.4)]">
                {app.icon ? (
                  <img
                    src={app.icon}
                    alt={app.label}
                    className="w-[68px] h-[68px] rounded-[16px] object-cover"
                  />
                ) : (
                  <div className="w-[68px] h-[68px] rounded-[16px] bg-neutral-700 text-white flex items-center justify-center font-semibold text-2xl">
                    {app.label.slice(0, 1).toUpperCase()}
                  </div>
                )}
              </div>
              <span className="text-[12px] font-medium text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)] line-clamp-2 text-center leading-tight">
                {app.label}
              </span>
            </button>
          </div>
        ))}
      </div>

      {/* Live Dock Drop Target Bar shown while dragging an app out of Launchpad */}
      {dragState && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed bottom-0 left-0 right-0 flex flex-col items-center gap-2 pb-1.5 pointer-events-none z-[960]"
        >
          <div
            className={`px-3 py-1 rounded-full text-[11.5px] font-medium transition-colors shadow-lg ${
              dragState.overDockBar
                ? 'bg-[var(--mac-accent)] text-white'
                : 'bg-neutral-900/80 text-white/90 border border-white/20'
            }`}
          >
            {t.dropToAddToDock}
          </div>
          <div
            data-launchpad-dock-bar="true"
            className={`flex items-end gap-1.5 px-2.5 pt-1.5 pb-1.5 transition-all ${
              dockStyle === 'floating'
                ? 'mac-dock-floating rounded-[16px] mb-1.5'
                : 'mac-dock rounded-t-[8px]'
            } ${
              dragState.overDockBar ? 'ring-2 ring-[var(--mac-accent)] scale-[1.03]' : 'opacity-90'
            }`}
          >
            {dockApps.map((id, idx) => (
              <div
                key={id}
                data-launchpad-dock-idx={idx}
                className={`w-10 h-10 flex items-center justify-center transition-transform ${
                  dragState.overDockBar && dragState.insertIndex === idx ? 'translate-x-2' : ''
                }`}
              >
                <AppIcon appId={id} size={40} />
              </div>
            ))}
            {dragState.overDockBar && !dockApps.includes(dragState.appId) && dockApps.length < MAX_DOCK_APPS && (
              <div className="w-10 h-10 rounded-lg border-2 border-dashed border-[var(--mac-accent)] bg-[var(--mac-accent)]/20 flex items-center justify-center">
                <Plus className="w-4 h-4 text-white" />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Dragging ghost */}
      {dragState && (
        <div
          className="fixed pointer-events-none z-[970] -translate-x-1/2 -translate-y-1/2 drop-shadow-[0_14px_24px_rgba(0,0,0,0.55)]"
          style={{ left: dragState.stageX, top: dragState.stageY }}
        >
          <AppIcon appId={dragState.appId} size={74} />
        </div>
      )}
    </div>
  );
};
