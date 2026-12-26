import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight, LayoutGrid, Layers, Minimize2, X } from 'lucide-react';
import { AppId, FileItem, OSSettings, WindowState } from '../../types/os';
import { APPS, DEFAULT_DOCK_APPS, MAX_DOCK_APPS } from '../../data/initialData';
import { AppIcon, DownloadsFolderIcon, FolderIcon, TrashIcon } from '../icons/CatalinaIcons';
import { getAppName, I18N, LangCode } from '../../utils/i18n';
import { ContextMenuItem } from './DesktopContextMenu';
import { AppPreviewThumbnail, DockMinimizedTile } from './AppPreviewCard';
import { clientToStage, getViewportScale, rectToStage, STAGE_HEIGHT, STAGE_WIDTH } from '../../utils/viewport';
import { captureExternalDrop, ExternalDropSnapshot } from '../../utils/externalDrop';
import { prefetchOfficeApp } from '../apps/office/officeConfig';

interface DockProps {
  settings: OSSettings;
  lang: LangCode;
  entered?: boolean;
  openAppIds: AppId[];
  windows?: WindowState[];
  bouncingAppId: AppId | null;
  trashCount: number;
  downloads: FileItem[];
  onLaunchApp: (appId: AppId) => void;
  onFocusWindow?: (winId: string) => void;
  onCloseWindow?: (winId: string) => void;
  onOpenMissionControl?: () => void;
  onOpenFolder: (folderId: string) => void;
  onOpenFile: (file: FileItem) => void;
  onCloseApp?: (appId: AppId) => void;
  onMinimizeApp?: (appId: AppId) => void;
  onEmptyTrash?: () => void;
  onMoveToTrash?: (fileId: string) => void;
  onToggleAutoHide?: () => void;
  onToggleMagnification?: () => void;
  onChangeDockStyle?: (style: 'docked' | 'floating') => void;
  onOpenDockPrefs?: () => void;
  onReorderDockApps?: (nextDockApps: AppId[]) => void;
  onRemoveDockApp?: (appId: AppId) => void;
  onAddDockApp?: (appId: AppId) => void;
  onShowContextMenu?: (x: number, y: number, items: ContextMenuItem[]) => void;
  onDropExternalFiles?: (targetFolderId: string, files: ExternalDropSnapshot | File[]) => void;
  onDropExternalFilesOnApp?: (appId: AppId, files: ExternalDropSnapshot | File[]) => void;
  onDropFilesOnApp?: (appId: AppId, fileIds: string[]) => void;
  onCopyFilesToFolder?: (targetFolderId: string, fileIds: string[]) => void;
  externalHoverTarget?: { type: 'app'; appId: AppId } | { type: 'downloads' } | { type: 'trash' } | null;
}

const MacFileThumb: React.FC<{ file: FileItem; size?: 'sm' | 'md' }> = ({ file, size = 'md' }) => {
  const isSm = size === 'sm';
  if (file.kind === 'image' && file.imageSrc) {
    return (
      <img
        src={file.imageSrc}
        alt={file.name}
        referrerPolicy="no-referrer"
        className={`${isSm ? 'w-10 h-10' : 'w-12 h-12'} object-cover rounded-[5px] shadow-[0_3px_10px_rgba(0,0,0,0.45)] ring-1 ring-white/25 bg-neutral-900`}
      />
    );
  }
  if (file.kind === 'folder') {
    return (
      <div className="drop-shadow-[0_3px_8px_rgba(0,0,0,0.45)]">
        <FolderIcon size={isSm ? 40 : 48} />
      </div>
    );
  }

  const ext = file.name.includes('.') ? file.name.split('.').pop()?.toUpperCase().slice(0, 4) || 'FILE' : 'FILE';
  const badgeColor =
    ext === 'TXT'
      ? '#007aff'
      : ext === 'PDF'
      ? '#e53935'
      : ext === 'MD' || ext === 'JS' || ext === 'TS' || ext === 'HTML' || ext === 'CSS' || ext === 'JSON'
      ? '#10b981'
      : ext === 'DOC' || ext === 'DOCX'
      ? '#2b579a'
      : ext === 'XLS' || ext === 'XLSX' || ext === 'CSV'
      ? '#217346'
      : ext === 'PPT' || ext === 'PPTX'
      ? '#d24726'
      : '#64748b';

  const previewLines = (file.content || '')
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .slice(0, 5);

  return (
    <div
      className={`relative ${isSm ? 'w-[34px] h-[42px]' : 'w-[42px] h-[52px]'} rounded-[3px] bg-gradient-to-b from-white to-[#f1f2f5] border border-black/15 shadow-[0_4px_10px_rgba(0,0,0,0.38)] overflow-hidden flex flex-col justify-between p-1.5 mac-doc-dogear shrink-0`}
    >
      {/* Dog-ear fold corner */}
      <div
        className="absolute top-0 right-0 w-[10px] h-[10px] bg-gradient-to-bl from-black/12 via-[#e4e6eb] to-[#d5d8df] shadow-[-1px_1px_2px_rgba(0,0,0,0.12)]"
        aria-hidden="true"
      />
      <div className="space-y-[2.5px] mt-0.5 overflow-hidden">
        {previewLines.length > 0 ? (
          previewLines.map((line, i) => (
            <div
              key={i}
              className="h-[1.8px] rounded-full bg-neutral-400/75"
              style={{ width: `${Math.min(100, Math.max(42, line.trim().length * 3.8))}%` }}
            />
          ))
        ) : (
          <>
            <div className="h-[2px] w-4/5 rounded-full bg-neutral-300" />
            <div className="h-[2px] w-full rounded-full bg-neutral-300" />
            <div className="h-[2px] w-3/5 rounded-full bg-neutral-300" />
          </>
        )}
      </div>
      <div
        className="w-full py-[1px] rounded-[2px] text-[6.5px] font-bold tracking-[0.04em] text-white text-center leading-none"
        style={{ backgroundColor: badgeColor }}
      >
        {ext}
      </div>
    </div>
  );
};

