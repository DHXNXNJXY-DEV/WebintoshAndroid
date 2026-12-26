import React from 'react';
import { AppId, WindowState } from '../../types/os';
import { AppIcon } from '../icons/CatalinaIcons';

interface AppPreviewThumbnailProps {
  appId: AppId;
  title: string;
  compact?: boolean;
}

/**
 * Crisp miniature representation of each Webintosh app window used inside
 * Dock hover previews, minimized Dock window tiles, and Mission Control.
 */
export const AppPreviewThumbnail: React.FC<AppPreviewThumbnailProps> = ({
  appId,
  title,
  compact = false,
}) => {
  const renderBody = () => {
    switch (appId) {
      case 'finder':
        return (
          <div className="flex h-full bg-white dark:bg-[#1e1e20]">
            <div className="w-[26%] h-full bg-[#e9eaee] dark:bg-[#2a2b2e] border-r border-black/10 p-1.5 space-y-1">
              {[0, 1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className={`h-[5px] rounded-full ${
                    i === 0 ? 'bg-[var(--mac-accent)]/80 w-4/5' : 'bg-neutral-400/45 w-3/4'
                  }`}
                />
              ))}
            </div>
            <div className="flex-1 p-2 grid grid-cols-4 gap-1.5 content-start">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="flex flex-col items-center gap-0.5">
                  <div className="w-4 h-3 rounded-[2px] bg-[#5cb4fa] shadow-sm" />
                  <div className="w-4 h-[2px] rounded-full bg-neutral-400/60" />
                </div>
              ))}
            </div>
          </div>
        );

      case 'safari':
        return (
          <div className="flex flex-col h-full bg-white dark:bg-[#1f2024]">
            <div className="h-[18%] bg-[#ececef] dark:bg-[#2c2c30] border-b border-black/10 px-2 flex items-center justify-center">
              <div className="w-[62%] h-[60%] rounded-[3px] bg-white dark:bg-black/30 border border-black/10" />
            </div>
            <div className="flex-1 p-2.5 flex flex-col items-center justify-center gap-1.5">
              <div className="grid grid-cols-4 gap-1.5 w-[74%]">
                {['#007aff', '#10b981', '#f59e0b', '#6366f1'].map((c) => (
                  <div key={c} className="aspect-square rounded-[4px]" style={{ backgroundColor: c, opacity: 0.85 }} />
                ))}
              </div>
              <div className="w-[62%] h-[3px] rounded-full bg-neutral-300 dark:bg-neutral-600 mt-1" />
            </div>
          </div>
        );

      case 'terminal':
        return (
          <div className="h-full bg-[#1a1b1e] p-2 font-mono flex flex-col gap-1">
            <div className="flex items-center gap-1">
              <span className="w-3 h-[3px] rounded-full bg-emerald-400" />
              <span className="w-10 h-[3px] rounded-full bg-white/75" />
            </div>
            <div className="w-16 h-[2.5px] rounded-full bg-white/35" />
            <div className="w-12 h-[2.5px] rounded-full bg-sky-400/65" />
            <div className="flex items-center gap-1 mt-0.5">
              <span className="w-3 h-[3px] rounded-full bg-emerald-400" />
              <span className="w-1.5 h-[5px] bg-white/80" />
            </div>
          </div>
        );

      case 'vscode':
        return (
          <div className="flex h-full bg-[#1e1e1e]">
            <div className="w-[9%] bg-[#252526] border-r border-white/5" />
            <div className="w-[22%] bg-[#252526] border-r border-white/5 p-1 space-y-1">
              <div className="h-[2.5px] w-4/5 bg-white/35 rounded-full" />
              <div className="h-[2.5px] w-3/5 bg-white/20 rounded-full" />
              <div className="h-[2.5px] w-4/5 bg-[#007acc]/70 rounded-full" />
              <div className="h-[2.5px] w-2/3 bg-white/20 rounded-full" />
            </div>
            <div className="flex-1 p-2 space-y-1">
              <div className="h-[2.5px] w-2/3 bg-[#569cd6]/80 rounded-full" />
              <div className="h-[2.5px] w-4/5 bg-[#ce9178]/70 rounded-full ml-2" />
              <div className="h-[2.5px] w-1/2 bg-[#9cdcfe]/70 rounded-full ml-2" />
              <div className="h-[2.5px] w-3/5 bg-[#6a9955]/75 rounded-full ml-4" />
              <div className="h-[2.5px] w-1/3 bg-[#dcdcaa]/75 rounded-full" />
            </div>
          </div>
        );

      case 'devtools':
        return (
          <div className="flex flex-col h-full bg-[#242424]">
            <div className="h-[18%] bg-[#2d2d2d] border-b border-white/10 px-2 flex items-center gap-1.5">
              <div className="w-6 h-[3px] rounded-full bg-sky-400" />
              <div className="w-5 h-[3px] rounded-full bg-white/35" />
              <div className="w-5 h-[3px] rounded-full bg-white/35" />
            </div>
            <div className="flex-1 flex">
              <div className="w-[58%] border-r border-white/10 p-1.5 space-y-1">
                <div className="h-[2.5px] w-4/5 bg-purple-400/70 rounded-full" />
                <div className="h-[2.5px] w-3/4 bg-sky-300/60 rounded-full ml-2" />
                <div className="h-[2.5px] w-2/3 bg-amber-300/60 rounded-full ml-2" />
              </div>
              <div className="flex-1 p-1.5 space-y-1">
                <div className="h-[2.5px] w-full bg-emerald-400/55 rounded-full" />
                <div className="h-[2.5px] w-4/5 bg-white/30 rounded-full" />
              </div>
            </div>
          </div>
        );

      case 'word':
        return (
          <div className="flex flex-col h-full bg-[#e6e6e6]">
            <div className="h-[20%] bg-[#2b579a] px-2 flex items-center gap-1">
              <div className="w-2.5 h-2.5 rounded-[2px] bg-white/90 text-[#2b579a] text-[6px] font-bold flex items-center justify-center leading-none">
                W
              </div>
              <div className="w-10 h-[3px] rounded-full bg-white/70" />
            </div>
            <div className="flex-1 flex items-center justify-center p-1.5 bg-[#d9d9d9]">
              <div className="w-[64%] h-full bg-white shadow-sm border border-black/10 p-1.5 space-y-1">
                <div className="h-[2px] w-4/5 bg-neutral-300 rounded-full" />
                <div className="h-[2px] w-full bg-neutral-200 rounded-full" />
                <div className="h-[2px] w-3/5 bg-neutral-200 rounded-full" />
              </div>
            </div>
          </div>
        );

      case 'excel':
        return (
          <div className="flex flex-col h-full bg-white">
            <div className="h-[20%] bg-[#217346] px-2 flex items-center gap-1">
              <div className="w-2.5 h-2.5 rounded-[2px] bg-white/90 text-[#217346] text-[6px] font-bold flex items-center justify-center leading-none">
                X
              </div>
              <div className="w-10 h-[3px] rounded-full bg-white/70" />
            </div>
            <div className="flex-1 grid grid-cols-5 grid-rows-4 border-t border-black/10">
              {Array.from({ length: 20 }).map((_, i) => (
                <div
                  key={i}
                  className={`border-r border-b border-neutral-200 ${
                    i === 6 ? 'ring-1 ring-[#217346] bg-[#217346]/10' : i < 5 ? 'bg-neutral-100' : ''
                  }`}
                />
              ))}
            </div>
          </div>
        );

      case 'powerpoint':
        return (
          <div className="flex flex-col h-full bg-[#e6e6e6]">
            <div className="h-[20%] bg-[#b7472a] px-2 flex items-center gap-1">
              <div className="w-2.5 h-2.5 rounded-[2px] bg-white/90 text-[#b7472a] text-[6px] font-bold flex items-center justify-center leading-none">
                P
              </div>
              <div className="w-12 h-[3px] rounded-full bg-white/70" />
            </div>
            <div className="flex-1 flex p-1.5 gap-1.5 bg-[#d9d9d9]">
              <div className="w-[22%] flex flex-col gap-1">
                <div className="w-full aspect-[16/10] bg-white border border-[#b7472a] rounded-[1px]" />
              </div>
              <div className="flex-1 bg-white shadow-sm border border-black/10 flex flex-col items-center justify-center gap-1 p-1">
                <div className="w-[70%] h-[5px] border border-dashed border-neutral-300" />
                <div className="w-[50%] h-[3px] border border-dashed border-neutral-300" />
              </div>
            </div>
          </div>
        );

      case 'gimp':
        return (
          <div className="flex h-full bg-[#363636]">
            <div className="w-[14%] bg-[#454545] border-r border-black/25 p-1 grid grid-cols-2 gap-0.5 content-start">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="aspect-square rounded-[1px] bg-neutral-300/45" />
              ))}
            </div>
            <div className="flex-1 flex items-center justify-center p-2 bg-[#2b2b2b]">
              <div className="w-[78%] h-[78%] bg-white shadow-md" />
            </div>
            <div className="w-[18%] bg-[#454545] border-l border-black/25 p-1 space-y-1">
              <div className="h-[4px] bg-sky-400/50 rounded-[1px]" />
              <div className="h-[3px] bg-white/25 rounded-[1px]" />
            </div>
          </div>
        );

      case 'kubeezcut':
        return (
          <div className="flex flex-col h-full bg-[#09090b]">
            <div className="flex-1 flex min-h-0 p-1 gap-1">
              <div className="w-[24%] bg-[#141418] rounded-[2px] p-1 space-y-1">
                <div className="h-[4px] w-3/4 bg-indigo-400/70 rounded-[1px]" />
                <div className="h-[8px] bg-white/10 rounded-[1px]" />
                <div className="h-[8px] bg-white/10 rounded-[1px]" />
              </div>
              <div className="flex-1 bg-black rounded-[2px] flex items-center justify-center border border-white/10">
                <div className="w-[62%] h-[68%] bg-gradient-to-br from-indigo-500/40 to-fuchsia-500/25 rounded-[1px]" />
              </div>
            </div>
            <div className="h-[30%] bg-[#111115] border-t border-white/10 p-1 space-y-1">
              <div className="flex gap-1 h-[6px]">
                <div className="w-[38%] bg-indigo-500/80 rounded-[1px]" />
                <div className="w-[46%] bg-sky-500/70 rounded-[1px]" />
              </div>
              <div className="flex gap-1 h-[5px]">
                <div className="w-[58%] bg-emerald-500/65 rounded-[1px]" />
                <div className="w-[26%] bg-amber-500/65 rounded-[1px]" />
              </div>
            </div>
          </div>
        );

      case 'photoshop':
        return (
          <div className="flex flex-col h-full bg-[#2b2d31]">
            <div className="h-[14%] bg-[#1f2124] border-b border-black/35 px-2 flex items-center gap-1.5">
              <span className="text-[6px] font-bold text-[#31a8ff]">Ps</span>
              <div className="w-8 h-[2.5px] rounded-full bg-white/25" />
              <div className="w-6 h-[2.5px] rounded-full bg-white/15" />
            </div>
            <div className="flex-1 flex min-h-0">
              <div className="w-[11%] bg-[#323438] border-r border-black/30 p-0.5 space-y-0.5">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className={`w-full aspect-square rounded-[1px] ${i === 1 ? 'bg-[#31a8ff]/70' : 'bg-white/20'}`} />
                ))}
              </div>
              <div className="flex-1 flex items-center justify-center p-2 bg-[#222428]">
                <div className="w-[78%] h-[78%] bg-white shadow-md" />
              </div>
              <div className="w-[22%] bg-[#323438] border-l border-black/30 p-1 space-y-1">
                <div className="h-[6px] rounded-[1px] bg-[#31a8ff]/35" />
                <div className="h-[3px] rounded-[1px] bg-white/25" />
                <div className="h-[3px] rounded-[1px] bg-white/15" />
              </div>
            </div>
          </div>
        );

      case 'acrobat':
        return (
          <div className="flex flex-col h-full bg-[#525659]">
            <div className="h-[22%] bg-[#e6e6e6] border-b border-black/20 px-2 flex items-center justify-between">
              <div className="flex gap-1">
                <div className="w-3 h-2 rounded-[1px] bg-[#c92a2a]/85" />
                <div className="w-5 h-2 rounded-[1px] bg-neutral-400/60" />
              </div>
              <div className="w-8 h-2 rounded-[1px] bg-white border border-black/15" />
            </div>
            <div className="flex-1 flex items-center justify-center p-1.5">
              <div className="w-[54%] h-full bg-white shadow-md p-1.5 space-y-1">
                <div className="h-[3px] w-3/4 bg-[#c92a2a]/60 rounded-full" />
                <div className="h-[2px] w-full bg-neutral-300 rounded-full" />
                <div className="h-[2px] w-5/6 bg-neutral-200 rounded-full" />
                <div className="h-[2px] w-2/3 bg-neutral-200 rounded-full" />
              </div>
            </div>
          </div>
        );

      case 'monitor':
        return (
          <div className="flex flex-col h-full bg-white dark:bg-[#1e1e20] p-2 justify-between">
            <div className="space-y-1">
              <div className="h-[3px] w-full bg-neutral-200 dark:bg-neutral-700 rounded-full overflow-hidden">
                <div className="h-full w-[42%] bg-emerald-500" />
              </div>
              <div className="h-[3px] w-full bg-neutral-200 dark:bg-neutral-700 rounded-full overflow-hidden">
                <div className="h-full w-[68%] bg-sky-500" />
              </div>
              <div className="h-[3px] w-full bg-neutral-200 dark:bg-neutral-700 rounded-full overflow-hidden">
                <div className="h-full w-[28%] bg-amber-500" />
              </div>
            </div>
            <div className="h-[36%] flex items-end gap-[2px] px-0.5">
              {[25, 42, 35, 68, 52, 74, 48, 60, 38, 55, 45, 70].map((h, i) => (
                <div
                  key={i}
                  className="flex-1 bg-[var(--mac-accent)]/75 rounded-t-[1px]"
                  style={{ height: `${h}%` }}
                />
              ))}
            </div>
          </div>
        );

      case 'vlc':
        return (
          <div className="flex flex-col h-full bg-[#1a1a1c]">
            <div className="flex-1 flex items-center justify-center bg-[#0f0f10]">
              <div className="w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-b-[14px] border-b-[#ff7a00] opacity-85" />
            </div>
            <div className="h-[22%] bg-[#262629] border-t border-white/10 px-2 flex items-center gap-1.5">
              <div className="w-2 h-2 rounded-full bg-neutral-300/80" />
              <div className="flex-1 h-[2.5px] rounded-full bg-white/15 overflow-hidden">
                <div className="h-full w-[42%] bg-[#ff7a00]" />
              </div>
              <div className="w-3 h-[3px] rounded-full bg-white/30" />
            </div>
          </div>
        );

      case 'music':
        return (
          <div className="flex flex-col h-full bg-white dark:bg-[#1e1e20]">
            <div className="h-[22%] bg-[#f5f5f7] dark:bg-[#2c2c2e] border-b border-black/10 px-2 flex items-center justify-center gap-2">
              <div className="w-2 h-2 rounded-full bg-[#fa233b]/80" />
              <div className="w-[46%] h-[62%] rounded-[2px] bg-[#ececef] dark:bg-black/30 border border-black/10" />
            </div>
            <div className="flex-1 flex">
              <div className="w-[26%] bg-[#f2f2f5] dark:bg-[#252528] border-r border-black/10 p-1.5 space-y-1">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className={`h-[3px] rounded-full ${i === 1 ? 'bg-[#fa233b]/75 w-4/5' : 'bg-neutral-400/40 w-3/4'}`}
                  />
                ))}
              </div>
              <div className="flex-1 p-2 space-y-1">
                <div className="h-[4px] w-2/5 rounded-full bg-neutral-300 dark:bg-neutral-600" />
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-[3px] w-full rounded-full bg-neutral-200 dark:bg-neutral-700" />
                ))}
              </div>
            </div>
          </div>
        );

      case 'settings':
        return (
          <div className="flex flex-col h-full bg-[#f0f0f2] dark:bg-[#232325]">
            <div className="h-[20%] bg-[#e5e5e7] dark:bg-[#323234] border-b border-black/10 px-2 flex items-center justify-end">
              <div className="w-10 h-2 rounded-[2px] bg-white dark:bg-black/25" />
            </div>
            <div className="flex-1 p-2 grid grid-cols-5 gap-1.5 content-center">
              {['#007aff', '#5856d6', '#ff9500', '#34c759', '#ff3b30', '#5ac8fa', '#af52de', '#8e8e93', '#ffcc00', '#00c7be'].map((c, i) => (
                <div key={i} className="w-3 h-3 rounded-[3px] mx-auto shadow-sm" style={{ backgroundColor: c }} />
              ))}
            </div>
          </div>
        );

      default:
        return <div className="h-full bg-neutral-100 dark:bg-neutral-800" />;
    }
  };

  return (
    <div className="w-full h-full flex flex-col overflow-hidden bg-white dark:bg-[#1e1e20] rounded-[5px] border border-black/20 dark:border-white/15 shadow-inner">
      {/* Mini macOS titlebar */}
      <div className={`shrink-0 flex items-center justify-between px-1.5 ${compact ? 'h-[11px]' : 'h-[14px]'} bg-gradient-to-b from-[#ececee] to-[#dedde0] dark:from-[#3b3b3d] dark:to-[#2f2f31] border-b border-black/15`}>
        <div className="flex items-center gap-[2.5px]">
          <span className={`${compact ? 'w-[3.5px] h-[3.5px]' : 'w-[4.5px] h-[4.5px]'} rounded-full bg-[#ff5f57]`} />
          <span className={`${compact ? 'w-[3.5px] h-[3.5px]' : 'w-[4.5px] h-[4.5px]'} rounded-full bg-[#febc2e]`} />
          <span className={`${compact ? 'w-[3.5px] h-[3.5px]' : 'w-[4.5px] h-[4.5px]'} rounded-full bg-[#28c840]`} />
        </div>
        {!compact && (
          <span className="text-[7px] font-medium text-neutral-700 dark:text-neutral-200 truncate px-1">
            {title}
          </span>
        )}
        <div className="w-[14px]" />
      </div>

      {/* Mini body */}
      <div className="flex-1 min-h-0 relative overflow-hidden">
        {renderBody()}
        <div className="absolute bottom-1 right-1 drop-shadow-[0_2px_4px_rgba(0,0,0,0.45)] pointer-events-none">
          <AppIcon appId={appId} size={compact ? 14 : 20} />
        </div>
      </div>
    </div>
  );
};

interface DockMinimizedTileProps {
  win: WindowState;
  title: string;
}

export const DockMinimizedTile: React.FC<DockMinimizedTileProps> = ({ win, title }) => (
  <div className="relative w-full h-full flex items-center justify-center p-[2px]">
    <div className="w-full h-[76%] rounded-[3px] overflow-hidden shadow-[0_3px_8px_rgba(0,0,0,0.42)] bg-white dark:bg-[#1e1e20]">
      <AppPreviewThumbnail appId={win.appId} title={title} compact />
    </div>
  </div>
);
