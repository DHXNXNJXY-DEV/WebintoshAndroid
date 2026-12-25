import React, { useEffect, useMemo, useState } from 'react';
import { AppId, FileItem } from '../../types/os';
import { AppIcon } from '../icons/CatalinaIcons';
import {
  getDefaultAppForFile,
  getFileExtension,
  getOpenWithModalApps,
  isUnsuitableFileType,
} from '../../utils/fileAssociations';
import { getAppName, I18N, LangCode } from '../../utils/i18n';
import { AlertTriangle, FileQuestion } from 'lucide-react';

interface OpenWithDialogProps {
  file: FileItem | null;
  reason?: 'unsuitable' | 'choose';
  attemptedAppId?: AppId;
  lang: LangCode;
  onClose: () => void;
  onSelectApp: (file: FileItem, appId: AppId, alwaysOpenWith: boolean) => void;
}

export const OpenWithDialog: React.FC<OpenWithDialogProps> = ({
  file,
  reason = 'unsuitable',
  attemptedAppId,
  lang,
  onClose,
  onSelectApp,
}) => {
  const t = I18N[lang];
  const [scope, setScope] = useState<'recommended' | 'all'>('recommended');
  const [alwaysOpenWith, setAlwaysOpenWith] = useState(false);

  const { recommended, all } = useMemo(() => {
    if (!file) return { recommended: [] as AppId[], all: [] as AppId[] };
    return getOpenWithModalApps(file);
  }, [file]);

  const unsuitable = file ? isUnsuitableFileType(file) : false;
  const defaultApp = file ? getDefaultAppForFile(file) : null;
  const list = scope === 'recommended' ? recommended : all;
  const [selectedAppId, setSelectedAppId] = useState<AppId>('vscode');

  useEffect(() => {
    if (!file) return;
    setScope(unsuitable ? 'all' : 'recommended');
    setAlwaysOpenWith(false);
    setSelectedAppId(defaultApp || recommended[0] || all[0] || 'vscode');
  }, [file, unsuitable, defaultApp, recommended, all]);

  useEffect(() => {
    if (!file) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const curIdx = list.indexOf(selectedAppId);
        const nextIdx =
          e.key === 'ArrowDown'
            ? (curIdx + 1) % Math.max(1, list.length)
            : (curIdx - 1 + list.length) % Math.max(1, list.length);
        if (list[nextIdx]) setSelectedAppId(list[nextIdx]);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (selectedAppId) onSelectApp(file, selectedAppId, alwaysOpenWith);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [file, list, selectedAppId, alwaysOpenWith, onClose, onSelectApp]);

  if (!file) return null;

  const ext = getFileExtension(file.name);
  const attemptedAppName = attemptedAppId ? getAppName(attemptedAppId, lang) : '';
  const hasAppMismatch = Boolean(attemptedAppId);
  const effectiveUnsuitable = hasAppMismatch || (reason === 'unsuitable' && unsuitable);

  const getAppRoleNote = (appId: AppId): string => {
    if (defaultApp === appId) return t.defaultAppTag.replace(/[()]/g, '');
    if (recommended.includes(appId) && !unsuitable) return t.recommendedBadge;
    if (unsuitable) {
      if (appId === 'vscode') return lang === 'ja' ? 'テキスト / インスペクタ' : 'Inspect / Text View';
      if (appId === 'vlc') return lang === 'ja' ? 'メディア再生を試行' : 'Try Media Playback';
      if (appId === 'terminal') return lang === 'ja' ? 'シェルで開く' : 'Open Terminal Session';
      return t.mayNotSupport;
    }
    return getAppName(appId, lang);
  };

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label={t.openWithTitle}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={onClose}
      className="fixed inset-0 z-[1010] bg-transparent flex items-center justify-center p-4 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-[392px] max-w-full rounded-[10px] overflow-hidden mac-popover mac-window-shadow border border-black/20 dark:border-white/18 text-neutral-900 dark:text-neutral-100 animate-mac-window-open"
      >
        {/* Top alert / file header */}
        <div className="px-4 pt-3.5 pb-2.5 flex items-start gap-3 border-b border-black/10 dark:border-white/10">
          <div className="relative w-10 h-10 shrink-0 rounded-[9px] bg-gradient-to-b from-white to-neutral-200 dark:from-neutral-700 dark:to-neutral-800 border border-black/15 dark:border-white/15 shadow-xs flex items-center justify-center">
            <FileQuestion className="w-5 h-5 text-neutral-600 dark:text-neutral-200" />
            {effectiveUnsuitable && (
              <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-amber-400 border-[1.5px] border-white dark:border-neutral-800 flex items-center justify-center shadow-xs">
                <AlertTriangle className="w-2.5 h-2.5 text-amber-950" />
              </span>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-[13px] font-semibold leading-snug">
              {hasAppMismatch
                ? t.appCannotOpenTitle(attemptedAppName, file.name)
                : effectiveUnsuitable
                ? t.noDefaultAppTitle(file.name)
                : t.chooseAppSubtitle(file.name)}
            </h2>
            <p className="mt-0.5 text-[11px] text-neutral-600 dark:text-neutral-400 leading-snug">
              {hasAppMismatch
                ? t.appCannotOpenSubtitle(attemptedAppName)
                : effectiveUnsuitable
                ? t.noDefaultAppSubtitle
                : `${file.size} · ${ext || file.kind.toUpperCase()}`}
            </p>
          </div>
        </div>

        {/* Enable scope segmented toggle */}
        <div className="px-4 pt-2.5 pb-1.5 flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
            {t.openWithTitle}
          </span>
          <div className="inline-flex rounded-[6px] p-[2px] bg-black/8 dark:bg-white/10 border border-black/10 dark:border-white/10 text-[10.5px]">
            <button
              type="button"
              onClick={() => setScope('recommended')}
              className={`px-2 py-[2px] rounded-[4px] font-medium transition-colors ${
                scope === 'recommended'
                  ? 'bg-white dark:bg-neutral-600 shadow-xs text-neutral-900 dark:text-white'
                  : 'text-neutral-600 dark:text-neutral-300'
              }`}
            >
              {t.recommendedApps}
            </button>
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`px-2 py-[2px] rounded-[4px] font-medium transition-colors ${
                scope === 'all'
                  ? 'bg-white dark:bg-neutral-600 shadow-xs text-neutral-900 dark:text-white'
                  : 'text-neutral-600 dark:text-neutral-300'
              }`}
            >
              {t.allApps}
            </button>
          </div>
        </div>

        {/* App selector list */}
        <div className="px-4 pb-2.5">
          <div
            role="listbox"
            className="h-[168px] overflow-y-auto mac-scrollbar rounded-[7px] border border-black/12 dark:border-white/12 bg-white/75 dark:bg-black/25 p-1"
          >
            {list.map((appId) => {
              const isSelected = selectedAppId === appId;
              const isCompat = !unsuitable && recommended.includes(appId);
              return (
                <button
                  key={appId}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => setSelectedAppId(appId)}
                  onDoubleClick={() => onSelectApp(file, appId, alwaysOpenWith)}
                  className={`w-full flex items-center justify-between gap-2 px-2 py-[5px] rounded-[5px] text-left cursor-default transition-colors focus:outline-none ${
                    isSelected
                      ? 'bg-[var(--mac-accent)] text-white'
                      : 'hover:bg-black/5 dark:hover:bg-white/10'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <AppIcon appId={appId} size={20} />
                    <span className="text-[12px] font-medium truncate">
                      {getAppName(appId, lang)}
                    </span>
                  </span>
                  <span
                    className={`text-[10px] shrink-0 truncate max-w-[148px] ${
                      isSelected
                        ? 'text-white/90'
                        : isCompat
                        ? 'text-[var(--mac-accent)]'
                        : 'text-neutral-500 dark:text-neutral-400'
                    }`}
                  >
                    {getAppRoleNote(appId)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Footer actions */}
        <div className="px-4 py-2.5 bg-black/[0.03] dark:bg-white/[0.03] border-t border-black/10 dark:border-white/10 flex items-center justify-between gap-2">
          <label className="flex items-center gap-1.5 text-[11px] text-neutral-700 dark:text-neutral-300 cursor-pointer">
            <input
              type="checkbox"
              checked={alwaysOpenWith}
              onChange={(e) => setAlwaysOpenWith(e.target.checked)}
              disabled={!ext}
              className="rounded border-black/30 accent-[var(--mac-accent)]"
            />
            <span className={!ext ? 'opacity-50' : ''}>{t.alwaysOpenWith}</span>
          </label>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1 rounded-[5px] border border-black/15 dark:border-white/15 bg-white/80 dark:bg-white/10 hover:bg-white dark:hover:bg-white/15 text-[11.5px] font-medium focus:outline-none"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              onClick={() => selectedAppId && onSelectApp(file, selectedAppId, alwaysOpenWith)}
              className="px-3.5 py-1 rounded-[5px] bg-[var(--mac-accent)] hover:bg-[var(--mac-accent-hover)] text-white text-[11.5px] font-medium shadow-xs focus:outline-none"
            >
              {t.openAction}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
