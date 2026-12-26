import React, { useEffect, useRef, useState } from 'react';
import { Check, LayoutGrid, Monitor, Search, Wifi } from 'lucide-react';
import { AppId, OSSettings } from '../../types/os';
import { AppleLogo } from '../icons/CatalinaIcons';
import { SiriOrbIcon } from './SiriVisuals';
import { getAppName, getFolderLabel, I18N, LangCode, SUPPORTED_LANGUAGES } from '../../utils/i18n';

interface MenuItem {
  label?: string;
  shortcut?: string;
  divider?: boolean;
  disabled?: boolean;
  action?: () => void;
}

interface MenuBarProps {
  activeAppId: AppId;
  activeAppName: string;
  settings: OSSettings;
  lang: LangCode;
  entered?: boolean;
  onChangeLanguage: (code: LangCode) => void;
  onOpenApp: (appId: AppId, payload?: Record<string, unknown>) => void;
  onOpenAbout: () => void;
  onOpenSpotlight: () => void;
  onOpenForceQuit?: () => void;
  onOpenMissionControl?: () => void;
  onToggleNotifications: () => void;
  onToggleSiri?: () => void;
  siriOpen?: boolean;
  onLockScreen: () => void;
  onSleep: () => void;
  onCloseActiveWindow: () => void;
  onMinimizeActiveWindow: () => void;
  onToggleTheme: () => void;
  onToggleDesktopIcons: () => void;
  onNewFolder: () => void;
  onRestart: () => void;
  onShowAlert: (msg: string) => void;
}

const USFlag: React.FC = () => (
  <svg width="16" height="11" viewBox="0 0 19 13" className="rounded-[1px] shadow-[0_0_0_0.5px_rgba(0,0,0,0.2)] shrink-0">
    <rect width="19" height="13" fill="#ffffff" />
    {[0, 2, 4, 6, 8, 10, 12].map((y) => (
      <rect key={y} y={y} width="19" height="1" fill="#b22234" />
    ))}
    <rect width="8.5" height="7" fill="#3c3b6e" />
    {[1.5, 3.5, 5.5].map((y) =>
      [1.4, 3.3, 5.2, 7.1].map((x) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="0.45" fill="#ffffff" />
      ))
    )}
  </svg>
);

const JPFlag: React.FC = () => (
  <svg width="16" height="11" viewBox="0 0 19 13" className="rounded-[1px] shadow-[0_0_0_0.5px_rgba(0,0,0,0.25)] shrink-0">
    <rect width="19" height="13" fill="#ffffff" />
    <circle cx="9.5" cy="6.5" r="3.6" fill="#bc002d" />
  </svg>
);

const NotificationIcon: React.FC = () => (
  <svg width="14" height="12" viewBox="0 0 16 14" fill="currentColor">
    <circle cx="2" cy="2.5" r="1.2" />
    <rect x="4.6" y="1.7" width="10.4" height="1.6" rx="0.8" />
    <circle cx="2" cy="7" r="1.2" />
    <rect x="4.6" y="6.2" width="10.4" height="1.6" rx="0.8" />
    <circle cx="2" cy="11.5" r="1.2" />
    <rect x="4.6" y="10.7" width="10.4" height="1.6" rx="0.8" />
  </svg>
);

