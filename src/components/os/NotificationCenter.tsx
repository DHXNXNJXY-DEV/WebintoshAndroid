import React, { useState } from 'react';
import { Cpu, HardDrive, X } from 'lucide-react';
import { AppId, NotificationItem } from '../../types/os';
import { getAppName, I18N, LangCode } from '../../utils/i18n';

interface NotificationCenterProps {
  open: boolean;
  lang: LangCode;
  notifications: NotificationItem[];
  fileCount: number;
  openWindowCount: number;
  onClose: () => void;
  onClearNotifications: () => void;
  onOpenApp: (appId: AppId) => void;
}

export const NotificationCenter: React.FC<NotificationCenterProps> = ({
  open,
  lang,
  notifications,
  fileCount,
  openWindowCount,
  onClose,
  onClearNotifications,
  onOpenApp,
}) => {
  const t = I18N[lang];
  const [tab, setTab] = useState<'today' | 'notifications'>('today');

  const today = new Date();
  const weekday = today.toLocaleDateString(lang === 'ja' ? 'ja-JP' : 'en-US', { weekday: 'long' });
  const monthDay = today.toLocaleDateString(lang === 'ja' ? 'ja-JP' : 'en-US', {
    month: 'long',
    day: 'numeric',
  });
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 8 : 8;

  return (
    <>
      {open && <div className="fixed inset-0 z-[870]" onClick={onClose} />}
      <aside
        className={`mac-popover fixed top-[23px] right-0 bottom-0 w-[320px] z-[880] border-l border-black/15 dark:border-white/15 flex flex-col transition-transform duration-200 ease-out ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="p-3 border-b border-black/10 dark:border-white/10">
          <div className="grid grid-cols-2 p-0.5 rounded-[6px] bg-black/10 dark:bg-white/10 text-[12px] font-medium">
            <button
              type="button"
              onClick={() => setTab('today')}
              className={`py-1 rounded-[5px] ${
                tab === 'today' ? 'bg-white dark:bg-neutral-600 text-neutral-900 dark:text-white shadow-sm' : 'text-neutral-600 dark:text-neutral-300'
              }`}
            >
              {t.today}
            </button>
            <button
              type="button"
              onClick={() => setTab('notifications')}
              className={`py-1 rounded-[5px] ${
                tab === 'notifications' ? 'bg-white dark:bg-neutral-600 text-neutral-900 dark:text-white shadow-sm' : 'text-neutral-600 dark:text-neutral-300'
              }`}
            >
              {t.notifications}
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto mac-scrollbar p-3.5 space-y-4 text-neutral-900 dark:text-neutral-100">
          {tab === 'today' ? (
            <>
              <div>
                <div className="text-[24px] font-light leading-tight">{weekday}</div>
                <div className="text-[16px] font-light text-neutral-600 dark:text-neutral-300">
                  {monthDay}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenApp('monitor');
                }}
                className="w-full text-left rounded-lg p-3 bg-white/65 dark:bg-white/10 hover:bg-white/80 dark:hover:bg-white/15 space-y-2"
              >
                <div className="flex items-center justify-between text-[12px] font-semibold">
                  <span className="flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-[var(--mac-accent)]" /> {getAppName('monitor', lang)}
                  </span>
                  <span className="text-[11px] text-[var(--mac-accent)]">{t.open}</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11.5px] text-neutral-600 dark:text-neutral-300 tabular-nums">
                  <div>{t.cpuCores(cores)}</div>
                  <div>{t.openWindowsCount(openWindowCount)}</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenApp('finder');
                }}
                className="w-full text-left rounded-lg p-3 bg-white/65 dark:bg-white/10 hover:bg-white/80 dark:hover:bg-white/15 space-y-1.5"
              >
                <div className="flex items-center justify-between text-[12px] font-semibold">
                  <span className="flex items-center gap-1.5">
                    <HardDrive className="w-3.5 h-3.5 text-[var(--mac-accent)]" /> Macintosh HD
                  </span>
                  <span className="text-[11px] text-[var(--mac-accent)]">Finder</span>
                </div>
                <div className="text-[11.5px] text-neutral-600 dark:text-neutral-300 tabular-nums">
                  {t.syncedItems(fileCount)}
                </div>
              </button>
            </>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-neutral-600 dark:text-neutral-300">{t.recent}</span>
                {notifications.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearNotifications}
                    className="text-[11px] text-neutral-500 hover:text-neutral-800 dark:hover:text-white flex items-center gap-1"
                  >
                    <X className="w-3 h-3" /> {t.clear}
                  </button>
                )}
              </div>
              {notifications.length === 0 ? (
                <div className="text-center text-[13px] text-neutral-500 py-12">{t.noNewNotifications}</div>
              ) : (
                notifications.map((n) => (
                  <div key={n.id} className="rounded-lg p-3 bg-white/65 dark:bg-white/10">
                    <div className="flex items-center justify-between text-[11px] text-neutral-500 mb-0.5">
                      <span className="font-semibold text-neutral-700 dark:text-neutral-200">{n.app}</span>
                      <span>{n.time}</span>
                    </div>
                    <div className="text-[13px] font-medium">{n.title}</div>
                    <div className="text-[12px] text-neutral-600 dark:text-neutral-300">{n.body}</div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </aside>
    </>
  );
};
