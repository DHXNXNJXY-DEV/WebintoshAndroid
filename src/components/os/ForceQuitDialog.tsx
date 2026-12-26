import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { WindowState } from '../../types/os';
import { getAppName, LangCode } from '../../utils/i18n';
import { AppIcon } from '../icons/CatalinaIcons';
import { getViewportScale, STAGE_HEIGHT, STAGE_WIDTH } from '../../utils/viewport';

interface ForceQuitDialogProps {
  open: boolean;
  lang: LangCode;
  windows: WindowState[];
  onClose: () => void;
  onForceQuit: (winId: string) => void;
}

const DIALOG_W = 340;
const DIALOG_H = 330;

export const ForceQuitDialog: React.FC<ForceQuitDialogProps> = ({
  open,
  lang,
  windows,
  onClose,
  onForceQuit,
}) => {
  const [mounted, setMounted] = useState(open);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
    x: Math.round((STAGE_WIDTH - DIALOG_W) / 2),
    y: Math.max(60, Math.round((STAGE_HEIGHT - DIALOG_H) / 2) - 24),
  }));

  const liveWindows = windows.filter((w) => !w.closing);

  useEffect(() => {
    if (open) {
      setMounted(true);
      if (liveWindows.length > 0 && !liveWindows.some((w) => w.id === selectedId)) {
        setSelectedId(liveWindows[0].id);
      } else if (liveWindows.length === 0) {
        setSelectedId(null);
      }
      return;
    }
    if (mounted) {
      const t = window.setTimeout(() => setMounted(false), 210);
      return () => window.clearTimeout(t);
    }
  }, [open, mounted, liveWindows, selectedId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowDown' && liveWindows.length > 0) {
        e.preventDefault();
        const idx = liveWindows.findIndex((w) => w.id === selectedId);
        const next = (idx + 1) % liveWindows.length;
        setSelectedId(liveWindows[next].id);
      } else if (e.key === 'ArrowUp' && liveWindows.length > 0) {
        e.preventDefault();
        const idx = liveWindows.findIndex((w) => w.id === selectedId);
        const prev = (idx - 1 + liveWindows.length) % liveWindows.length;
        setSelectedId(liveWindows[prev].id);
      } else if (e.key === 'Enter' && selectedId) {
        e.preventDefault();
        onForceQuit(selectedId);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, liveWindows, selectedId, onClose, onForceQuit]);

  if (!mounted) return null;

  const ja = lang === 'ja';
  const selectedWin = liveWindows.find((w) => w.id === selectedId) || null;

  const beginDrag = (startX: number, startY: number, touchId?: number) => {
    const initX = pos.x;
    const initY = pos.y;
    const apply = (cx: number, cy: number) => {
      const s = getViewportScale();
      setPos({
        x: Math.max(-DIALOG_W + 100, Math.min(STAGE_WIDTH - 100, initX + (cx - startX) / s)),
        y: Math.max(23, Math.min(STAGE_HEIGHT - 80, initY + (cy - startY) / s)),
      });
    };
    if (touchId !== undefined) {
      const onTouchMove = (ev: TouchEvent) => {
        const t = Array.from(ev.touches).find((item) => item.identifier === touchId);
        if (!t) return;
        ev.preventDefault();
        apply(t.clientX, t.clientY);
      };
      const onTouchEnd = () => {
        window.removeEventListener('touchmove', onTouchMove);
        window.removeEventListener('touchend', onTouchEnd);
        window.removeEventListener('touchcancel', onTouchEnd);
      };
      window.addEventListener('touchmove', onTouchMove, { passive: false });
      window.addEventListener('touchend', onTouchEnd);
      window.addEventListener('touchcancel', onTouchEnd);
      return;
    }
    const onMove = (ev: MouseEvent) => apply(ev.clientX, ev.clientY);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startDrag = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    e.stopPropagation();
    beginDrag(e.clientX, e.clientY);
  };

  const startDragTouch = (e: React.TouchEvent) => {
    if (e.touches.length !== 1 || (e.target as HTMLElement).closest('button')) return;
    e.stopPropagation();
    beginDrag(e.touches[0].clientX, e.touches[0].clientY, e.touches[0].identifier);
  };

  return (
    <div
      role="dialog"
      aria-labelledby="force-quit-title"
      onMouseDown={(e) => e.stopPropagation()}
      style={{ left: pos.x, top: pos.y, width: DIALOG_W }}
      className={`mac-window-frame mac-popover mac-window-shadow fixed z-[970] rounded-[9px] overflow-hidden text-neutral-900 dark:text-neutral-100 select-none ${
        open ? 'animate-mac-window-open pointer-events-auto' : 'animate-mac-window-close pointer-events-none'
      }`}
    >
      {/* Titlebar */}
      <div
        onMouseDown={startDrag}
        onTouchStart={startDragTouch}
        className="mac-titlebar-active relative h-[28px] flex items-center px-3 cursor-default touch-none"
      >
        <button
          type="button"
          aria-label="Close Force Quit"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          className="group w-[12px] h-[12px] rounded-full bg-[#ff5f57] border border-[#e0443e] flex items-center justify-center z-10"
        >
          <X className="w-2 h-2 text-[#5b0d09] opacity-0 group-hover:opacity-100" strokeWidth={3} />
        </button>
        <div
          id="force-quit-title"
          className="absolute inset-x-0 text-center text-[12px] font-semibold text-neutral-800 dark:text-neutral-100 pointer-events-none"
        >
          {ja ? 'アプリケーションの強制終了' : 'Force Quit Applications'}
        </div>
      </div>

      {/* Body */}
      <div className="p-4 bg-[#f2f2f5]/95 dark:bg-[#26272b]/95 space-y-3">
        <p className="text-[11.5px] leading-[1.42] text-neutral-700 dark:text-neutral-300">
          {ja
            ? 'しばらく反応しないアプリケーションがある場合は、その名前を選択して“強制終了”をクリックします。'
            : "If an app doesn't respond for a while, select its name and click Force Quit."}
        </p>

        {/* Running apps list */}
        <div className="h-[178px] overflow-y-auto mac-scrollbar rounded-[5px] border border-black/15 dark:border-white/15 bg-white dark:bg-[#1c1d20] py-1">
          {liveWindows.length === 0 ? (
            <div className="h-full flex items-center justify-center text-[12px] text-neutral-400">
              {ja ? '開いているアプリはありません' : 'No open applications'}
            </div>
          ) : (
            liveWindows.map((win) => {
              const name = getAppName(win.appId, lang);
              const selected = win.id === selectedId;
              return (
                <button
                  key={win.id}
                  type="button"
                  onClick={() => setSelectedId(win.id)}
                  onDoubleClick={() => onForceQuit(win.id)}
                  className={`w-full px-2.5 py-1.5 flex items-center gap-2.5 text-left text-[12.5px] cursor-default ${
                    selected
                      ? 'bg-[var(--mac-accent)] text-white'
                      : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="shrink-0">
                    <AppIcon appId={win.appId} size={22} />
                  </div>
                  <span className="flex-1 truncate font-medium">{name}</span>
                  {win.minimized && (
                    <span
                      className={`text-[10px] px-1.5 py-[1px] rounded ${
                        selected
                          ? 'bg-white/25 text-white'
                          : 'bg-black/[0.06] dark:bg-white/10 text-neutral-500 dark:text-neutral-400'
                      }`}
                    >
                      {ja ? '最小化' : 'Minimized'}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 pt-0.5">
          <span className="text-[10px] leading-[1.3] text-neutral-500 dark:text-neutral-400">
            {ja
              ? 'このウインドウは option-command-esc キーを押して開くこともできます。'
              : 'You can open this window by pressing Option-Command-Escape.'}
          </span>
          <button
            type="button"
            disabled={!selectedWin}
            onClick={() => {
              if (selectedWin) onForceQuit(selectedWin.id);
            }}
            className={`shrink-0 h-[24px] px-3.5 rounded-[5px] text-[12px] font-medium border transition-all cursor-default ${
              selectedWin
                ? 'bg-[var(--mac-accent)] hover:bg-[var(--mac-accent-hover)] text-white border-black/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_1px_2px_rgba(0,0,0,0.16)] active:brightness-95'
                : 'bg-black/[0.06] dark:bg-white/10 text-neutral-400 dark:text-neutral-500 border-black/10 dark:border-white/10'
            }`}
          >
            {ja ? '強制終了' : 'Force Quit'}
          </button>
        </div>
      </div>
    </div>
  );
};