export const MenuBar: React.FC<MenuBarProps> = ({
  activeAppId,
  activeAppName,
  settings,
  lang,
  entered = true,
  onChangeLanguage,
  onOpenApp,
  onOpenAbout,
  onOpenSpotlight,
  onOpenForceQuit,
  onOpenMissionControl,
  onToggleNotifications,
  onToggleSiri,
  siriOpen = false,
  onLockScreen,
  onSleep,
  onCloseActiveWindow,
  onMinimizeActiveWindow,
  onToggleTheme,
  onToggleDesktopIcons,
  onNewFolder,
  onRestart,
  onShowAlert,
}) => {
  const t = I18N[lang];
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [openPopover, setOpenPopover] = useState<'wifi' | 'display' | 'lang' | null>(null);
  const [now, setNow] = useState(new Date());
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const tmr = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(tmr);
  }, []);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
        setOpenPopover(null);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  const formattedClock = now
    .toLocaleString(lang === 'ja' ? 'ja-JP' : 'en-US', {
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit',
      hour12: lang !== 'ja',
    })
    .replace(',', '');

  const localizedAppName = getAppName(activeAppId, lang) || activeAppName;

  const isOfficeApp =
    activeAppId === 'word' || activeAppId === 'excel' || activeAppId === 'powerpoint';

  const emitOffice = (action: string) => {
    window.dispatchEvent(
      new CustomEvent('office-menu-action', { detail: { appId: activeAppId, action } })
    );
  };

  const menus: Record<string, MenuItem[]> = {
    apple: [
      { label: t.aboutThisMac, action: onOpenAbout },
      { divider: true },
      { label: t.systemPrefs, action: () => onOpenApp('settings') },
      { label: t.systemMonitor, action: () => onOpenApp('monitor') },
      { divider: true },
      {
        label: t.forceQuit,
        shortcut: '⌥⌘⎋',
        action: () => (onOpenForceQuit ? onOpenForceQuit() : onOpenApp('monitor')),
      },
      { divider: true },
      { label: t.sleep, action: onSleep },
      { label: t.restart, action: onRestart },
      { label: t.shutDown, action: onSleep },
      { divider: true },
      { label: t.lockScreen, shortcut: '⌃⌘Q', action: onLockScreen },
    ],
    app: [
      {
        label: t.aboutApp(localizedAppName),
        action:
          activeAppId === 'finder'
            ? onOpenAbout
            : () => onShowAlert(`${localizedAppName} for Mac · Version 16.92`),
      },
      ...(isOfficeApp
        ? [
            { divider: true },
            {
              label: activeAppId === 'word' ? 'Preferences…' : 'Templates & Themes…',
              shortcut: '⌘,',
              action: () => emitOffice(activeAppId === 'word' ? 'preferences' : 'templates'),
            },
          ]
        : []),
      { divider: true },
      { label: t.hideApp(localizedAppName), shortcut: '⌘H', action: onMinimizeActiveWindow },
      { label: t.quitApp(localizedAppName), shortcut: '⌘Q', action: onCloseActiveWindow },
    ],
    File: isOfficeApp
      ? [
          {
            label:
              activeAppId === 'word'
                ? 'New Document'
                : activeAppId === 'excel'
                ? 'New Workbook'
                : 'New Presentation',
            shortcut: '⌘N',
            action: () => emitOffice('new'),
          },
          {
            label: 'New from Template…',
            shortcut: '⇧⌘P',
            action: () => emitOffice('templates'),
          },
          { label: 'Open…', shortcut: '⌘O', action: () => emitOffice('open') },
          { divider: true },
          { label: 'Save to Documents', shortcut: '⌘S', action: () => emitOffice('save') },
          {
            label:
              activeAppId === 'word'
                ? 'Export Word (.doc)…'
                : activeAppId === 'excel'
                ? 'Export CSV…'
                : 'Export HTML Slideshow…',
            action: () => emitOffice('export'),
          },
          { divider: true },
          { label: 'Print…', shortcut: '⌘P', action: () => emitOffice('print') },
          { label: t.closeWindow, shortcut: '⌘W', action: onCloseActiveWindow },
        ]
      : [
          { label: t.newFinderWindow, shortcut: '⌘N', action: () => onOpenApp('finder') },
          { label: t.newFolder, shortcut: '⇧⌘N', action: onNewFolder },
          { label: t.newSafariWindow, action: () => onOpenApp('safari') },
          { label: t.newTerminalWindow, action: () => onOpenApp('terminal') },
          { divider: true },
          { label: t.spotlightSearch, shortcut: '⌘Space', action: onOpenSpotlight },
          { label: t.closeWindow, shortcut: '⌘W', action: onCloseActiveWindow },
        ],
    Edit: isOfficeApp
      ? [
          { label: t.undo, shortcut: '⌘Z', action: () => emitOffice('undo') },
          { label: 'Redo', shortcut: '⇧⌘Z', action: () => emitOffice('redo') },
          { divider: true },
          { label: t.cut, shortcut: '⌘X', action: () => emitOffice('cut') },
          { label: t.copy, shortcut: '⌘C', action: () => emitOffice('copy') },
          { label: t.paste, shortcut: '⌘V', action: () => emitOffice('paste') },
          { divider: true },
          { label: 'Find & Replace…', shortcut: '⌘F', action: () => emitOffice('find') },
          { label: t.selectAll, shortcut: '⌘A', action: () => document.execCommand('selectAll') },
        ]
      : [
          { label: t.undo, shortcut: '⌘Z', disabled: true },
          { divider: true },
          { label: t.cut, shortcut: '⌘X', action: () => document.execCommand('cut') },
          { label: t.copy, shortcut: '⌘C', action: () => document.execCommand('copy') },
          { label: t.paste, shortcut: '⌘V', action: () => document.execCommand('paste') },
          { label: t.selectAll, shortcut: '⌘A', action: () => document.execCommand('selectAll') },
        ],
    View: [
      { label: settings.theme === 'dark' ? t.switchToLight : t.switchToDark, action: onToggleTheme },
      { label: settings.showDesktopIcons ? t.hideDesktopIcons : t.showDesktopIcons, action: onToggleDesktopIcons },
      { divider: true },
      { label: t.openLaunchpad, action: () => onOpenApp('launchpad') },
      { label: t.openSystemMonitor, action: () => onOpenApp('monitor') },
    ],
    Go: [
      { label: getFolderLabel('recents', lang), shortcut: '⇧⌘F', action: () => onOpenApp('finder', { folder: 'recents' }) },
      { label: getFolderLabel('applications', lang), shortcut: '⇧⌘A', action: () => onOpenApp('finder', { folder: 'applications' }) },
      { label: getFolderLabel('desktop', lang), shortcut: '⇧⌘D', action: () => onOpenApp('finder', { folder: 'desktop' }) },
      { label: getFolderLabel('documents', lang), shortcut: '⇧⌘O', action: () => onOpenApp('finder', { folder: 'documents' }) },
      { label: getFolderLabel('downloads', lang), shortcut: '⌥⌘L', action: () => onOpenApp('finder', { folder: 'downloads' }) },
      { divider: true },
      { label: getAppName('safari', lang), action: () => onOpenApp('safari') },
      { label: getAppName('vscode', lang), action: () => onOpenApp('vscode') },
      { label: getAppName('devtools', lang), shortcut: '⌥⌘I', action: () => onOpenApp('devtools') },
      { label: getAppName('terminal', lang), action: () => onOpenApp('terminal') },
      { label: getAppName('monitor', lang), action: () => onOpenApp('monitor') },
      { divider: true },
      { label: getAppName('word', lang), action: () => onOpenApp('word') },
      { label: getAppName('excel', lang), action: () => onOpenApp('excel') },
      { label: getAppName('powerpoint', lang), action: () => onOpenApp('powerpoint') },
      { label: getAppName('gimp', lang), action: () => onOpenApp('gimp') },
      { label: getAppName('photoshop', lang), action: () => onOpenApp('photoshop') },
      { label: getAppName('acrobat', lang), action: () => onOpenApp('acrobat') },
      { label: getAppName('vlc', lang), action: () => onOpenApp('vlc') },
      { label: getAppName('music', lang), action: () => onOpenApp('music') },
      { label: getAppName('audacity', lang), action: () => onOpenApp('audacity') },
      { label: getAppName('kubeezcut', lang), action: () => onOpenApp('kubeezcut') },
      { label: getAppName('facetime', lang), action: () => onOpenApp('facetime') },
      { label: getAppName('photos', lang), action: () => onOpenApp('photos') },
      { divider: true },
      { label: getAppName('settings', lang), action: () => onOpenApp('settings') },
    ],
    Window: [
      { label: t.minimize, shortcut: '⌘M', action: onMinimizeActiveWindow },
      { label: t.zoom, action: () => onShowAlert(t.zoomHint) },
      { divider: true },
      { label: 'Mission Control', shortcut: 'F3', action: onOpenMissionControl },
    ],
    Help: [
      ...(onToggleSiri
        ? [{ label: lang === 'ja' ? 'Siriに尋ねる…' : 'Ask Siri…', shortcut: '⌥Space', action: onToggleSiri }]
        : []),
      { label: t.spotlightPlaceholder, shortcut: '⌘Space', action: onOpenSpotlight },
      { label: t.aboutThisMac, action: onOpenAbout },
    ],
  };

  const menuDefs: { key: string; label: string }[] = [
    { key: 'File', label: t.menuFile },
    { key: 'Edit', label: t.menuEdit },
    { key: 'View', label: t.menuView },
    { key: 'Go', label: t.menuGo },
    { key: 'Window', label: t.menuWindow },
    { key: 'Help', label: t.menuHelp },
  ];

  const renderDropdown = (items: MenuItem[]) => (
    <div className="mac-popover absolute top-[23px] left-0 min-w-[224px] rounded-[7px] p-1 z-[1000] text-[13px] leading-[18px] text-neutral-900 dark:text-neutral-100">
      {items.map((item, i) =>
        item.divider ? (
          <div key={i} className="mx-2.5 my-[5px] border-t border-black/10 dark:border-white/15" />
        ) : (
          <button
            key={i}
            type="button"
            disabled={item.disabled}
            onClick={() => {
              if (!item.disabled && item.action) item.action();
              setOpenMenu(null);
            }}
            className={`group w-full flex items-center justify-between gap-5 px-2.5 py-[4px] rounded-[4px] text-left whitespace-nowrap transition-colors ${
              item.disabled
                ? 'opacity-40 cursor-default'
                : 'hover:bg-[var(--mac-accent)] hover:text-white cursor-default'
            }`}
          >
            <span>{item.label}</span>
            {item.shortcut && (
              <span className="text-[11.5px] opacity-55 group-hover:opacity-90 shrink-0">{item.shortcut}</span>
            )}
          </button>
        )
      )}
    </div>
  );

  return (
    <header
      ref={barRef}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className={`mac-menubar fixed top-0 left-0 right-0 h-[23px] z-[900] flex items-center justify-between px-2.5 text-[13px] leading-none text-neutral-950 dark:text-neutral-100 select-none ${
        entered ? 'animate-mac-menubar-in' : ''
      }`}
    >
      <div className="flex items-center h-full">
        <div className="relative h-full flex items-center">
          <button
            type="button"
            aria-label="Apple menu"
            onMouseEnter={() => openMenu && setOpenMenu('apple')}
            onClick={() => {
              setOpenPopover(null);
              setOpenMenu(openMenu === 'apple' ? null : 'apple');
            }}
            className={`h-full px-2.5 flex items-center justify-center rounded-[2px] ${
              openMenu === 'apple' ? 'bg-[var(--mac-accent)] text-white' : 'hover:bg-black/10 dark:hover:bg-white/10'
            }`}
          >
            <AppleLogo className="h-[15px] w-auto -mt-[1px]" />
          </button>
          {openMenu === 'apple' && renderDropdown(menus.apple)}
        </div>

        <div className="relative h-full flex items-center">
          <button
            type="button"
            onMouseEnter={() => openMenu && setOpenMenu('app')}
            onClick={() => {
              setOpenPopover(null);
              setOpenMenu(openMenu === 'app' ? null : 'app');
            }}
            className={`h-full px-2.5 flex items-center font-bold tracking-[-0.01em] whitespace-nowrap rounded-[2px] ${
              openMenu === 'app' ? 'bg-[var(--mac-accent)] text-white' : 'hover:bg-black/10 dark:hover:bg-white/10'
            }`}
          >
            {localizedAppName}
          </button>
          {openMenu === 'app' && renderDropdown(menus.app)}
        </div>

        {menuDefs.map((m) => (
          <div key={m.key} className="relative h-full flex items-center">
            <button
              type="button"
              onMouseEnter={() => openMenu && setOpenMenu(m.key)}
              onClick={() => {
                setOpenPopover(null);
                setOpenMenu(openMenu === m.key ? null : m.key);
              }}
              className={`h-full px-2.5 flex items-center font-normal whitespace-nowrap rounded-[2px] ${
                openMenu === m.key ? 'bg-[var(--mac-accent)] text-white' : 'hover:bg-black/10 dark:hover:bg-white/10'
              }`}
            >
              {m.label}
            </button>
            {openMenu === m.key && renderDropdown(menus[m.key])}
          </div>
        ))}
      </div>

      <div className="flex items-center h-full gap-0.5">
        <div className="relative h-full flex items-center">
          <button
            type="button"
            aria-label={t.displays}
            onClick={() => {
              setOpenMenu(null);
              setOpenPopover(openPopover === 'display' ? null : 'display');
            }}
            className="h-full px-2 flex items-center hover:bg-black/10 dark:hover:bg-white/10 rounded-[2px]"
          >
            <Monitor className="w-[14px] h-[14px]" strokeWidth={1.8} />
          </button>
          {openPopover === 'display' && (
            <div className="mac-popover absolute top-[23px] right-0 w-56 rounded-[7px] p-2.5 text-[12px] z-[1000] space-y-1">
              <div className="font-semibold">{t.builtInDisplay}</div>
              <div className="text-neutral-500 tabular-nums">
                {window.screen.width} × {window.screen.height}
              </div>
              <button
                type="button"
                onClick={() => {
                  onToggleTheme();
                  setOpenPopover(null);
                }}
                className="w-full text-left px-2 py-1 mt-1 rounded hover:bg-[var(--mac-accent)] hover:text-white"
              >
                {settings.theme === 'dark' ? t.switchToLight : t.switchToDark}
              </button>
            </div>
          )}
        </div>

        <div className="relative h-full flex items-center">
          <button
            type="button"
            aria-label="Wi-Fi"
            onClick={() => {
              setOpenMenu(null);
              setOpenPopover(openPopover === 'wifi' ? null : 'wifi');
            }}
            className="h-full px-2 flex items-center hover:bg-black/10 dark:hover:bg-white/10 rounded-[2px]"
          >
            <Wifi className="w-[14px] h-[14px]" strokeWidth={2} />
          </button>
          {openPopover === 'wifi' && (
            <div className="mac-popover absolute top-[23px] right-0 w-56 rounded-[7px] p-2 text-[12px] z-[1000]">
              <div className="px-2 py-1 flex items-center justify-between">
                <span className="font-semibold">{t.network}</span>
                <span className="text-emerald-600 dark:text-emerald-400">
                  {navigator.onLine ? t.connected : t.offline}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onOpenApp('monitor');
                  setOpenPopover(null);
                }}
                className="w-full text-left px-2 py-1 mt-1 rounded hover:bg-[var(--mac-accent)] hover:text-white"
              >
                {t.systemMonitor}
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleNotifications}
          className="h-full px-2 flex items-center font-medium tabular-nums whitespace-nowrap hover:bg-black/10 dark:hover:bg-white/10 rounded-[2px]"
        >
          {formattedClock}
        </button>

        {/* Live English / Japanese Switcher */}
        <div className="relative h-full flex items-center">
          <button
            type="button"
            aria-label={t.languageLabel}
            onClick={() => {
              setOpenMenu(null);
              setOpenPopover(openPopover === 'lang' ? null : 'lang');
            }}
            className={`h-full px-2 flex items-center gap-1 rounded-[2px] ${
              openPopover === 'lang' ? 'bg-[var(--mac-accent)] text-white' : 'hover:bg-black/10 dark:hover:bg-white/10'
            }`}
          >
            {lang === 'ja' ? <JPFlag /> : <USFlag />}
          </button>
          {openPopover === 'lang' && (
            <div className="mac-popover absolute top-[23px] right-0 w-48 rounded-[7px] p-1 text-[12.5px] z-[1000]">
              {SUPPORTED_LANGUAGES.map((l) => {
                const active = lang === l.code;
                return (
                  <button
                    key={l.code}
                    type="button"
                    onClick={() => {
                      onChangeLanguage(l.code);
                      setOpenPopover(null);
                    }}
                    className={`w-full px-2.5 py-1.5 rounded-[4px] flex items-center justify-between gap-2 text-left transition-colors ${
                      active
                        ? 'bg-[var(--mac-accent)] text-white font-medium'
                        : 'hover:bg-black/10 dark:hover:bg-white/10'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      {l.code === 'ja' ? <JPFlag /> : <USFlag />}
                      <span>{l.nativeLabel}</span>
                    </span>
                    {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                );
              })}
              <div className="mx-2 my-1 border-t border-black/10 dark:border-white/15" />
              <button
                type="button"
                onClick={() => {
                  setOpenPopover(null);
                  onOpenApp('settings', { pane: 'language' });
                }}
                className="w-full px-2.5 py-1 rounded-[4px] text-left text-[11.5px] hover:bg-[var(--mac-accent)] hover:text-white"
              >
                {t.prefLanguage}…
              </button>
            </div>
          )}
        </div>

        {onOpenMissionControl && (
          <button
            type="button"
            aria-label="Mission Control"
            title="Mission Control (F3)"
            onClick={() => {
              setOpenMenu(null);
              setOpenPopover(null);
              onOpenMissionControl();
            }}
            className="h-full px-2 flex items-center hover:bg-black/10 dark:hover:bg-white/10 rounded-[2px]"
          >
            <LayoutGrid className="w-[13px] h-[13px]" strokeWidth={2} />
          </button>
        )}

        <button
          type="button"
          aria-label="Spotlight"
          onClick={() => {
            setOpenMenu(null);
            setOpenPopover(null);
            onOpenSpotlight();
          }}
          className="h-full px-2 flex items-center hover:bg-black/10 dark:hover:bg-white/10 rounded-[2px]"
        >
          <Search className="w-[13px] h-[13px]" strokeWidth={2.2} />
        </button>

        <button
          type="button"
          aria-label={t.notifications}
          onClick={() => {
            setOpenMenu(null);
            setOpenPopover(null);
            onToggleNotifications();
          }}
          className="h-full px-2 flex items-center hover:bg-black/10 dark:hover:bg-white/10 rounded-[2px]"
        >
          <NotificationIcon />
        </button>

        {onToggleSiri && (
          <button
            type="button"
            data-siri-toggle
            aria-label="Siri"
            title="Siri (⌥Space)"
            onClick={() => {
              setOpenMenu(null);
              setOpenPopover(null);
              onToggleSiri();
            }}
            className={`h-full px-2 flex items-center rounded-[2px] transition-colors ${
              siriOpen ? 'bg-black/15 dark:bg-white/20' : 'hover:bg-black/10 dark:hover:bg-white/10'
            }`}
          >
            <SiriOrbIcon size={15} />
          </button>
        )}
      </div>
    </header>
  );
};