export const Dock: React.FC<DockProps> = ({
  settings,
  lang,
  entered = true,
  openAppIds,
  windows = [],
  bouncingAppId,
  trashCount,
  downloads,
  onLaunchApp,
  onFocusWindow,
  onCloseWindow,
  onOpenMissionControl,
  onOpenFolder,
  onOpenFile,
  onCloseApp,
  onMinimizeApp,
  onEmptyTrash,
  onMoveToTrash,
  onToggleAutoHide,
  onToggleMagnification,
  onChangeDockStyle,
  onOpenDockPrefs,
  onReorderDockApps,
  onRemoveDockApp,
  onAddDockApp,
  onShowContextMenu,
  onDropExternalFiles,
  onDropExternalFilesOnApp,
  onDropFilesOnApp,
  onCopyFilesToFolder,
  externalHoverTarget,
}) => {
  const t = I18N[lang];
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [mouseX, setMouseX] = useState<number | null>(null);
  const [tooltip, setTooltip] = useState<{ label: string; left: number } | null>(null);
  const [preview, setPreview] = useState<{ appId: AppId; left: number } | null>(null);
  const [stackOpen, setStackOpen] = useState(false);
  const [stackVisible, setStackVisible] = useState(false);
  const [stackExpanded, setStackExpanded] = useState(false);
  const [stackView, setStackView] = useState<'fan' | 'grid'>('fan');
  const [anchor, setAnchor] = useState<{ cx: number; bottom: number }>({ cx: 900, bottom: 72 });
  const [autoHideVisible, setAutoHideVisible] = useState(false);
  const [trashDragOver, setTrashDragOver] = useState(false);
  const [downloadsDragOver, setDownloadsDragOver] = useState(false);
  const [dragOverAppId, setDragOverAppId] = useState<AppId | null>(null);
  const [dragDock, setDragDock] = useState<{
    appId: AppId;
    isPinned: boolean;
    stageX: number;
    stageY: number;
    willRemove: boolean;
    previewPinnedIds: AppId[];
  } | null>(null);
  const suppressClickAppRef = useRef<AppId | null>(null);

  const hasInternalDrag = (dt: DataTransfer) => {
    const types = Array.from(dt.types || []);
    return (
      types.includes('application/x-webintosh-files') ||
      types.includes('application/x-webintosh-file') ||
      types.includes('text/plain')
    );
  };

  const extractInternalIds = (dt: DataTransfer): string[] => {
    const batchRaw = dt.getData('application/x-webintosh-files');
    if (batchRaw) {
      try {
        const parsed = JSON.parse(batchRaw);
        if (Array.isArray(parsed)) {
          return parsed.filter((x): x is string => typeof x === 'string' && x.length > 0);
        }
      } catch {
        // ignore invalid json
      }
    }
    const single = dt.getData('application/x-webintosh-file') || dt.getData('text/plain');
    return single ? [single] : [];
  };

  const dockRef = useRef<HTMLDivElement>(null);
  const downloadsRef = useRef<HTMLButtonElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);

  const validAppIdSet = new Set(APPS.map((a) => a.id));
  const rawPinned = (settings.dockApps && settings.dockApps.length > 0 ? settings.dockApps : DEFAULT_DOCK_APPS).filter(
    (id): id is AppId => validAppIdSet.has(id)
  );
  const pinnedIds: AppId[] = (
    ['finder', ...Array.from(new Set(rawPinned)).filter((id) => id !== 'finder')] as AppId[]
  ).slice(0, MAX_DOCK_APPS);
  const transientRunningIds: AppId[] = Array.from(new Set(openAppIds)).filter(
    (id) => id !== 'launchpad' && !pinnedIds.includes(id)
  );
  const baseSize = settings.dockSize;
  const isFloating = settings.dockStyle === 'floating';
  const floatOffset = isFloating ? 8 : 0;
  const liveWindows = windows.filter((w) => !w.closing);
  const minimizedWindows = liveWindows.filter((w) => w.minimized);

  // Close the app preview popover on outside click or Escape
  useEffect(() => {
    if (!preview) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (
        previewRef.current?.contains(target) ||
        target.closest(`[data-dock-app-id="${preview.appId}"]`)
      ) {
        return;
      }
      setPreview(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreview(null);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [preview]);

  // Dismiss preview automatically if its last window is closed
  useEffect(() => {
    if (!preview) return;
    if (!liveWindows.some((w) => w.appId === preview.appId)) {
      setPreview(null);
    }
  }, [liveWindows, preview]);

  const updateAnchor = useCallback(() => {
    const el = downloadsRef.current;
    if (!el) return;
    const rect = rectToStage(el.getBoundingClientRect());
    setAnchor({
      cx: rect.left + rect.width / 2,
      bottom: Math.max(baseSize + 18, Math.round(STAGE_HEIGHT - rect.top) + 12),
    });
  }, [baseSize]);

  const closeStack = useCallback(() => {
    setStackOpen(false);
    setStackExpanded(false);
    if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      setStackVisible(false);
    }, 220);
  }, []);

  const openStack = useCallback(() => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    updateAnchor();
    setTooltip(null);
    setStackOpen(true);
    setStackVisible(true);
    // Double RAF so CSS transitions start from collapsed state
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        setStackExpanded(true);
      });
    });
  }, [updateAnchor]);

  const toggleStack = useCallback(() => {
    if (stackOpen) closeStack();
    else openStack();
  }, [stackOpen, closeStack, openStack]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!stackVisible) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (
        downloadsRef.current &&
        !downloadsRef.current.contains(target) &&
        !target.closest('.downloads-stack-popover')
      ) {
        closeStack();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeStack();
    };
    const onResize = () => updateAnchor();

    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [stackVisible, closeStack, updateAnchor]);

  const getScale = (el: HTMLElement | null) => {
    if (!settings.dockMagnification || mouseX === null || !el) return 1;
    const rect = rectToStage(el.getBoundingClientRect());
    const center = rect.left + rect.width / 2;
    const dist = Math.abs(mouseX - center);
    const radius = 130;
    if (dist > radius) return 1;
    const factor = Math.cos((dist / radius) * (Math.PI / 2));
    return 1 + (settings.dockMagnificationSize - 1) * factor * factor;
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    setMouseX(clientToStage(e.clientX, e.clientY).x);
  };

  const handleMouseLeave = () => {
    setMouseX(null);
    setHoveredIdx(null);
    setTooltip(null);
  };

  const hidden = settings.dockAutoHide && !autoHideVisible && !stackOpen;

  // Grid popover clamped horizontally so it never clips viewport while arrow stays on anchor.cx
  const gridWidth = 312;
  const gridLeft = Math.max(12, Math.min(STAGE_WIDTH - gridWidth - 12, Math.round(anchor.cx - gridWidth / 2)));
  const caretOffset = Math.max(20, Math.min(gridWidth - 20, anchor.cx - gridLeft));

  const fanItems = downloads.slice(0, 7);
  const ja = lang === 'ja';

  const dockOptionsItems = (): ContextMenuItem[] => [
    {
      label: settings.dockAutoHide
        ? ja
          ? '自動的に隠すをオフにする'
          : 'Turn Hiding Off'
        : ja
        ? '自動的に隠すをオンにする'
        : 'Turn Hiding On',
      checked: settings.dockAutoHide,
      action: onToggleAutoHide,
    },
    {
      label: settings.dockMagnification
        ? ja
          ? '拡大をオフにする'
          : 'Turn Magnification Off'
        : ja
        ? '拡大をオンにする'
        : 'Turn Magnification On',
      checked: settings.dockMagnification,
      action: onToggleMagnification,
    },
    { divider: true },
    {
      label: t.dockStyleDocked,
      checked: !isFloating,
      action: () => onChangeDockStyle?.('docked'),
    },
    {
      label: t.dockStyleFloating,
      checked: isFloating,
      action: () => onChangeDockStyle?.('floating'),
    },
    { divider: true },
    {
      label: ja ? 'すべてのウインドウを表示' : 'Show All Windows',
      action: onOpenMissionControl,
    },
    { divider: true },
    {
      label: ja ? 'Dock環境設定…' : 'Dock Preferences…',
      action: onOpenDockPrefs,
    },
  ];

  const openDockMenu = (e: React.MouseEvent, items: ContextMenuItem[]) => {
    e.preventDefault();
    e.stopPropagation();
    setTooltip(null);
    if (stackOpen) closeStack();
    const pt = clientToStage(e.clientX, e.clientY);
    onShowContextMenu?.(pt.x, pt.y, items);
  };

  const openAppDockMenu = (
    e: React.MouseEvent,
    appId: AppId,
    label: string,
    isRunning: boolean,
    isPinned: boolean,
    pinnedIndex: number
  ) => {
    const items: ContextMenuItem[] = [];
    if (appId === 'finder') {
      items.push(
        { label: t.newFinderWindow, action: () => onOpenFolder('recents') },
        { divider: true },
        { label: ja ? 'デスクトップへ移動' : 'Go to Desktop', action: () => onOpenFolder('desktop') },
        { label: ja ? '書類へ移動' : 'Go to Documents', action: () => onOpenFolder('documents') },
        { label: ja ? 'ダウンロードへ移動' : 'Go to Downloads', action: () => onOpenFolder('downloads') }
      );
      if (isRunning) {
        items.push(
          { divider: true },
          { label: t.hideApp(label), action: () => onMinimizeApp?.(appId) },
          { label: t.closeWindow, action: () => onCloseApp?.(appId) }
        );
      }
    } else if (appId === 'launchpad') {
      items.push({ label: t.openLaunchpad, action: () => onLaunchApp(appId) });
    } else {
      items.push({
        label: isRunning ? (ja ? `${label}を表示` : `Show ${label}`) : ja ? `${label}を開く` : `Open ${label}`,
        action: () => onLaunchApp(appId),
      });
      if (isRunning) {
        items.push(
          { label: t.hideApp(label), action: () => onMinimizeApp?.(appId) },
          { divider: true },
          { label: t.quitApp(label), action: () => onCloseApp?.(appId) }
        );
      }
    }

    if (appId !== 'finder') {
      const dockManageItems: ContextMenuItem[] = [];
      if (isPinned) {
        dockManageItems.push({
          label: t.removeFromDock,
          action: () => onRemoveDockApp?.(appId),
        });
        dockManageItems.push({
          label: t.moveLeftInDock,
          disabled: pinnedIndex <= 1,
          action: () => {
            if (pinnedIndex <= 1) return;
            const next = [...pinnedIds];
            [next[pinnedIndex - 1], next[pinnedIndex]] = [next[pinnedIndex], next[pinnedIndex - 1]];
            onReorderDockApps?.(next);
          },
        });
        dockManageItems.push({
          label: t.moveRightInDock,
          disabled: pinnedIndex < 0 || pinnedIndex >= pinnedIds.length - 1,
          action: () => {
            if (pinnedIndex < 0 || pinnedIndex >= pinnedIds.length - 1) return;
            const next = [...pinnedIds];
            [next[pinnedIndex + 1], next[pinnedIndex]] = [next[pinnedIndex], next[pinnedIndex + 1]];
            onReorderDockApps?.(next);
          },
        });
      } else {
        dockManageItems.push({
          label: t.keepInDock,
          disabled: pinnedIds.length >= MAX_DOCK_APPS,
          action: () => onAddDockApp?.(appId),
        });
      }
      items.push({ divider: true }, ...dockManageItems);
    }

    items.push({ divider: true }, ...dockOptionsItems());
    openDockMenu(e, items);
  };

  const handleDockAppMouseDown = (
    e: React.MouseEvent<HTMLButtonElement>,
    appId: AppId,
    isPinned: boolean
  ) => {
    if (e.button !== 0 || appId === 'finder') return;
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    let moved = false;

    const slotCenters = pinnedIds
      .map((id) => {
        const el = dockRef.current?.querySelector<HTMLElement>(`[data-dock-app-id="${id}"]`);
        if (!el) return null;
        const r = rectToStage(el.getBoundingClientRect());
        return { id, cx: r.left + r.width / 2 };
      })
      .filter((x): x is { id: AppId; cx: number } => Boolean(x));

    const computePreviewPinned = (stageX: number): AppId[] => {
      const others = pinnedIds.filter((id) => id !== appId);
      let insertAt = 1;
      for (const sc of slotCenters) {
        if (sc.id === 'finder' || sc.id === appId) continue;
        if (stageX > sc.cx) insertAt += 1;
      }
      const clamped = Math.max(1, Math.min(others.length, insertAt));
      return [...others.slice(0, clamped), appId, ...others.slice(clamped)];
    };

    const onMove = (ev: MouseEvent) => {
      const scale = getViewportScale();
      const dx = (ev.clientX - startClientX) / scale;
      const dy = (ev.clientY - startClientY) / scale;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      moved = true;
      suppressClickAppRef.current = appId;
      setTooltip(null);
      setPreview(null);
      const pt = clientToStage(ev.clientX, ev.clientY);
      const dockTopStage = dockRef.current ? rectToStage(dockRef.current.getBoundingClientRect()).top : STAGE_HEIGHT - 65;
      const willRemove = isPinned && pt.y < dockTopStage - 44;
      setDragDock({
        appId,
        isPinned,
        stageX: pt.x,
        stageY: pt.y,
        willRemove,
        previewPinnedIds: willRemove ? pinnedIds.filter((id) => id !== appId) : computePreviewPinned(pt.x),
      });
    };

    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (moved) {
        const pt = clientToStage(ev.clientX, ev.clientY);
        const dockTopStage = dockRef.current ? rectToStage(dockRef.current.getBoundingClientRect()).top : STAGE_HEIGHT - 65;
        const willRemove = isPinned && pt.y < dockTopStage - 44;
        if (willRemove) {
          onRemoveDockApp?.(appId);
        } else {
          const nextOrder = computePreviewPinned(pt.x);
          onReorderDockApps?.(nextOrder);
        }
        setDragDock(null);
        window.setTimeout(() => {
          if (suppressClickAppRef.current === appId) {
            suppressClickAppRef.current = null;
          }
        }, 60);
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const openDownloadsDockMenu = (e: React.MouseEvent) => {
    openDockMenu(e, [
      {
        label: ja ? 'ファン表示' : 'View as Fan',
        checked: stackView === 'fan',
        action: () => {
          setStackView('fan');
          openStack();
        },
      },
      {
        label: ja ? 'グリッド表示' : 'View as Grid',
        checked: stackView === 'grid',
        action: () => {
          setStackView('grid');
          openStack();
        },
      },
      { divider: true },
      {
        label: ja ? 'ダウンロードを開く' : 'Open Downloads',
        action: () => openStack(),
      },
      {
        label: t.openInFinder,
        action: () => onOpenFolder('downloads'),
      },
      { divider: true },
      ...dockOptionsItems(),
    ]);
  };

  const openTrashDockMenu = (e: React.MouseEvent) => {
    openDockMenu(e, [
      {
        label: ja ? 'ゴミ箱を開く' : 'Open Trash',
        action: () => onOpenFolder('trash'),
      },
      { divider: true },
      {
        label: t.emptyTrash,
        disabled: trashCount === 0,
        action: () => onEmptyTrash?.(),
      },
      { divider: true },
      ...dockOptionsItems(),
    ]);
  };

  return (
    <>
      {settings.dockAutoHide && (
        <div
          className="fixed bottom-0 left-0 right-0 h-3 z-[840]"
          onMouseEnter={() => setAutoHideVisible(true)}
        />
      )}

      {/* Downloads Stack Preview */}
      {stackVisible && (
        <div
          className={`downloads-stack-popover fixed inset-0 z-[880] ${
            stackOpen ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
          onClick={() => closeStack()}
        >
          {stackView === 'fan' && downloads.length > 0 ? (
            /* Authentic macOS Catalina Curved Fan Stack */
            <div
              onClick={(e) => e.stopPropagation()}
              className="fixed flex flex-col items-end gap-2.5 select-none"
              style={{
                left: `${Math.max(24, Math.min(STAGE_WIDTH - 36, anchor.cx + 26))}px`,
                transform: 'translateX(-100%)',
                bottom: `${anchor.bottom + 6}px`,
              }}
            >
              {/* Top actions bar */}
              <div
                className="flex items-center gap-1.5 mr-1 mb-0.5 transition-all duration-200 ease-out"
                style={{
                  opacity: stackExpanded ? 1 : 0,
                  transform: stackExpanded ? 'translateY(0) scale(1)' : 'translateY(28px) scale(0.85)',
                  transitionDelay: stackExpanded ? `${fanItems.length * 24 + 40}ms` : '0ms',
                }}
              >
                <button
                  type="button"
                  onClick={() => setStackView('grid')}
                  title={t.gridView}
                  className="h-6 px-2 rounded-full bg-neutral-900/80 hover:bg-neutral-800/95 border border-white/20 text-white/90 text-[11px] flex items-center gap-1 shadow-lg backdrop-blur-xl cursor-default"
                >
                  <LayoutGrid className="w-3 h-3" />
                  <span>{t.gridView}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    closeStack();
                    onOpenFolder('downloads');
                  }}
                  className="h-6 px-2.5 rounded-full bg-neutral-900/80 hover:bg-[var(--mac-accent)] border border-white/20 text-white text-[11px] font-medium flex items-center gap-0.5 shadow-lg backdrop-blur-xl transition-colors cursor-default"
                >
                  <span>{t.openInFinder}</span>
                  <ChevronRight className="w-3 h-3" />
                </button>
              </div>

              {/* Curved fan items (rendered top-to-bottom so index 0 sits closest to Dock) */}
              <div className="flex flex-col-reverse items-end gap-2.5">
                {fanItems.map((file, idx) => {
                  const curveX = -Math.pow(idx, 1.55) * 4.4;
                  const tilt = -idx * 1.35;
                  const yDrop = (idx + 1) * 46;
                  return (
                    <button
                      key={file.id}
                      type="button"
                      onClick={() => {
                        closeStack();
                        onOpenFile(file);
                      }}
                      className="group flex items-center justify-end gap-3 focus:outline-none cursor-default"
                      style={{
                        opacity: stackExpanded ? 1 : 0,
                        transformOrigin: 'right center',
                        transform: stackExpanded
                          ? `translate(${curveX}px, 0px) rotate(${tilt}deg) scale(1)`
                          : `translate(0px, ${yDrop}px) rotate(0deg) scale(0.45)`,
                        transition: stackExpanded
                          ? 'transform 340ms cubic-bezier(0.22, 1.12, 0.36, 1), opacity 190ms ease-out'
                          : 'transform 170ms cubic-bezier(0.4, 0, 1, 1), opacity 140ms ease-in',
                        transitionDelay: stackExpanded ? `${idx * 28}ms` : `${(fanItems.length - idx) * 14}ms`,
                      }}
                    >
                      <span className="max-w-[200px] truncate px-2.5 py-[4px] rounded-full bg-neutral-900/82 group-hover:bg-[var(--mac-accent)] border border-white/15 text-white text-[12px] font-medium shadow-[0_6px_18px_rgba(0,0,0,0.5)] backdrop-blur-xl transition-colors">
                        {file.name}
                      </span>
                      <div className="transition-transform duration-150 group-hover:scale-110 group-active:scale-95">
                        <MacFileThumb file={file} size="sm" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            /* Authentic macOS Catalina Grid Stack Popover with Caret Pointer */
            <div
              onClick={(e) => e.stopPropagation()}
              className={`mac-popover fixed rounded-[12px] p-3.5 select-none ${
                stackOpen ? 'animate-mac-stack-grid-in' : 'animate-mac-stack-grid-out'
              }`}
              style={{
                width: `${gridWidth}px`,
                left: `${gridLeft}px`,
                bottom: `${anchor.bottom + 8}px`,
                transformOrigin: `${caretOffset}px calc(100% + 8px)`,
              }}
            >
              {/* Header */}
              <div className="flex items-center justify-between gap-2 pb-2.5 mb-2 border-b border-black/10 dark:border-white/10">
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-neutral-900 dark:text-neutral-100 leading-tight">
                    {t.downloads}
                  </div>
                  <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400">
                    {t.itemsCount(downloads.length)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {downloads.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setStackView('fan')}
                      title={t.fanView}
                      className="p-1 rounded-[5px] hover:bg-black/10 dark:hover:bg-white/10 text-neutral-600 dark:text-neutral-300 cursor-default"
                    >
                      <Layers className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      closeStack();
                      onOpenFolder('downloads');
                    }}
                    className="px-2 py-1 rounded-[5px] text-[11px] font-medium bg-[var(--mac-accent)]/15 text-[var(--mac-accent)] hover:bg-[var(--mac-accent)] hover:text-white transition-colors cursor-default"
                  >
                    {t.openInFinder}
                  </button>
                </div>
              </div>

              {downloads.length > 0 ? (
                <div className="grid grid-cols-3 gap-2 max-h-[260px] overflow-y-auto mac-scrollbar py-1">
                  {downloads.slice(0, 12).map((file, idx) => (
                    <button
                      key={file.id}
                      type="button"
                      onClick={() => {
                        closeStack();
                        onOpenFile(file);
                      }}
                      className="group flex flex-col items-center gap-1.5 p-2 rounded-[8px] hover:bg-black/10 dark:hover:bg-white/12 text-center transition-all duration-150 cursor-default"
                      style={{
                        opacity: stackExpanded ? 1 : 0,
                        transform: stackExpanded ? 'translateY(0) scale(1)' : 'translateY(8px) scale(0.92)',
                        transitionDelay: stackExpanded ? `${idx * 18}ms` : '0ms',
                      }}
                    >
                      <div className="transition-transform duration-150 group-hover:scale-105 group-active:scale-95">
                        <MacFileThumb file={file} size="md" />
                      </div>
                      <span className="text-[10.5px] leading-tight font-medium text-neutral-800 dark:text-neutral-200 line-clamp-2 break-all">
                        {file.name}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="text-center text-[12px] text-neutral-500 py-7">
                  {t.noDownloads}
                </div>
              )}

              {/* Downward caret arrow pointing straight at the Downloads Dock icon */}
              <div
                className="mac-stack-caret absolute -bottom-[7px] -translate-x-1/2 pointer-events-none"
                style={{ left: `${caretOffset}px` }}
                aria-hidden="true"
              />
            </div>
          )}
        </div>
      )}

      {/* Dock Live Window Preview Card (shows above the same app icon when clicked) */}
      {preview && !stackOpen && (() => {
        const previewWins = liveWindows.filter((w) => w.appId === preview.appId);
        if (previewWins.length === 0) return null;
        const cardBottom =
          baseSize +
          24 +
          floatOffset +
          (settings.dockMagnification ? Math.round((settings.dockMagnificationSize - 1) * baseSize) : 0);
        const totalWidth = Math.min(STAGE_WIDTH - 24, previewWins.length * 196 + (previewWins.length - 1) * 10 + 16);
        const leftClamped = Math.max(12, Math.min(STAGE_WIDTH - totalWidth - 12, Math.round(preview.left - totalWidth / 2)));
        const caretLeft = Math.max(20, Math.min(totalWidth - 20, Math.round(preview.left - leftClamped)));
        return (
          <div
            ref={previewRef}
            className="mac-popover fixed z-[930] rounded-[11px] p-2 animate-mac-spotlight-in shadow-[0_14px_38px_rgba(0,0,0,0.45)]"
            style={{
              left: `${leftClamped}px`,
              bottom: `${cardBottom}px`,
            }}
          >
            <div className="flex items-stretch gap-2.5">
              {previewWins.map((win) => {
                const winTitle = getAppName(win.appId, lang);
                return (
                  <div
                    key={win.id}
                    onClick={() => {
                      setPreview(null);
                      setTooltip(null);
                      if (onFocusWindow) onFocusWindow(win.id);
                      else onLaunchApp(win.appId);
                    }}
                    className="group relative w-[188px] flex flex-col gap-1.5 rounded-[7px] p-1.5 hover:bg-[var(--mac-accent)]/15 transition-colors cursor-default"
                  >
                    <div className="flex items-center justify-between gap-1 px-0.5">
                      <span className="text-[11px] font-semibold text-neutral-800 dark:text-neutral-100 truncate">
                        {winTitle}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {win.minimized && (
                          <span className="px-1 py-[1px] rounded bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[9px] font-medium flex items-center gap-0.5">
                            <Minimize2 className="w-2.5 h-2.5" />
                            {ja ? '最小化' : 'Min'}
                          </span>
                        )}
                        <button
                          type="button"
                          aria-label={`Close ${winTitle}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onCloseWindow) onCloseWindow(win.id);
                            else onCloseApp?.(win.appId);
                            if (previewWins.length <= 1) setPreview(null);
                          }}
                          className="w-4 h-4 rounded-full bg-black/10 dark:bg-white/15 hover:bg-[#ff5f57] hover:text-white text-neutral-600 dark:text-neutral-300 flex items-center justify-center transition-colors"
                        >
                          <X className="w-2.5 h-2.5" strokeWidth={2.5} />
                        </button>
                      </div>
                    </div>
                    <div className="w-full h-[112px] rounded-[5px] overflow-hidden shadow-md transition-transform duration-150 group-hover:scale-[1.03]">
                      <AppPreviewThumbnail appId={win.appId} title={winTitle} />
                    </div>
                  </div>
                );
              })}
            </div>
            {/* Downward caret pointing straight at the clicked Dock app icon */}
            <div
              className="mac-stack-caret absolute -bottom-[7px] -translate-x-1/2 pointer-events-none"
              style={{ left: `${caretLeft}px` }}
              aria-hidden="true"
            />
          </div>
        );
      })()}

          {/* Dock Tooltip */}
      {tooltip && !stackOpen && !preview && !dragDock && (
        <div
          className="fixed z-[920] pointer-events-none px-2.5 py-1 rounded-[5px] text-[12px] font-medium whitespace-nowrap mac-popover text-neutral-900 dark:text-neutral-100 -translate-x-1/2"
          style={{
            left: tooltip.left,
            bottom: `${
              baseSize +
              24 +
              floatOffset +
              (settings.dockMagnification ? Math.round((settings.dockMagnificationSize - 1) * baseSize) : 0)
            }px`,
          }}
        >
          {tooltip.label}
        </div>
      )}

      {/* Dragging Dock app ghost & macOS "Remove" pill */}
      {dragDock && (
        <div
          className="fixed pointer-events-none z-[935] -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1.5"
          style={{ left: dragDock.stageX, top: dragDock.stageY }}
        >
          {dragDock.willRemove && (
            <span className="px-2.5 py-0.5 rounded-full bg-neutral-900/85 text-white text-[11px] font-semibold border border-white/25 shadow-lg">
              {t.releaseToRemove}
            </span>
          )}
          <div
            className={`drop-shadow-[0_12px_22px_rgba(0,0,0,0.5)] transition-all duration-100 ${
              dragDock.willRemove ? 'opacity-65 scale-90' : 'scale-115'
            }`}
          >
            <AppIcon appId={dragDock.appId} size={Math.round(baseSize * 1.15)} />
          </div>
        </div>
      )}

      <div
        className={`fixed bottom-0 left-0 right-0 z-[850] flex justify-center pointer-events-none transition-all duration-200 ease-out ${
          isFloating ? 'pb-[8px]' : ''
        } ${
          hidden ? 'translate-y-[125%]' : 'translate-y-0'
        }`}
        onMouseLeave={() => {
          handleMouseLeave();
          if (settings.dockAutoHide) setAutoHideVisible(false);
        }}
      >
        <div
          ref={dockRef}
          onMouseMove={handleMouseMove}
          onContextMenu={(e) => openDockMenu(e, dockOptionsItems())}
          className={`pointer-events-auto flex items-end gap-[5px] pt-[5px] pb-[6px] max-w-[98%] overflow-x-visible transition-[border-radius,padding,background-color,box-shadow] duration-200 ease-out ${
            isFloating
              ? 'mac-dock-floating px-[10px] rounded-[18px]'
              : 'mac-dock px-[8px] rounded-t-[6px]'
          } ${
            entered ? 'animate-mac-dock-in' : ''
          }`}
          style={{ height: `${baseSize + (isFloating ? 16 : 15)}px` }}
        >
          {(() => {
            const activePinnedIds = dragDock ? dragDock.previewPinnedIds : pinnedIds;
            const displayedAppIds = [
              ...activePinnedIds,
              ...transientRunningIds.filter((id) => !activePinnedIds.includes(id)),
            ].slice(0, MAX_DOCK_APPS);
            return displayedAppIds.map((appId, index) => {
              const app = APPS.find((a) => a.id === appId);
              if (!app) return null;
              const isPinned = pinnedIds.includes(app.id);
              const pinnedIndex = pinnedIds.indexOf(app.id);
              const label = getAppName(app.id, lang);
              const isOpen = app.id === 'finder' || openAppIds.includes(app.id);
              const isBouncing = bouncingAppId === app.id;
              const isBeingDragged = dragDock?.appId === app.id;
              return (
                <DockSlot
                  key={app.id}
                  appId={app.id}
                  label={label}
                  baseSize={baseSize}
                  isOpen={isOpen}
                  isBouncing={isBouncing}
                  hovered={hoveredIdx === index}
                  computeScale={getScale}
                  onHover={(el) => {
                    if (dragDock) return;
                    setHoveredIdx(index);
                    if (app.id === 'word') prefetchOfficeApp('word');
                    else if (app.id === 'excel') prefetchOfficeApp('cell');
                    else if (app.id === 'powerpoint') prefetchOfficeApp('slide');
                    if (el) {
                      const r = rectToStage(el.getBoundingClientRect());
                      setTooltip({ label, left: r.left + r.width / 2 });
                    }
                  }}
                  onMouseDown={(e) => handleDockAppMouseDown(e, app.id, isPinned)}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (suppressClickAppRef.current === app.id) {
                      suppressClickAppRef.current = null;
                      return;
                    }
                    if (stackOpen) closeStack();
                    const appWins = liveWindows.filter((w) => w.appId === app.id);
                    if (appWins.length > 0) {
                      const r = rectToStage(e.currentTarget.getBoundingClientRect());
                      const cx = r.left + r.width / 2;
                      setTooltip(null);
                      setPreview((cur) => (cur?.appId === app.id ? null : { appId: app.id, left: cx }));
                      return;
                    }
                    setPreview(null);
                    onLaunchApp(app.id);
                  }}
                  onContextMenu={(e) => {
                    setPreview(null);
                    openAppDockMenu(e, app.id, label, openAppIds.includes(app.id), isPinned, pinnedIndex);
                  }}
                  onDragOver={(e) => {
                    const isExternal = Array.from(e.dataTransfer.types || []).includes('Files');
                    const isInternal = hasInternalDrag(e.dataTransfer);
                    if (!isExternal && !isInternal) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                    if (dragOverAppId !== app.id) setDragOverAppId(app.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverAppId === app.id) setDragOverAppId(null);
                  }}
                  onDrop={(e) => {
                    setDragOverAppId(null);
                    const hasFilesPayload = Array.from(e.dataTransfer.types || []).includes('Files');
                    if (hasFilesPayload && (e.dataTransfer.files?.length || e.dataTransfer.items?.length)) {
                      e.preventDefault();
                      e.stopPropagation();
                      const snap = captureExternalDrop(e.dataTransfer);
                      if (snap.entries.length > 0 || snap.files.length > 0) {
                        if (app.id === 'finder') {
                          onDropExternalFiles?.('desktop', snap);
                        } else {
                          onDropExternalFilesOnApp?.(app.id, snap);
                        }
                      }
                      return;
                    }
                    const ids = extractInternalIds(e.dataTransfer);
                    if (ids.length > 0) {
                      e.preventDefault();
                      e.stopPropagation();
                      onDropFilesOnApp?.(app.id, ids);
                    }
                  }}
                >
                  <div
                    className={`w-full h-full flex items-center justify-center rounded-xl transition-transform [&>svg]:w-full [&>svg]:h-full [&>img]:w-full [&>img]:h-full ${
                      isBeingDragged ? 'opacity-15 scale-90' : ''
                    } ${
                      dragOverAppId === app.id ||
                      (externalHoverTarget?.type === 'app' && externalHoverTarget.appId === app.id)
                        ? 'scale-115 ring-2 ring-[var(--mac-accent)] bg-white/20'
                        : ''
                    }`}
                  >
                    <AppIcon appId={app.id} size={Math.round(baseSize * 1.15)} />
                  </div>
                </DockSlot>
              );
            });
          })()}

          {/* Separator */}
          <div
            className="mx-1.5 self-center w-[1px] bg-black/25 dark:bg-white/25"
            style={{ height: `${Math.round(baseSize * 0.85)}px` }}
          />

          {/* Minimized Window Preview Tiles (authentic macOS Catalina right side of Dock) */}
          {minimizedWindows.map((win, idx) => {
            const winLabel = getAppName(win.appId, lang);
            return (
              <DockSlot
                key={`min-${win.id}`}
                minWinId={win.id}
                label={`${winLabel}${ja ? ' (最小化中)' : ' (Minimized)'}`}
                baseSize={baseSize}
                isOpen={false}
                isBouncing={false}
                hovered={hoveredIdx === 200 + idx}
                computeScale={getScale}
                onHover={(el) => {
                  setHoveredIdx(200 + idx);
                  if (el) {
                    const r = rectToStage(el.getBoundingClientRect());
                    setTooltip({ label: `${winLabel}${ja ? ' (最小化中)' : ' (Minimized)'}`, left: r.left + r.width / 2 });
                  }
                }}
                onClick={() => {
                  setPreview(null);
                  if (stackOpen) closeStack();
                  if (onFocusWindow) onFocusWindow(win.id);
                  else onLaunchApp(win.appId);
                }}
                onContextMenu={(e) =>
                  openDockMenu(e, [
                    {
                      label: ja ? `${winLabel}を表示` : `Restore ${winLabel}`,
                      action: () => onFocusWindow?.(win.id),
                    },
                    {
                      label: t.closeWindow,
                      action: () => onCloseWindow?.(win.id),
                    },
                    { divider: true },
                    ...dockOptionsItems(),
                  ])
                }
              >
                <DockMinimizedTile win={win} title={winLabel} />
              </DockSlot>
            );
          })}

          {/* Downloads Folder Stack */}
          <DockSlot
            refObj={downloadsRef}
            dataDockDownloads
            label={t.downloads}
            baseSize={baseSize}
            isOpen={stackOpen}
            isBouncing={false}
            hovered={hoveredIdx === 90}
            computeScale={getScale}
            onHover={(el) => {
              setHoveredIdx(90);
              if (el) {
                const r = rectToStage(el.getBoundingClientRect());
                setTooltip({ label: t.downloads, left: r.left + r.width / 2 });
              }
            }}
            onClick={(e) => {
              e.stopPropagation();
              toggleStack();
            }}
            onContextMenu={openDownloadsDockMenu}
            onDragOver={(e) => {
              const isExternal = Array.from(e.dataTransfer.types || []).includes('Files');
              const isInternal = hasInternalDrag(e.dataTransfer);
              if (!isExternal && !isInternal) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
              if (!downloadsDragOver) setDownloadsDragOver(true);
            }}
            onDragLeave={() => setDownloadsDragOver(false)}
            onDrop={(e) => {
              setDownloadsDragOver(false);
              const hasFilesPayload = Array.from(e.dataTransfer.types || []).includes('Files');
              if (hasFilesPayload && (e.dataTransfer.files?.length || e.dataTransfer.items?.length)) {
                e.preventDefault();
                e.stopPropagation();
                const snap = captureExternalDrop(e.dataTransfer);
                if (snap.entries.length > 0 || snap.files.length > 0) {
                  onDropExternalFiles?.('downloads', snap);
                }
                return;
              }
              const ids = extractInternalIds(e.dataTransfer);
              if (ids.length > 0) {
                e.preventDefault();
                e.stopPropagation();
                onCopyFilesToFolder?.('downloads', ids);
              }
            }}
          >
            <div
              className={`w-full h-full flex items-center justify-center rounded-xl transition-transform [&>svg]:w-full [&>svg]:h-full [&>img]:w-full [&>img]:h-full ${
                downloadsDragOver || externalHoverTarget?.type === 'downloads'
                  ? 'scale-115 ring-2 ring-[var(--mac-accent)] bg-[var(--mac-accent)]/20'
                  : ''
              }`}
            >
              <DownloadsFolderIcon size={Math.round(baseSize * 1.15)} />
            </div>
          </DockSlot>

          {/* Trash */}
          <DockSlot
            dataDockTrash
            label={trashCount > 0 ? t.trashWithCount(trashCount) : t.trash}
            baseSize={baseSize}
            isOpen={false}
            isBouncing={false}
            hovered={hoveredIdx === 91}
            computeScale={getScale}
            onHover={(el) => {
              setHoveredIdx(91);
              if (el) {
                const r = rectToStage(el.getBoundingClientRect());
                setTooltip({
                  label: trashCount > 0 ? t.trashWithCount(trashCount) : t.trash,
                  left: r.left + r.width / 2,
                });
              }
            }}
            onClick={() => {
              if (stackOpen) closeStack();
              onOpenFolder('trash');
            }}
            onContextMenu={openTrashDockMenu}
            onDragOver={(e) => {
              if (!onMoveToTrash || !hasInternalDrag(e.dataTransfer)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (!trashDragOver) setTrashDragOver(true);
            }}
            onDragLeave={() => setTrashDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setTrashDragOver(false);
              if (!onMoveToTrash) return;
              const ids = extractInternalIds(e.dataTransfer);
              if (ids.length > 0) {
                ids.forEach((id) => onMoveToTrash(id));
              }
            }}
          >
            <div
              className={`w-full h-full flex items-center justify-center rounded-xl transition-all ${
                trashDragOver || externalHoverTarget?.type === 'trash'
                  ? 'scale-125 ring-2 ring-red-400 bg-red-500/20'
                  : ''
              }`}
            >
              <TrashIcon size={Math.round(baseSize * 1.15)} full={trashCount > 0} />
            </div>
          </DockSlot>
        </div>
      </div>
    </>
  );
};

