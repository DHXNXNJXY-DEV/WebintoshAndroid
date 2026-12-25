import React, { useEffect, useState } from 'react';
import { Minimize2, X } from 'lucide-react';
import { WindowState } from '../../types/os';
import { getAppName, LangCode } from '../../utils/i18n';
import { AppPreviewThumbnail } from './AppPreviewCard';
import { AppIcon } from '../icons/CatalinaIcons';

interface MissionControlProps {
  open: boolean;
  lang: LangCode;
  windows: WindowState[];
  activeWinId: string | null;
  onClose: () => void;
  onSelectWindow: (winId: string) => void;
  onCloseWindow: (winId: string) => void;
}

export const MissionControl: React.FC<MissionControlProps> = ({
  open,
  lang,
  windows,
  activeWinId,
  onClose,
  onSelectWindow,
  onCloseWindow,
}) => {
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (mounted) {
      const t = window.setTimeout(() => setMounted(false), 230);
      return () => window.clearTimeout(t);
    }
  }, [open, mounted]);

  if (!mounted) return null;

  const visibleWindows = windows.filter((w) => !w.closing);
  const ja = lang === 'ja';
  const count = visibleWindows.length;
  const gridCols =
    count <= 1
      ? 'grid-cols-1 max-w-[360px]'
      : count === 2
      ? 'grid-cols-2 max-w-[680px]'
      : count <= 4
      ? 'grid-cols-2 max-w-[700px]'
      : count <= 6
      ? 'grid-cols-3 max-w-[940px]'
      : 'grid-cols-4 max-w-[1080px]';

  return (
    <div
      onClick={onClose}
      className={`fixed inset-0 z-[950] flex flex-col items-center bg-black/40 backdrop-blur-[22px] pt-[38px] pb-[92px] px-8 select-none ${
        open ? 'animate-mac-launchpad-in pointer-events-auto' : 'animate-mac-launchpad-out pointer-events-none'
      }`}
    >
      {/* Top Desktop Space Bar (authentic macOS Mission Control bar) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[760px] flex items-center justify-center gap-3 pb-5 mb-4 border-b border-white/15 shrink-0"
      >
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-1.5 rounded-[7px] bg-white/18 hover:bg-white/25 border border-white/30 text-white text-[12px] font-medium shadow-md backdrop-blur-md transition-colors cursor-default"
        >
          {ja ? 'デスクトップ' : 'Desktop'}
        </button>
        <div className="text-[11.5px] text-white/65 tabular-nums">
          {ja ? `開いているウインドウ: ${count}` : `${count} ${count === 1 ? 'Window' : 'Windows'} Open`}
        </div>
      </div>

      {/* Window Grid */}
      <div className="flex-1 w-full flex items-center justify-center overflow-y-auto mac-scrollbar">
        {count === 0 ? (
          <div className="text-center text-white/75 space-y-1.5">
            <div className="text-[17px] font-light">
              {ja ? '開いているウインドウはありません' : 'No Open Windows'}
            </div>
            <div className="text-[12px] text-white/50">
              {ja ? 'Dockからアプリを開いてください' : 'Open an app from the Dock to see live previews here'}
            </div>
          </div>
        ) : (
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full grid gap-6 place-items-center ${gridCols}`}
          >
            {visibleWindows.map((win) => {
              const title = getAppName(win.appId, lang);
              const isActive = win.id === activeWinId && !win.minimized;
              return (
                <div
                  key={win.id}
                  onClick={() => {
                    onSelectWindow(win.id);
                    onClose();
                  }}
                  className="group relative w-full max-w-[300px] flex flex-col items-center gap-2 cursor-default"
                >
                  {/* Close button on hover */}
                  <button
                    type="button"
                    aria-label={`Close ${title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseWindow(win.id);
                    }}
                    className="absolute -top-2 -left-2 z-20 w-5 h-5 rounded-full bg-neutral-900/90 hover:bg-[#ff5f57] border border-white/30 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all shadow-md"
                  >
                    <X className="w-3 h-3" strokeWidth={2.5} />
                  </button>

                  {/* Preview Window Card */}
                  <div
                    className={`relative w-full aspect-[16/10] rounded-[7px] transition-all duration-200 group-hover:scale-[1.04] shadow-[0_14px_34px_rgba(0,0,0,0.48)] ${
                      isActive
                        ? 'ring-2 ring-[var(--mac-accent)] shadow-[0_16px_40px_rgba(0,0,0,0.58)]'
                        : 'ring-1 ring-white/25 group-hover:ring-2 group-hover:ring-[var(--mac-accent)]'
                    }`}
                  >
                    <AppPreviewThumbnail appId={win.appId} title={title} />

                    {win.minimized && (
                      <div className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full bg-black/75 border border-white/20 text-white text-[9.5px] font-medium flex items-center gap-1 backdrop-blur-md">
                        <Minimize2 className="w-2.5 h-2.5" />
                        <span>{ja ? '最小化中' : 'Minimized'}</span>
                      </div>
                    )}
                  </div>

                  {/* Caption with App Icon */}
                  <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-black/45 group-hover:bg-[var(--mac-accent)] text-white text-[11.5px] font-medium backdrop-blur-md transition-colors shadow">
                    <AppIcon appId={win.appId} size={15} />
                    <span className="truncate max-w-[180px]">{title}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
