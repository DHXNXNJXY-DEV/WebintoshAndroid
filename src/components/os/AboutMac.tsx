import React, { useEffect, useState } from 'react';
import { HardDrive, Laptop, X } from 'lucide-react';
import { AppleLogo } from '../icons/CatalinaIcons';
import { I18N, LangCode } from '../../utils/i18n';
import { getViewportScale, STAGE_HEIGHT, STAGE_WIDTH } from '../../utils/viewport';

interface AboutMacProps {
  open: boolean;
  lang: LangCode;
  onClose: () => void;
  onOpenMonitor: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
}

export const AboutMac: React.FC<AboutMacProps> = ({ open, lang, onClose, onOpenMonitor, onContextMenu }) => {
  const t = I18N[lang];
  const [tab, setTab] = useState<'overview' | 'displays' | 'storage'>('overview');
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [focused, setFocused] = useState(true);
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setFocused(true);
      setPos((prev) =>
        prev ?? {
          x: Math.max(20, Math.round((STAGE_WIDTH - 540) / 2)),
          y: Math.max(52, Math.round((STAGE_HEIGHT - 310) / 2)),
        }
      );
      return;
    }
    if (mounted) {
      const timer = window.setTimeout(() => setMounted(false), 210);
      return () => window.clearTimeout(timer);
    }
  }, [open, mounted]);

  if (!mounted) return null;

  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 8 : 8;
  const ram =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory || 8
      : 8;

  const beginDrag = (startX: number, startY: number, touchId?: number) => {
    setFocused(true);
    const initX = pos?.x ?? Math.max(20, Math.round((STAGE_WIDTH - 540) / 2));
    const initY = pos?.y ?? Math.max(52, Math.round((STAGE_HEIGHT - 310) / 2));
    const apply = (cx: number, cy: number) => {
      const s = getViewportScale();
      setPos({
        x: Math.max(-420, Math.min(STAGE_WIDTH - 120, initX + (cx - startX) / s)),
        y: Math.max(23, Math.min(STAGE_HEIGHT - 60, initY + (cy - startY) / s)),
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
      onMouseDown={(e) => {
        e.stopPropagation();
        setFocused(true);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setFocused(true);
        onContextMenu?.(e);
      }}
      style={{
        left: pos?.x ?? Math.max(20, Math.round((STAGE_WIDTH - 540) / 2)),
        top: pos?.y ?? Math.max(52, Math.round((STAGE_HEIGHT - 310) / 2)),
      }}
      className={`mac-window-frame fixed z-[845] w-[540px] max-w-[94%] rounded-[8px] overflow-hidden bg-[#ececee] dark:bg-[#2a2a2d] text-neutral-900 dark:text-neutral-100 ${
        open ? 'animate-mac-window-open pointer-events-auto' : 'animate-mac-window-close pointer-events-none'
      } ${
        focused ? 'mac-window-shadow' : 'mac-window-shadow-inactive'
      }`}
    >
      <div
        onMouseDown={startDrag}
        onTouchStart={startDragTouch}
        className={`h-[34px] flex items-center justify-between px-3 cursor-default touch-none ${
          focused ? 'mac-titlebar-active' : 'mac-titlebar-inactive'
        }`}
      >
        <button
          type="button"
          aria-label="Close"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          className="w-3 h-3 rounded-full bg-[#ff5f57] border border-[#e0443e] flex items-center justify-center group"
        >
          <X className="w-2 h-2 text-[#5b0d09] opacity-0 group-hover:opacity-100" />
        </button>

        <div className="flex items-center bg-black/10 dark:bg-white/10 p-0.5 rounded-[5px] text-[11.5px] font-medium">
          {([
            ['overview', t.overview],
            ['displays', t.displays],
            ['storage', t.storage],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`px-3 py-0.5 rounded-[4px] ${
                tab === key ? 'bg-white dark:bg-neutral-600 shadow-sm' : 'text-neutral-600 dark:text-neutral-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="w-3" />
      </div>

      <div className="p-7 bg-[#f5f5f7] dark:bg-[#232325] min-h-[240px] flex items-center">
        {tab === 'overview' && (
          <div className="flex items-center gap-8 w-full">
            <div className="w-28 h-28 rounded-full bg-black border-4 border-white dark:border-neutral-600 shadow-lg shrink-0 flex flex-col items-center justify-center text-white">
              <AppleLogo className="w-8 h-10 text-white" />
              <span className="text-[11px] font-light tracking-wide text-white/75 mt-1">10.15</span>
            </div>
            <div className="flex-1 text-[12px] space-y-1.5">
              <div className="text-[26px] font-light tracking-tight leading-tight">
                <span className="font-semibold">Webintosh</span>
              </div>
              <div className="text-[11px] text-neutral-500 mb-2">{t.version}</div>
              <div className="grid grid-cols-[90px_1fr] gap-y-0.5">
                <span className="font-semibold">{t.processor}</span>
                <span className="text-neutral-600 dark:text-neutral-400 tabular-nums">{t.logicalCores(cores)}</span>
                <span className="font-semibold">{t.memory}</span>
                <span className="text-neutral-600 dark:text-neutral-400 tabular-nums">{t.ramEstimated(ram)}</span>
                <span className="font-semibold">{t.display}</span>
                <span className="text-neutral-600 dark:text-neutral-400 tabular-nums">
                  {window.screen.width} × {window.screen.height}
                </span>
              </div>
              <div className="pt-3">
                <button
                  type="button"
                  onClick={() => {
                    onOpenMonitor();
                  }}
                  className="px-3 py-1 rounded-[5px] text-[12px] bg-white dark:bg-neutral-700 border border-black/15 dark:border-white/15 shadow-sm hover:bg-neutral-50 dark:hover:bg-neutral-600"
                >
                  {t.systemMonitor}
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'displays' && (
          <div className="w-full flex items-center gap-8">
            <Laptop className="w-24 h-24 text-neutral-500 shrink-0" strokeWidth={1.2} />
            <div className="space-y-1 text-[13px]">
              <div className="text-[18px] font-medium">{t.builtInDisplay}</div>
              <div className="text-neutral-500 tabular-nums">
                {window.screen.width} × {window.screen.height} ({window.devicePixelRatio || 1}x DPR)
              </div>
            </div>
          </div>
        )}

        {tab === 'storage' && (
          <div className="w-full space-y-4">
            <div className="flex items-center gap-4">
              <HardDrive className="w-12 h-12 text-neutral-500" strokeWidth={1.4} />
              <div>
                <div className="text-[16px] font-medium">{t.localStorageLabel}</div>
                <div className="text-[12px] text-neutral-500 tabular-nums">{t.storageQuota}</div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