interface DockSlotProps {
  appId?: AppId;
  minWinId?: string;
  dataDockDownloads?: boolean;
  dataDockTrash?: boolean;
  label: string;
  baseSize: number;
  isOpen: boolean;
  isBouncing: boolean;
  hovered: boolean;
  computeScale: (el: HTMLElement | null) => number;
  onHover: (el: HTMLElement | null) => void;
  onMouseDown?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onContextMenu?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onDragOver?: (e: React.DragEvent<HTMLButtonElement>) => void;
  onDragLeave?: (e: React.DragEvent<HTMLButtonElement>) => void;
  onDrop?: (e: React.DragEvent<HTMLButtonElement>) => void;
  refObj?: React.RefObject<HTMLButtonElement | null>;
  children: React.ReactNode;
}

const DockSlot: React.FC<DockSlotProps> = ({
  appId,
  minWinId,
  dataDockDownloads,
  dataDockTrash,
  label,
  baseSize,
  isOpen,
  isBouncing,
  computeScale,
  onHover,
  onMouseDown,
  onClick,
  onContextMenu,
  onDragOver,
  onDragLeave,
  onDrop,
  refObj,
  children,
}) => {
  const localRef = useRef<HTMLButtonElement>(null);
  const elRef = refObj || localRef;
  const scale = computeScale(elRef.current);
  const displaySize = Math.round(baseSize * scale);

  return (
    <button
      ref={elRef}
      type="button"
      data-dock-app-id={appId}
      data-dock-min-win-id={minWinId}
      data-dock-downloads={dataDockDownloads ? 'true' : undefined}
      data-dock-trash={dataDockTrash ? 'true' : undefined}
      aria-label={label}
      onMouseEnter={() => onHover(elRef.current)}
      onMouseDown={onMouseDown}
      onClick={onClick}
      onContextMenu={onContextMenu}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`relative flex flex-col items-center justify-end transition-[width,height] duration-75 ease-out origin-bottom cursor-default ${
        isBouncing ? 'animate-mac-bounce' : ''
      }`}
      style={{
        width: `${displaySize}px`,
        height: `${displaySize}px`,
      }}
    >
      <div className="w-full h-full flex items-center justify-center drop-shadow-[0_4px_6px_rgba(0,0,0,0.34)] active:brightness-90 [&>svg]:w-full [&>svg]:h-full [&>img]:w-full [&>img]:h-full">
        {children}
      </div>
      {isOpen && (
        <span
          className="absolute -bottom-[5px] w-[3.5px] h-[3.5px] rounded-full bg-black/80 dark:bg-white/90"
          aria-hidden="true"
        />
      )}
    </button>
  );
};
