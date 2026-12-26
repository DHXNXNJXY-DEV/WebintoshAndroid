import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Film, Music } from 'lucide-react';
import { getAndroidFileBridge, isAndroidApp } from './utils/androidBridge';
import {
  AccentColor,
  AppId,
  BookmarkItem,
  FileItem,
  FinderOpenRequest,
  NotificationItem,
  OSSettings,
  UserAccount,
  WindowState,
  WindowUnsavedState,
} from './types/os';
import {
  ACCENT_COLORS,
  APPS,
  DEFAULT_DOCK_APPS,
  DEFAULT_SETTINGS,
  DEFAULT_USERS,
  INITIAL_BOOKMARKS,
  INITIAL_FILES,
  INITIAL_NOTIFICATIONS,
  MAX_DOCK_APPS,
  WALLPAPERS,
} from './data/initialData';
import { MenuBar } from './components/os/MenuBar';
import { Dock } from './components/os/Dock';
import { WindowFrame } from './components/os/WindowFrame';
import { Spotlight } from './components/os/Spotlight';
import { Launchpad } from './components/os/Launchpad';
import { MissionControl } from './components/os/MissionControl';
import { NotificationCenter } from './components/os/NotificationCenter';
import {
  deleteLiveWallpaperVideo,
  loadLiveWallpaperVideo,
  saveLiveWallpaperVideo,
} from './utils/liveWallpaperStorage';
import { SiriAction, SiriOverlay } from './components/os/SiriOverlay';
import { LockScreen } from './components/os/LockScreen';
import { BootScreen } from './components/os/BootScreen';
import { SetupAssistant } from './components/os/SetupAssistant';
import { AboutMac } from './components/os/AboutMac';
import { DisclaimerSheet } from './components/os/DisclaimerSheet';
import { ForceQuitDialog } from './components/os/ForceQuitDialog';
import { CopyProgressDialog, CopyProgressState } from './components/os/CopyProgressDialog';
import { FinderOpenDialog } from './components/os/FinderOpenDialog';
import { OpenWithDialog } from './components/os/OpenWithDialog';
import { UnsavedCloseDialog, UnsavedClosePromptState } from './components/os/UnsavedCloseDialog';
import { ContextMenuItem, DesktopContextMenu } from './components/os/DesktopContextMenu';
import { AppIcon, FolderIcon } from './components/icons/CatalinaIcons';
import { playAlertSound } from './utils/audio';
import {
  doesAppSupportFile,
  getDefaultAppForFile,
  getFileExtension,
  getOpenWithApps,
  isAudioFile,
  isImageFile,
  isKnownTextLikeMime,
  isPdfFile,
  isUnsuitableFileType,
  isVideoFile,
  isVSCodeFile,
} from './utils/fileAssociations';
import {
  getAppName,
  getFolderLabel,
  getLangSettingValue,
  I18N,
  LangCode,
  normalizeLang,
} from './utils/i18n';
import {
  clientToStage,
  getViewportScale,
  rectToStage,
  setViewportScale,
  STAGE_HEIGHT,
  STAGE_WIDTH,
} from './utils/viewport';
import {
  captureExternalDrop,
  ExternalDropSnapshot,
  hasExternalFilePayload,
  resolveExternalDropNodes,
} from './utils/externalDrop';

const FinderApp = lazy(() => import('./components/apps/FinderApp').then((m) => ({ default: m.FinderApp })));
const SafariApp = lazy(() => import('./components/apps/SafariApp').then((m) => ({ default: m.SafariApp })));
const TerminalApp = lazy(() => import('./components/apps/TerminalApp').then((m) => ({ default: m.TerminalApp })));
const SystemMonitorApp = lazy(() => import('./components/apps/SystemMonitorApp').then((m) => ({ default: m.SystemMonitorApp })));
const VSCodeApp = lazy(() => import('./components/apps/VSCodeApp').then((m) => ({ default: m.VSCodeApp })));
const DevToolsApp = lazy(() => import('./components/apps/DevToolsApp').then((m) => ({ default: m.DevToolsApp })));
const WordApp = lazy(() => import('./components/apps/WordApp').then((m) => ({ default: m.WordApp })));
const ExcelApp = lazy(() => import('./components/apps/ExcelApp').then((m) => ({ default: m.ExcelApp })));
const PowerPointApp = lazy(() => import('./components/apps/PowerPointApp').then((m) => ({ default: m.PowerPointApp })));
const GimpApp = lazy(() => import('./components/apps/GimpApp').then((m) => ({ default: m.GimpApp })));
const PhotoshopApp = lazy(() => import('./components/apps/PhotoshopApp').then((m) => ({ default: m.PhotoshopApp })));
const AdobeReaderApp = lazy(() => import('./components/apps/AdobeReaderApp').then((m) => ({ default: m.AdobeReaderApp })));
const VlcApp = lazy(() => import('./components/apps/VlcApp').then((m) => ({ default: m.VlcApp })));
const MusicApp = lazy(() => import('./components/apps/MusicApp').then((m) => ({ default: m.MusicApp })));
const FaceTimeApp = lazy(() => import('./components/apps/FaceTimeApp').then((m) => ({ default: m.FaceTimeApp })));
const PhotosApp = lazy(() => import('./components/apps/PhotosApp').then((m) => ({ default: m.PhotosApp })));
const AudacityApp = lazy(() => import('./components/apps/AudacityApp').then((m) => ({ default: m.AudacityApp })));
const KubeezCutApp = lazy(() => import('./components/apps/KubeezCutApp').then((m) => ({ default: m.KubeezCutApp })));
const SystemPreferencesApp = lazy(() => import('./components/apps/SystemPreferencesApp').then((m) => ({ default: m.SystemPreferencesApp })));

function loadState<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function App() {
  const [settings, setSettings] = useState<OSSettings>(() => {
    const rawLoaded = loadState<Partial<OSSettings> | null>('catalina_v4_settings', DEFAULT_SETTINGS);
    const safeLoaded = rawLoaded && typeof rawLoaded === 'object' ? rawLoaded : {};
    const loaded = {
      ...DEFAULT_SETTINGS,
      ...safeLoaded,
      wallpaper: safeLoaded.wallpaper || 'solid-black',
    };
    const migratedUsers: UserAccount[] =
      Array.isArray(loaded.users) && loaded.users.length > 0
        ? loaded.users
        : [
            {
              id: 'user-default',
              fullName: loaded.username || 'macworld',
              username: loaded.username || 'macworld',
              password: loaded.loginPassword || '',
              isAdmin: true,
              avatarColor: '#007aff',
              avatarStyle: 'sanddollar',
            },
          ];
    const validActiveId = migratedUsers.some((u) => u.id === loaded.activeUserId)
      ? (loaded.activeUserId as string)
      : migratedUsers[0].id;
    const validAppIds = new Set(APPS.map((a) => a.id));
    const loadedDock = Array.isArray(loaded.dockApps)
      ? loaded.dockApps.filter((id): id is AppId => validAppIds.has(id))
      : DEFAULT_DOCK_APPS;
    const normalizedDock: AppId[] = ['finder', ...Array.from(new Set(loadedDock)).filter((id) => id !== 'finder')];
    try {
      if (!localStorage.getItem('catalina_photoshop_dock_v1')) {
        localStorage.setItem('catalina_photoshop_dock_v1', '1');
        if (!normalizedDock.includes('photoshop')) {
          const gimpIdx = normalizedDock.indexOf('gimp');
          if (gimpIdx >= 0) normalizedDock.splice(gimpIdx + 1, 0, 'photoshop');
          else normalizedDock.push('photoshop');
        }
      }
      if (!localStorage.getItem('catalina_facetime_dock_v1')) {
        localStorage.setItem('catalina_facetime_dock_v1', '1');
        if (!normalizedDock.includes('facetime')) {
          const musicIdx = normalizedDock.indexOf('music');
          if (musicIdx >= 0) normalizedDock.splice(musicIdx + 1, 0, 'facetime');
          else normalizedDock.push('facetime');
        }
      }
      if (!localStorage.getItem('catalina_photos_dock_v1')) {
        localStorage.setItem('catalina_photos_dock_v1', '1');
        if (!normalizedDock.includes('photos')) {
          const ftIdx = normalizedDock.indexOf('facetime');
          if (ftIdx >= 0) normalizedDock.splice(ftIdx + 1, 0, 'photos');
          else normalizedDock.push('photos');
        }
      }
      if (!localStorage.getItem('catalina_audacity_dock_v1')) {
        localStorage.setItem('catalina_audacity_dock_v1', '1');
        if (!normalizedDock.includes('audacity')) {
          const phIdx = normalizedDock.indexOf('photos');
          if (phIdx >= 0) normalizedDock.splice(phIdx + 1, 0, 'audacity');
          else normalizedDock.push('audacity');
        }
      }
      if (!localStorage.getItem('catalina_kubeezcut_dock_v1')) {
        localStorage.setItem('catalina_kubeezcut_dock_v1', '1');
        if (!normalizedDock.includes('kubeezcut')) {
          const auIdx = normalizedDock.indexOf('audacity');
          if (auIdx >= 0) normalizedDock.splice(auIdx + 1, 0, 'kubeezcut');
          else normalizedDock.push('kubeezcut');
        }
      }
    } catch {
      // ignore storage availability errors
    }
    return {
      ...loaded,
      language: getLangSettingValue(normalizeLang(loaded.language)),
      users: migratedUsers,
      activeUserId: validActiveId,
      autoLogin: loaded.autoLogin !== false,
      dockApps: normalizedDock.slice(0, MAX_DOCK_APPS),
    };
  });
  const users: UserAccount[] =
    settings.users && settings.users.length > 0 ? settings.users : DEFAULT_USERS;
  const activeUserId: string = users.some((u) => u.id === settings.activeUserId)
    ? (settings.activeUserId as string)
    : users[0].id;
  const lang: LangCode = normalizeLang(settings.language);
  const t = I18N[lang];
  const [files, setFiles] = useState<FileItem[]>(() => {
    const rawFiles = loadState<unknown>('catalina_v3_files', INITIAL_FILES);
    const list = Array.isArray(rawFiles) ? (rawFiles as FileItem[]) : INITIAL_FILES;
    return list.filter((f) => f && f.id !== 'f-dl-1' && f.id !== 'f-pic-1');
  });
  const [androidActiveFiles, setAndroidActiveFiles] = useState<FileItem[]>([]);
  const allFiles = useMemo(() => {
    if (androidActiveFiles.length === 0) return files;
    const seen = new Set(files.map((f) => f.id));
    return [...files, ...androidActiveFiles.filter((f) => !seen.has(f.id))];
  }, [files, androidActiveFiles]);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(() => {
    const rawBookmarks = loadState<unknown>('catalina_v2_bookmarks', INITIAL_BOOKMARKS);
    return Array.isArray(rawBookmarks) ? (rawBookmarks as BookmarkItem[]) : INITIAL_BOOKMARKS;
  });
  const [notifications, setNotifications] = useState<NotificationItem[]>(INITIAL_NOTIFICATIONS);

  const [windows, setWindows] = useState<WindowState[]>([]);
  const [activeWinId, setActiveWinId] = useState<string | null>(null);
  const stableViewportRef = useRef<{ landH: number; portH: number }>({
    landH: typeof window !== 'undefined' ? window.innerHeight : STAGE_HEIGHT,
    portH: typeof window !== 'undefined' ? window.innerHeight : STAGE_HEIGHT,
  });
  const [stageScale, setStageScale] = useState<number>(() => {
    if (typeof window === 'undefined') return 1;
    const s = Math.min((window.innerWidth - 4) / STAGE_WIDTH, window.innerHeight / STAGE_HEIGHT);
    const safe = Math.max(0.15, s);
    setViewportScale(safe);
    return safe;
  });

  useEffect(() => {
    const resetViewportScroll = () => {
      if (window.scrollX !== 0 || window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }
      if (document.documentElement.scrollTop !== 0) {
        document.documentElement.scrollTop = 0;
      }
      if (document.body.scrollTop !== 0) {
        document.body.scrollTop = 0;
      }
    };

    const updateScale = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const isLandscape = vw >= vh;
      const storedH = isLandscape ? stableViewportRef.current.landH : stableViewportRef.current.portH;

      const ae = document.activeElement as HTMLElement | null;
      const isEditableFocused = Boolean(
        ae &&
          (ae.tagName === 'INPUT' ||
            ae.tagName === 'TEXTAREA' ||
            ae.tagName === 'SELECT' ||
            ae.isContentEditable)
      );
      const isCoarsePointer =
        typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

      let effectiveH = vh;
      if ((isAndroidApp() || isCoarsePointer) && isEditableFocused && storedH > vh && vh < storedH * 0.85) {
        effectiveH = storedH;
      } else {
        if (isLandscape) stableViewportRef.current.landH = vh;
        else stableViewportRef.current.portH = vh;
      }

      // Reserve 4px total for the crisp 2px left and right borders on all devices (phone, PC, TV)
      const s = Math.max(0.15, Math.min((vw - 4) / STAGE_WIDTH, effectiveH / STAGE_HEIGHT));
      setViewportScale(s);
      setStageScale(s);
      resetViewportScroll();
    };

    const onFocusIn = () => {
      resetViewportScroll();
      window.setTimeout(resetViewportScroll, 60);
      window.setTimeout(resetViewportScroll, 220);
    };

    updateScale();
    window.addEventListener('resize', updateScale);
    window.addEventListener('orientationchange', updateScale);
    window.addEventListener('scroll', resetViewportScroll, { passive: true });
    window.addEventListener('focusin', onFocusIn, true);
    return () => {
      window.removeEventListener('resize', updateScale);
      window.removeEventListener('orientationchange', updateScale);
      window.removeEventListener('scroll', resetViewportScroll);
      window.removeEventListener('focusin', onFocusIn, true);
    };
  }, []);
  const zCounter = useRef(20);
  const closeTimersRef = useRef<Map<string, number>>(new Map());
  const desktopIconTapRef = useRef<{ id: string; time: number; x: number; y: number } | null>(null);
  const bootTime = useRef(Date.now()).current;

  const [liveVideoUrl, setLiveVideoUrl] = useState<string | null>(null);
  const liveVideoUrlRef = useRef<string | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    let active = true;
    loadLiveWallpaperVideo().then((rec) => {
      if (!active || !rec?.blob) return;
      const url = URL.createObjectURL(rec.blob);
      if (liveVideoUrlRef.current) URL.revokeObjectURL(liveVideoUrlRef.current);
      liveVideoUrlRef.current = url;
      setLiveVideoUrl(url);
    });
    return () => {
      active = false;
      if (liveVideoUrlRef.current) {
        URL.revokeObjectURL(liveVideoUrlRef.current);
        liveVideoUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const timers = closeTimersRef.current;
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
    };
  }, []);

  const [bouncingAppId, setBouncingAppId] = useState<AppId | null>(null);
  const [spotlightOpen, setSpotlightOpen] = useState(false);
  const [launchpadOpen, setLaunchpadOpen] = useState(false);
  const [missionControlOpen, setMissionControlOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [siriOpen, setSiriOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [forceQuitOpen, setForceQuitOpen] = useState(false);
  const [disclaimerDismissed, setDisclaimerDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('webintosh_disclaimer_seen') === '1';
    } catch {
      return false;
    }
  });
  const [booting, setBooting] = useState(true);
  const [setupOpen, setSetupOpen] = useState(false);
  const [lockMode, setLockMode] = useState<'locked' | 'sleeping' | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [selectedDesktopIds, setSelectedDesktopIds] = useState<string[]>([]);
  const [fileClipboard, setFileClipboard] = useState<{ mode: 'copy' | 'cut'; ids: string[] } | null>(null);
  const [desktopRenamingId, setDesktopRenamingId] = useState<string | null>(null);
  const [desktopRenameVal, setDesktopRenameVal] = useState('');
  const [dragDesktopGroup, setDragDesktopGroup] = useState<{
    dx: number;
    dy: number;
    ids: string[];
    hoverFolderId: string | null;
  } | null>(null);
  const [dockDropPreview, setDockDropPreview] = useState<
    { type: 'app'; appId: AppId } | { type: 'downloads' } | { type: 'trash' } | null
  >(null);
  const [desktopDropState, setDesktopDropState] = useState<{
    active: boolean;
    hoverFolderId: string | null;
  }>({ active: false, hoverFolderId: null });
  const [copyJob, setCopyJob] = useState<CopyProgressState | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const copyCancelRef = useRef(false);
  const [vsCodeLiveDrafts, setVsCodeLiveDrafts] = useState<Record<string, string>>({});
  const [finderOpenReq, setFinderOpenReq] = useState<FinderOpenRequest | null>(null);
  const [unsavedClosePrompt, setUnsavedClosePrompt] = useState<UnsavedClosePromptState | null>(null);
  const windowsRef = useRef(windows);
  windowsRef.current = windows;
  const unsavedMapRef = useRef<Map<string, WindowUnsavedState>>(new Map());
  const unsavedHandlersRef = useRef<Map<string, (state: WindowUnsavedState) => void>>(new Map());
  const getUnsavedHandler = useCallback((winId: string) => {
    let fn = unsavedHandlersRef.current.get(winId);
    if (!fn) {
      fn = (state: WindowUnsavedState) => {
        if (state.dirty) unsavedMapRef.current.set(winId, state);
        else unsavedMapRef.current.delete(winId);
      };
      unsavedHandlersRef.current.set(winId, fn);
    }
    return fn;
  }, []);
  const [openWithState, setOpenWithState] = useState<{
    file: FileItem;
    reason: 'unsuitable' | 'choose';
    attemptedAppId?: AppId;
  } | null>(null);
  const [extAppDefaults, setExtAppDefaults] = useState<Record<string, AppId>>(() => {
    try {
      const raw = localStorage.getItem('webintosh_open_with_defaults');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    try {
      const serializableFiles = files.map((f) =>
        f.mediaUrl && f.mediaUrl.startsWith('blob:') ? { ...f, mediaUrl: undefined } : f
      );
      localStorage.setItem('catalina_v4_settings', JSON.stringify(settings));
      localStorage.setItem('catalina_v3_files', JSON.stringify(serializableFiles));
      localStorage.setItem('catalina_v2_bookmarks', JSON.stringify(bookmarks));
    } catch {
      // ignore storage quota overflow
    }
  }, [settings, files, bookmarks]);

  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');

    const accent = ACCENT_COLORS[settings.accent] || ACCENT_COLORS.blue;
    root.style.setProperty('--mac-accent', accent.hex);
    root.style.setProperty('--mac-accent-hover', accent.hover);
    root.style.setProperty('--mac-accent-soft', `${accent.hex}2b`);
  }, [settings.theme, settings.accent]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2400);
  }, []);

  const handleChangeLanguage = useCallback(
    (code: LangCode) => {
      setSettings((s) => ({ ...s, language: getLangSettingValue(code) }));
      showToast(I18N[code].languageChanged);
    },
    [showToast]
  );

  const handleAddUser = useCallback((newUser: Omit<UserAccount, 'id'>) => {
    const created: UserAccount = {
      ...newUser,
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    };
    setSettings((s) => ({
      ...s,
      users: [...(s.users && s.users.length > 0 ? s.users : DEFAULT_USERS), created],
    }));
  }, []);

  const handleUpdateUser = useCallback((id: string, patch: Partial<UserAccount>) => {
    setSettings((s) => {
      const list = s.users && s.users.length > 0 ? s.users : DEFAULT_USERS;
      const updated = list.map((u) => (u.id === id ? { ...u, ...patch } : u));
      const isActive = (s.activeUserId || list[0].id) === id;
      const active = updated.find((u) => u.id === id);
      return {
        ...s,
        users: updated,
        ...(isActive && active
          ? { username: active.username, loginPassword: active.password }
          : {}),
      };
    });
  }, []);

  const handleDeleteUser = useCallback((id: string) => {
    setSettings((s) => {
      const list = s.users && s.users.length > 0 ? s.users : DEFAULT_USERS;
      if (list.length <= 1) return s;
      const remaining = list.filter((u) => u.id !== id);
      const nextActive = remaining.find((u) => u.id === s.activeUserId) || remaining[0];
      return {
        ...s,
        users: remaining,
        activeUserId: nextActive.id,
        username: nextActive.username,
        loginPassword: nextActive.password,
      };
    });
  }, []);

  const handleSwitchUser = useCallback((id: string) => {
    setSettings((s) => {
      const list = s.users && s.users.length > 0 ? s.users : DEFAULT_USERS;
      const target = list.find((u) => u.id === id);
      if (!target) return s;
      return {
        ...s,
        activeUserId: target.id,
        username: target.username,
        loginPassword: target.password,
      };
    });
    setContextMenu(null);
    setSpotlightOpen(false);
    setLaunchpadOpen(false);
    setNotifOpen(false);
    setSiriOpen(false);
    setLockMode('locked');
  }, []);

  const handleResetSystem = useCallback(() => {
    try {
      [
        'catalina_v4_settings',
        'catalina_v3_files',
        'catalina_v2_bookmarks',
        'webintosh_reader_sig',
        'webintosh_reader_init',
        'webintosh_disclaimer_seen',
      ].forEach((k) => localStorage.removeItem(k));
    } catch {
      // ignore storage errors
    }
    setWindows([]);
    setActiveWinId(null);
    setContextMenu(null);
    setSpotlightOpen(false);
    setLaunchpadOpen(false);
    setNotifOpen(false);
    setSiriOpen(false);
    setAboutOpen(false);
    setForceQuitOpen(false);
    setMissionControlOpen(false);
    setDisclaimerDismissed(false);
    setSetupOpen(false);
    setLockMode(null);
    setFiles(INITIAL_FILES);
    setBookmarks(INITIAL_BOOKMARKS);
    setNotifications(INITIAL_NOTIFICATIONS);
    setSettings({
      ...DEFAULT_SETTINGS,
      users: DEFAULT_USERS,
      activeUserId: DEFAULT_USERS[0].id,
      setupComplete: false,
    });
    setBooting(true);
  }, []);

  const focusWindow = useCallback((id: string) => {
    zCounter.current += 1;
    const z = zCounter.current;
    setWindows((prev) => prev.map((w) => (w.id === id ? { ...w, zIndex: z, minimized: false } : w)));
    setActiveWinId(id);
  }, []);

  const openApp = useCallback((appId: AppId, payload?: Record<string, unknown>) => {
    if (appId === 'launchpad') {
      setLaunchpadOpen((v) => !v);
      return;
    }
    setLaunchpadOpen(false);
    setBouncingAppId(appId);
    window.setTimeout(() => setBouncingAppId((cur) => (cur === appId ? null : cur)), 720);

    const def = APPS.find((a) => a.id === appId);
    if (!def) return;

    setWindows((prev) => {
      const existing = prev.find((w) => w.appId === appId && !w.closing);
      if (existing) {
        zCounter.current += 1;
        setActiveWinId(existing.id);
        return prev.map((w) =>
          w.id === existing.id
            ? { ...w, minimized: false, zIndex: zCounter.current, payload: payload ?? w.payload }
            : w
        );
      }
      zCounter.current += 1;
      const vw = STAGE_WIDTH;
      const vh = STAGE_HEIGHT;
      const width = Math.min(def.defaultSize.width, vw - 40);
      const height = Math.min(def.defaultSize.height, vh - 120);
      const offset = (prev.filter((w) => !w.closing).length % 5) * 28;
      const win: WindowState = {
        id: `${appId}-${Date.now()}`,
        appId,
        title: def.name,
        x: Math.max(20, Math.round((vw - width) / 2) + offset - 40),
        y: Math.max(36, Math.round((vh - height - 50) / 2) + offset - 20),
        width,
        height,
        zIndex: zCounter.current,
        minimized: false,
        maximized: false,
        closing: false,
        payload,
      };
      setActiveWinId(win.id);
      return [...prev, win];
    });
  }, []);

  const closeWindow = useCallback(
    (id: string, force = false) => {
      if (closeTimersRef.current.has(id)) return;
      if (!force) {
        const target = windowsRef.current.find((w) => w.id === id);
        const unsaved = unsavedMapRef.current.get(id);
        if (target && !target.closing && unsaved?.dirty) {
          focusWindow(id);
          setUnsavedClosePrompt({
            winId: id,
            appId: target.appId,
            docName: unsaved.docName,
          });
          return;
        }
      }
      setWindows((prev) => {
        const target = prev.find((w) => w.id === id);
        if (!target || target.closing) return prev;
        const next = prev.map((w) => (w.id === id ? { ...w, closing: true } : w));
        if (activeWinId === id) {
          const top = next.reduce<WindowState | null>(
            (best, w) => (!w.minimized && !w.closing && (!best || w.zIndex > best.zIndex) ? w : best),
            null
          );
          setActiveWinId(top?.id || null);
        }
        return next;
      });
      const timer = window.setTimeout(() => {
        closeTimersRef.current.delete(id);
        unsavedMapRef.current.delete(id);
        unsavedHandlersRef.current.delete(id);
        setWindows((prev) => prev.filter((w) => w.id !== id));
      }, 220);
      closeTimersRef.current.set(id, timer);
    },
    [activeWinId, focusWindow]
  );

  const validDockAppIds = new Set(APPS.map((a) => a.id));
  const activeDockApps: AppId[] = (
    [
      'finder',
      ...Array.from(
        new Set(
          (settings.dockApps && settings.dockApps.length > 0 ? settings.dockApps : DEFAULT_DOCK_APPS).filter(
            (id): id is AppId => validDockAppIds.has(id)
          )
        )
      ).filter((id) => id !== 'finder'),
    ] as AppId[]
  ).slice(0, MAX_DOCK_APPS);

  const handleReorderDockApps = useCallback((nextDockApps: AppId[]) => {
    const valid = new Set(APPS.map((a) => a.id));
    const cleaned = nextDockApps.filter((id): id is AppId => valid.has(id));
    const normalized: AppId[] = (
      ['finder', ...Array.from(new Set(cleaned)).filter((id) => id !== 'finder')] as AppId[]
    ).slice(0, MAX_DOCK_APPS);
    setSettings((s) => ({ ...s, dockApps: normalized }));
  }, []);

  const handleAddToDock = useCallback(
    (appId: AppId, insertIndex?: number) => {
      if (appId === 'finder') return;
      const appName = getAppName(appId, lang);
      const curBase =
        settings.dockApps && settings.dockApps.length > 0 ? settings.dockApps : DEFAULT_DOCK_APPS;
      const curNorm: AppId[] = (
        ['finder', ...Array.from(new Set(curBase)).filter((id) => id !== 'finder')] as AppId[]
      ).slice(0, MAX_DOCK_APPS);
      const alreadyIn = curNorm.includes(appId);
      if (alreadyIn && insertIndex === undefined) {
        showToast(I18N[lang].alreadyInDockToast(appName));
        return;
      }
      if (!alreadyIn && curNorm.length >= MAX_DOCK_APPS) {
        showToast(I18N[lang].dockFullToast(MAX_DOCK_APPS));
        return;
      }
      setSettings((s) => {
        const base =
          s.dockApps && s.dockApps.length > 0 ? s.dockApps : DEFAULT_DOCK_APPS;
        const normalized: AppId[] = (
          ['finder', ...Array.from(new Set(base)).filter((id) => id !== 'finder')] as AppId[]
        ).slice(0, MAX_DOCK_APPS);
        if (!normalized.includes(appId) && normalized.length >= MAX_DOCK_APPS) {
          return s;
        }
        const without = normalized.filter((id) => id !== appId);
        const pos =
          insertIndex !== undefined
            ? Math.max(1, Math.min(without.length, insertIndex))
            : without.length;
        const next = [...without.slice(0, pos), appId, ...without.slice(pos)].slice(0, MAX_DOCK_APPS);
        return { ...s, dockApps: next };
      });
      if (!alreadyIn) showToast(I18N[lang].addedToDockToast(appName));
    },
    [lang, settings.dockApps, showToast]
  );

  const handleRemoveFromDock = useCallback(
    (appId: AppId) => {
      if (appId === 'finder') return;
      const appName = getAppName(appId, lang);
      setSettings((s) => {
        const base =
          s.dockApps && s.dockApps.length > 0 ? s.dockApps : DEFAULT_DOCK_APPS;
        const normalized: AppId[] = ['finder', ...Array.from(new Set(base)).filter((id) => id !== 'finder')];
        return {
          ...s,
          dockApps: normalized.filter((id) => id !== appId),
        };
      });
      showToast(I18N[lang].removedFromDockToast(appName));
    },
    [lang, showToast]
  );

  const minimizeWindow = useCallback(
    (id: string) => {
      setWindows((prev) => {
        const next = prev.map((w) => (w.id === id && !w.closing ? { ...w, minimized: true } : w));
        if (activeWinId === id) {
          const top = next.reduce<WindowState | null>(
            (best, w) => (!w.minimized && !w.closing && (!best || w.zIndex > best.zIndex) ? w : best),
            null
          );
          setActiveWinId(top?.id || null);
        }
        return next;
      });
    },
    [activeWinId]
  );

  const toggleMaximize = useCallback((id: string) => {
    setWindows((prev) =>
      prev.map((w) => {
        if (w.id !== id) return w;
        if (w.maximized) {
          return { ...w, maximized: false, ...(w.prevBounds || {}) };
        }
        return {
          ...w,
          maximized: true,
          prevBounds: { x: w.x, y: w.y, width: w.width, height: w.height },
        };
      })
    );
  }, []);

  const updateWindowBounds = useCallback(
    (id: string, bounds: { x?: number; y?: number; width?: number; height?: number }) => {
      setWindows((prev) => prev.map((w) => (w.id === id ? { ...w, ...bounds } : w)));
    },
    []
  );

  // Unified real filesystem operations (shared live between Finder & Terminal)
  const createFolder = useCallback(
    (parentId: string, name: string) => {
      const item: FileItem = {
        id: `folder-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        parentId,
        kind: 'folder',
        size: '--',
        modified: 'Just now',
      };
      setFiles((prev) => [item, ...prev]);
      playAlertSound('Pop', settings.volume / 100);
    },
    [settings.volume]
  );

  const createFile = useCallback((parentId: string, name: string, content = '') => {
    const bytes = new Blob([content]).size;
    const isCode = /\.(md|html|css|js|ts|tsx|json|py|sh)$/i.test(name);
    const item: FileItem = {
      id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      parentId,
      kind: isCode ? 'code' : 'text',
      size: formatSize(bytes),
      sizeBytes: bytes,
      modified: 'Just now',
      content,
    };
    setFiles((prev) => [item, ...prev]);
  }, []);

  const updateFile = useCallback((fileId: string, patch: Partial<FileItem>) => {
    if (fileId.startsWith('android:')) {
      setAndroidActiveFiles((prev) =>
        prev.map((f) => {
          if (f.id !== fileId) return f;
          const fb = getAndroidFileBridge();
          if (fb && f.androidPath) {
            try {
              if (patch.content !== undefined) {
                fb.writeFileText(f.androidPath, patch.content);
              }
              const dataUrl =
                typeof patch.imageSrc === 'string' && patch.imageSrc.startsWith('data:')
                  ? patch.imageSrc
                  : typeof patch.mediaUrl === 'string' && patch.mediaUrl.startsWith('data:')
                  ? patch.mediaUrl
                  : null;
              if (dataUrl) {
                const slash = f.androidPath.lastIndexOf('/');
                const dirPath = slash > 0 ? f.androidPath.slice(0, slash) : f.androidPath;
                const fileName = patch.name || f.name;
                fb.saveBase64File(dirPath, fileName, dataUrl);
              }
            } catch {
              // ignore android write failure
            }
          }
          return { ...f, ...patch };
        })
      );
      return;
    }
    setFiles((prev) => prev.map((f) => (f.id === fileId ? { ...f, ...patch } : f)));
  }, []);

  const makeUniqueCopyName = (baseName: string, existingNames: Set<string>, isFolder: boolean): string => {
    const splitName = (n: string) => {
      if (isFolder) return { stem: n, ext: '' };
      const dot = n.lastIndexOf('.');
      if (dot > 0) return { stem: n.slice(0, dot), ext: n.slice(dot) };
      return { stem: n, ext: '' };
    };
    if (!existingNames.has(baseName)) return baseName;
    const { stem, ext } = splitName(baseName);
    const first = `${stem} copy${ext}`;
    if (!existingNames.has(first)) return first;
    let n = 2;
    while (existingNames.has(`${stem} copy ${n}${ext}`)) n += 1;
    return `${stem} copy ${n}${ext}`;
  };

  const duplicateFile = useCallback((fileId: string) => {
    setFiles((prev) => {
      const target = prev.find((f) => f.id === fileId);
      if (!target) return prev;
      const existingNames = new Set(
        prev.filter((f) => f.parentId === target.parentId).map((f) => f.name)
      );
      const clones: FileItem[] = [];
      const cloneSubtree = (item: FileItem, destParent: string, isRoot: boolean) => {
        const nextName = isRoot
          ? makeUniqueCopyName(item.name, existingNames, item.kind === 'folder')
          : item.name;
        if (isRoot) existingNames.add(nextName);
        const newId = `${item.kind === 'folder' ? 'folder' : 'file'}-${Date.now()}-${Math.random()
          .toString(36)
          .slice(2, 7)}`;
        clones.push({
          ...item,
          id: newId,
          name: nextName,
          parentId: destParent,
          originalParentId: undefined,
          desktopPos: undefined,
          modified: 'Just now',
        });
        if (item.kind === 'folder') {
          prev
            .filter((child) => child.parentId === item.id)
            .forEach((child) => cloneSubtree(child, newId, false));
        }
      };
      cloneSubtree(target, target.parentId, true);
      return [...clones, ...prev];
    });
  }, []);

  const copyFileToFolder = useCallback(
    (fileId: string, targetFolderId: string) => {
      const mappedTarget = targetFolderId === 'icloud' ? 'documents' : targetFolderId;
      if (['recents', 'applications', 'macintosh', 'trash'].includes(mappedTarget)) return;
      let copied = false;
      setFiles((prev) => {
        const source = prev.find((f) => f.id === fileId);
        if (!source) return prev;
        // Guard against copying a folder into itself or one of its own descendants
        if (source.kind === 'folder') {
          let cursor: string | undefined = mappedTarget;
          const seen = new Set<string>();
          while (cursor && !seen.has(cursor)) {
            if (cursor === fileId) return prev;
            seen.add(cursor);
            cursor = prev.find((x) => x.id === cursor)?.parentId;
          }
        }
        const existingNames = new Set(
          prev.filter((f) => f.parentId === mappedTarget).map((f) => f.name)
        );
        const clones: FileItem[] = [];
        const cloneSubtree = (item: FileItem, destParent: string, isRoot: boolean) => {
          const nextName = isRoot
            ? makeUniqueCopyName(item.name, existingNames, item.kind === 'folder')
            : item.name;
          if (isRoot) existingNames.add(nextName);
          const newId = `${item.kind === 'folder' ? 'folder' : 'file'}-${Date.now()}-${Math.random()
            .toString(36)
            .slice(2, 7)}`;
          clones.push({
            ...item,
            id: newId,
            name: nextName,
            parentId: destParent,
            originalParentId: undefined,
            desktopPos: undefined,
            modified: 'Just now',
          });
          if (item.kind === 'folder') {
            prev
              .filter((child) => child.parentId === item.id)
              .forEach((child) => cloneSubtree(child, newId, false));
          }
        };
        cloneSubtree(source, mappedTarget, true);
        copied = clones.length > 0;
        return [...clones, ...prev];
      });
      if (copied) {
        playAlertSound('Pop', settings.volume / 100);
      }
    },
    [settings.volume]
  );

  const readFileAsItem = useCallback(
    (parentId: string, file: File, desktopPos?: { x: number; y: number }): Promise<FileItem> => {
      const isImage = file.type.startsWith('image/') || isImageFile({ name: file.name, kind: 'text' });
      const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
      const isVideo = isVideoFile({ name: file.name, kind: 'text', mimeType: file.type });
      const isAudio = isAudioFile({ name: file.name, kind: 'text', mimeType: file.type });
      const isOffice = /\.(docx?|xlsx?|pptx?|odt|ods|odp)$/i.test(file.name);
      const isCode = isVSCodeFile({ name: file.name, kind: 'code', mimeType: file.type });
      const isTextLike =
        !isOffice &&
        !isImage &&
        !isPdf &&
        !isVideo &&
        !isAudio &&
        (isCode || isKnownTextLikeMime(file.type) || /\.rtf$/i.test(file.name));

      const baseId = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      if (isVideo || isAudio) {
        const blobUrl = URL.createObjectURL(file);
        return Promise.resolve({
          id: baseId,
          name: file.name,
          parentId,
          kind: isVideo ? 'video' : 'audio',
          size: formatSize(file.size),
          sizeBytes: file.size,
          mimeType: file.type || (isVideo ? 'video/mp4' : 'audio/mpeg'),
          modified: 'Just now',
          mediaUrl: blobUrl,
          desktopPos,
        });
      }

      if (isImage || isPdf) {
        return new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => {
            const result = typeof reader.result === 'string' ? reader.result : '';
            resolve({
              id: baseId,
              name: file.name,
              parentId,
              kind: isPdf ? 'pdf' : 'image',
              size: formatSize(file.size),
              sizeBytes: file.size,
              mimeType: file.type || (isPdf ? 'application/pdf' : 'image/png'),
              modified: 'Just now',
              imageSrc: isImage ? result : undefined,
              pdfDataUrl: isPdf ? result : undefined,
              desktopPos,
            });
          };
          reader.onerror = () => {
            resolve({
              id: baseId,
              name: file.name,
              parentId,
              kind: isPdf ? 'pdf' : 'image',
              size: formatSize(file.size),
              sizeBytes: file.size,
              mimeType: file.type,
              modified: 'Just now',
              mediaUrl: URL.createObjectURL(file),
              desktopPos,
            });
          };
          reader.readAsDataURL(file);
        });
      }

      if (isTextLike) {
        return new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => {
            resolve({
              id: baseId,
              name: file.name,
              parentId,
              kind: isCode ? 'code' : 'text',
              size: formatSize(file.size),
              sizeBytes: file.size,
              mimeType: file.type || 'text/plain',
              modified: 'Just now',
              content: typeof reader.result === 'string' ? reader.result : '',
              desktopPos,
            });
          };
          reader.onerror = () => {
            resolve({
              id: baseId,
              name: file.name,
              parentId,
              kind: 'other',
              size: formatSize(file.size),
              sizeBytes: file.size,
              mimeType: file.type || 'application/octet-stream',
              modified: 'Just now',
              mediaUrl: URL.createObjectURL(file),
              desktopPos,
            });
          };
          reader.readAsText(file);
        });
      }

      // Binary, office archive, or unrecognized filetype: preserve download URL cleanly
      const kind = isOffice ? 'text' : 'other';
      return Promise.resolve({
        id: baseId,
        name: file.name,
        parentId,
        kind,
        size: formatSize(file.size),
        sizeBytes: file.size,
        mimeType: file.type || 'application/octet-stream',
        modified: 'Just now',
        mediaUrl: URL.createObjectURL(file),
        desktopPos,
      });
    },
    []
  );

  const resolveDefaultApp = useCallback(
    (file: FileItem): AppId | null => {
      const ext = getFileExtension(file.name);
      if (ext && extAppDefaults[ext]) return extAppDefaults[ext];
      return getDefaultAppForFile(file);
    },
    [extAppDefaults]
  );

  const cancelCopyJob = useCallback(() => {
    copyCancelRef.current = true;
    if (copyTimerRef.current !== null) {
      window.clearInterval(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setCopyJob(null);
  }, []);

  const copyExternalFiles = useCallback(
    async (
      targetParentId: string,
      incomingPayload: ExternalDropSnapshot | File[],
      opts?: { desktopPos?: { x: number; y: number }; launchAppId?: AppId }
    ) => {
      const nodes = await resolveExternalDropNodes(incomingPayload);
      if (!nodes.length) return;
      if (copyTimerRef.current !== null) {
        window.clearInterval(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      copyCancelRef.current = false;

      const topLevelNames = Array.from(
        new Set(nodes.map((n) => n.relativePath.split('/')[0]).filter(Boolean))
      );
      const totalBytes = nodes.reduce(
        (sum, n) => sum + Math.max(n.isDirectory ? 256 : 1, n.file?.size ?? 0),
        0
      );
      const jobId = `copy-${Date.now()}`;
      setCopyJob({
        id: jobId,
        targetFolderId: targetParentId,
        fileNames: topLevelNames.length ? topLevelNames : ['Files'],
        copiedBytes: 0,
        totalBytes,
        progress: 6,
        preparing: true,
      });

      const buildItemsPromise = (async () => {
        const sorted = [...nodes].sort((a, b) => {
          const depthA = a.relativePath.split('/').length;
          const depthB = b.relativePath.split('/').length;
          if (depthA !== depthB) return depthA - depthB;
          if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
          return a.relativePath.localeCompare(b.relativePath);
        });

        const folderIdMap = new Map<string, string>([['', targetParentId]]);
        const created: FileItem[] = [];
        let topIdx = 0;

        for (const node of sorted) {
          const parts = node.relativePath.split('/').filter(Boolean);
          const name = parts[parts.length - 1] || node.file?.name || 'Untitled';
          const parentPath = parts.slice(0, -1).join('/');
          const parentId = folderIdMap.get(parentPath) || targetParentId;
          const isTopLevel = parts.length <= 1;
          const pos =
            isTopLevel && targetParentId === 'desktop' && opts?.desktopPos
              ? {
                  x: Math.max(12, Math.min(STAGE_WIDTH - 104, Math.round(opts.desktopPos.x + topIdx * 24))),
                  y: Math.max(12, Math.min(STAGE_HEIGHT - 170, Math.round(opts.desktopPos.y + topIdx * 24))),
                }
              : undefined;
          if (isTopLevel) topIdx += 1;

          if (node.isDirectory) {
            const folderId = `dir-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
            folderIdMap.set(node.relativePath, folderId);
            created.push({
              id: folderId,
              name,
              parentId,
              kind: 'folder',
              size: '--',
              modified: 'Just now',
              desktopPos: pos,
            });
          } else if (node.file) {
            const item = await readFileAsItem(parentId, node.file, pos);
            created.push(item);
          }
        }
        return created;
      })();

      const durationMs = Math.min(1800, Math.max(900, 750 + nodes.length * 70));
      const startTime = performance.now();

      await new Promise<void>((resolve) => {
        copyTimerRef.current = window.setInterval(() => {
          if (copyCancelRef.current) {
            if (copyTimerRef.current !== null) window.clearInterval(copyTimerRef.current);
            copyTimerRef.current = null;
            resolve();
            return;
          }
          const elapsed = performance.now() - startTime;
          const tNorm = Math.min(1, elapsed / durationMs);
          const eased = 1 - Math.pow(1 - tNorm, 2.2);
          const pct = Math.round(eased * 100);
          setCopyJob((cur) =>
            cur && cur.id === jobId
              ? {
                  ...cur,
                  preparing: elapsed < 160,
                  progress: pct,
                  copiedBytes: Math.round(totalBytes * eased),
                }
              : cur
          );
          if (tNorm >= 1) {
            if (copyTimerRef.current !== null) window.clearInterval(copyTimerRef.current);
            copyTimerRef.current = null;
            resolve();
          }
        }, 45);
      });

      if (copyCancelRef.current) return;
      const createdItems = await buildItemsPromise;
      if (copyCancelRef.current) return;

      setCopyJob(null);
      setFiles((prev) => [...createdItems, ...prev]);
      if (targetParentId === 'desktop') {
        setSettings((s) => (s.showDesktopIcons ? s : { ...s, showDesktopIcons: true }));
      }
      playAlertSound('Pop', settings.volume / 100);

      if (opts?.launchAppId && createdItems.length > 0) {
        const launchId = opts.launchAppId;
        if (launchId === 'finder') {
          const firstDir = createdItems.find((i) => i.kind === 'folder');
          openApp('finder', { folder: firstDir ? firstDir.id : targetParentId });
          return;
        }
        if (launchId === 'safari') {
          const entryHtml =
            createdItems.find((i) => i.name.toLowerCase() === 'index.html') ||
            createdItems.find((i) => /\.html?$/i.test(i.name));
          if (entryHtml) {
            openApp('safari', { fileId: entryHtml.id, seq: Date.now() });
            return;
          }
        }
        if (launchId === 'vscode') {
          const codeTarget =
            createdItems.find((i) => i.name.toLowerCase() === 'index.html') ||
            createdItems.find((i) => i.kind !== 'folder' && doesAppSupportFile('vscode', i));
          if (codeTarget) {
            openApp('vscode', { fileId: codeTarget.id, seq: Date.now() });
            return;
          }
        }
        const supported = createdItems.filter((item) => doesAppSupportFile(launchId, item));
        const unsupported = createdItems.find(
          (item) => item.kind !== 'folder' && !doesAppSupportFile(launchId, item)
        );
        supported.forEach((item) => {
          openApp(launchId, { fileId: item.id, seq: Date.now() });
        });
        if (supported.length === 0 && (unsupported || createdItems[0])) {
          setOpenWithState({
            file: unsupported || createdItems[0],
            reason: 'unsuitable',
            attemptedAppId: launchId,
          });
        }
        return;
      }

      const hasDirectories = nodes.some((n) => n.isDirectory);
      if (!hasDirectories) {
        const firstUnsuitable = createdItems.find(
          (item) => item.kind !== 'folder' && !resolveDefaultApp(item)
        );
        if (firstUnsuitable) {
          setOpenWithState({ file: firstUnsuitable, reason: 'unsuitable' });
        }
      }
    },
    [openApp, readFileAsItem, resolveDefaultApp, settings.volume]
  );

  const copyFilesToFolder = useCallback(
    async (targetFolderId: string, fileIds: string[]) => {
      const sourceItems = files.filter((f) => fileIds.includes(f.id));
      if (!sourceItems.length) return;
      if (copyTimerRef.current !== null) {
        window.clearInterval(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      copyCancelRef.current = false;

      const totalBytes = sourceItems.reduce((sum, f) => sum + Math.max(1024, f.sizeBytes || 2048), 0);
      const jobId = `copy-internal-${Date.now()}`;
      setCopyJob({
        id: jobId,
        targetFolderId,
        fileNames: sourceItems.map((f) => f.name),
        copiedBytes: 0,
        totalBytes,
        progress: 8,
        preparing: true,
      });

      const durationMs = Math.min(1300, Math.max(650, 520 + sourceItems.length * 120));
      const startTime = performance.now();

      await new Promise<void>((resolve) => {
        copyTimerRef.current = window.setInterval(() => {
          if (copyCancelRef.current) {
            if (copyTimerRef.current !== null) window.clearInterval(copyTimerRef.current);
            copyTimerRef.current = null;
            resolve();
            return;
          }
          const elapsed = performance.now() - startTime;
          const tNorm = Math.min(1, elapsed / durationMs);
          const eased = 1 - Math.pow(1 - tNorm, 2.2);
          setCopyJob((cur) =>
            cur && cur.id === jobId
              ? {
                  ...cur,
                  preparing: elapsed < 120,
                  progress: Math.round(eased * 100),
                  copiedBytes: Math.round(totalBytes * eased),
                }
              : cur
          );
          if (tNorm >= 1) {
            if (copyTimerRef.current !== null) window.clearInterval(copyTimerRef.current);
            copyTimerRef.current = null;
            resolve();
          }
        }, 45);
      });

      if (copyCancelRef.current) return;
      setCopyJob(null);

      setFiles((prev) => {
        const existingNames = new Set(
          prev.filter((f) => f.parentId === targetFolderId).map((f) => f.name)
        );
        const clones: FileItem[] = [];
        const cloneSubtree = (item: FileItem, destParent: string, isRoot: boolean) => {
          let nextName = item.name;
          if (isRoot && existingNames.has(nextName)) {
            nextName = nextName.includes('.')
              ? nextName.replace(/(\.[^.]+)$/, ' copy$1')
              : `${nextName} copy`;
          }
          if (isRoot) existingNames.add(nextName);
          const newId = `copy-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
          clones.push({
            ...item,
            id: newId,
            name: nextName,
            parentId: destParent,
            originalParentId: undefined,
            desktopPos: undefined,
            modified: 'Just now',
          });
          if (item.kind === 'folder') {
            prev
              .filter((child) => child.parentId === item.id)
              .forEach((child) => cloneSubtree(child, newId, false));
          }
        };
        sourceItems.forEach((item) => cloneSubtree(item, targetFolderId, true));
        return [...clones, ...prev];
      });
      playAlertSound('Pop', settings.volume / 100);
    },
    [files, settings.volume]
  );

  const openFilesWithDockApp = useCallback(
    (appId: AppId, fileIds: string[]) => {
      const targetFiles = files.filter((f) => fileIds.includes(f.id));
      if (!targetFiles.length) return;
      if (appId === 'finder') {
        const first = targetFiles[0];
        openApp('finder', { folder: first.kind === 'folder' ? first.id : first.parentId || 'desktop' });
        return;
      }
      if (appId === 'safari') {
        const folderItem = targetFiles.find((f) => f.kind === 'folder');
        if (folderItem) {
          const entryHtml =
            files.find((c) => c.parentId === folderItem.id && c.name.toLowerCase() === 'index.html') ||
            files.find((c) => c.parentId === folderItem.id && /\.html?$/i.test(c.name));
          if (entryHtml) {
            openApp('safari', { fileId: entryHtml.id, seq: Date.now() });
            return;
          }
        }
      }
      if (appId === 'vscode') {
        const folderItem = targetFiles.find((f) => f.kind === 'folder');
        if (folderItem) {
          const entryCode =
            files.find((c) => c.parentId === folderItem.id && c.name.toLowerCase() === 'index.html') ||
            files.find((c) => c.parentId === folderItem.id && doesAppSupportFile('vscode', c));
          if (entryCode) {
            openApp('vscode', { fileId: entryCode.id, seq: Date.now() });
            return;
          }
        }
      }
      const supported = targetFiles.filter((f) => doesAppSupportFile(appId, f));
      const unsupported = targetFiles.find((f) => !doesAppSupportFile(appId, f));
      supported.forEach((f) => {
        openApp(appId, { fileId: f.id, seq: Date.now() });
      });
      if (unsupported) {
        setOpenWithState({
          file: unsupported,
          reason: 'unsuitable',
          attemptedAppId: appId,
        });
      }
    },
    [files, openApp]
  );

  const uploadFile = useCallback(
    (parentId: string, file: File) => {
      void copyExternalFiles(parentId, [file]);
    },
    [copyExternalFiles]
  );

  const mirrorDataUrlToAndroid = useCallback(
    (parentId: string, name: string, dataUrl: string) => {
      if (!dataUrl || !dataUrl.startsWith('data:')) return;
      const fb = getAndroidFileBridge();
      if (!fb) return;
      try {
        if (!fb.hasStorageAccess()) return;
        const roots = JSON.parse(fb.getRootsJson()) as Record<string, string>;
        const targetDir =
          parentId.startsWith('/')
            ? parentId
            : roots[parentId] || roots.downloads || roots.documents;
        if (targetDir) {
          fb.saveBase64File(targetDir, name, dataUrl);
        }
      } catch {
        // ignore Android FS mirror error
      }
    },
    []
  );

  const savePdfFile = useCallback(
    (parentId: string, name: string, dataUrl: string, sizeBytes: number) => {
      mirrorDataUrlToAndroid(parentId, name, dataUrl);
      setFiles((prev) => {
        const existing = prev.find((f) => f.parentId === parentId && f.name === name);
        if (existing) {
          return prev.map((f) =>
            f.id === existing.id
              ? { ...f, pdfDataUrl: dataUrl, size: formatSize(sizeBytes), sizeBytes, modified: 'Just now' }
              : f
          );
        }
        return [
          {
            id: `pdf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name,
            parentId,
            kind: 'pdf',
            size: formatSize(sizeBytes),
            sizeBytes,
            mimeType: 'application/pdf',
            modified: 'Just now',
            pdfDataUrl: dataUrl,
          },
          ...prev,
        ];
      });
    },
    [mirrorDataUrlToAndroid]
  );

  const saveAudioFile = useCallback(
    (parentId: string, name: string, dataUrl: string, sizeBytes: number) => {
      mirrorDataUrlToAndroid(parentId, name, dataUrl);
      setFiles((prev) => {
        const existing = prev.find((f) => f.parentId === parentId && f.name === name);
        if (existing) {
          return prev.map((f) =>
            f.id === existing.id
              ? { ...f, mediaUrl: dataUrl, size: formatSize(sizeBytes), sizeBytes, modified: 'Just now' }
              : f
          );
        }
        return [
          {
            id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name,
            parentId,
            kind: 'audio',
            size: formatSize(sizeBytes),
            sizeBytes,
            mimeType: 'audio/wav',
            modified: 'Just now',
            mediaUrl: dataUrl,
          },
          ...prev,
        ];
      });
    },
    [mirrorDataUrlToAndroid]
  );

  const saveImageFile = useCallback(
    (
      parentId: string,
      name: string,
      dataUrl: string,
      sizeBytes: number,
      mimeType = 'image/png',
      isPsd = false
    ) => {
      mirrorDataUrlToAndroid(parentId, name, dataUrl);
      setFiles((prev) => {
        const existing = prev.find((f) => f.parentId === parentId && f.name === name);
        if (existing) {
          return prev.map((f) =>
            f.id === existing.id
              ? {
                  ...f,
                  imageSrc: isPsd ? existing.imageSrc : dataUrl,
                  mediaUrl: isPsd ? dataUrl : existing.mediaUrl,
                  mimeType,
                  size: formatSize(sizeBytes),
                  sizeBytes,
                  modified: 'Just now',
                }
              : f
          );
        }
        return [
          {
            id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name,
            parentId,
            kind: isPsd ? 'other' : 'image',
            size: formatSize(sizeBytes),
            sizeBytes,
            mimeType,
            modified: 'Just now',
            imageSrc: isPsd ? undefined : dataUrl,
            mediaUrl: isPsd ? dataUrl : undefined,
          },
          ...prev,
        ];
      });
    },
    [mirrorDataUrlToAndroid]
  );

  const saveOfficeFile = useCallback(
    (
      parentId: string,
      name: string,
      dataUrl: string,
      sizeBytes: number,
      mimeType: string
    ): string => {
      mirrorDataUrlToAndroid(parentId, name, dataUrl);
      const existing = files.find((f) => f.parentId === parentId && f.name === name);
      if (existing) {
        setFiles((prev) =>
          prev.map((f) =>
            f.id === existing.id
              ? {
                  ...f,
                  mediaUrl: dataUrl,
                  mimeType,
                  size: formatSize(sizeBytes),
                  sizeBytes,
                  modified: 'Just now',
                  content: undefined,
                }
              : f
          )
        );
        return existing.id;
      }
      const newId = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setFiles((prev) => [
        {
          id: newId,
          name,
          parentId,
          kind: 'other',
          size: formatSize(sizeBytes),
          sizeBytes,
          mimeType,
          modified: 'Just now',
          mediaUrl: dataUrl,
        },
        ...prev,
      ]);
      return newId;
    },
    [files, mirrorDataUrlToAndroid]
  );

  const moveFile = useCallback(
    (fileId: string, targetFolderId: string) => {
      if (fileId === targetFolderId) return;
      if (targetFolderId === 'trash') {
        setFiles((prev) =>
          prev.map((f) => (f.id === fileId ? { ...f, originalParentId: f.parentId, parentId: 'trash' } : f))
        );
        playAlertSound('Tink', settings.volume / 100);
        return;
      }
      setFiles((prev) => {
        const moving = prev.find((f) => f.id === fileId);
        if (!moving || moving.parentId === targetFolderId) return prev;
        // Guard against dropping a folder inside itself or one of its own descendants
        if (moving.kind === 'folder') {
          let cursor: string | undefined = targetFolderId;
          const seen = new Set<string>();
          while (cursor && !seen.has(cursor)) {
            if (cursor === fileId) return prev;
            seen.add(cursor);
            cursor = prev.find((x) => x.id === cursor)?.parentId;
          }
        }
        return prev.map((f) =>
          f.id === fileId
            ? {
                ...f,
                parentId: targetFolderId,
                modified: 'Just now',
                desktopPos: targetFolderId === 'desktop' ? f.desktopPos : undefined,
              }
            : f
        );
      });
      playAlertSound('Pop', settings.volume / 100);
    },
    [settings.volume]
  );

  const moveToTrash = useCallback(
    (fileId: string) => {
      setFiles((prev) =>
        prev.map((f) => (f.id === fileId ? { ...f, originalParentId: f.parentId, parentId: 'trash' } : f))
      );
      playAlertSound('Tink', settings.volume / 100);
    },
    [settings.volume]
  );

  const restoreFromTrash = useCallback((fileId: string) => {
    setFiles((prev) =>
      prev.map((f) =>
        f.id === fileId
          ? { ...f, parentId: f.originalParentId || 'documents', originalParentId: undefined }
          : f
      )
    );
  }, []);

  const emptyTrash = useCallback(() => {
    setFiles((prev) => prev.filter((f) => f.parentId !== 'trash'));
    playAlertSound('Purr', settings.volume / 100);
    showToast(t.trashEmptiedToast);
  }, [settings.volume, showToast, t.trashEmptiedToast]);

  const prepareAndroidFile = useCallback((file: FileItem): FileItem => {
    const androidPath = file.androidPath;
    if (!androidPath) return file;
    let next = file;
    const fb = getAndroidFileBridge();
    if (
      fb &&
      next.content === undefined &&
      (next.kind === 'text' || next.kind === 'code' || /\.svg$/i.test(next.name)) &&
      (next.sizeBytes ?? 0) <= 1_500_000
    ) {
      try {
        const text = fb.readFileText(androidPath);
        next = { ...next, content: text };
      } catch {
        // ignore read error
      }
    }
    setAndroidActiveFiles((prev) => [next, ...prev.filter((x) => x.id !== next.id)].slice(0, 48));
    return next;
  }, []);

  const handleOpenFile = useCallback(
    (file: FileItem) => {
      if (file.kind === 'folder') {
        openApp('finder', { folder: file.id });
        return;
      }
      const prepared = prepareAndroidFile(file);
      const target = resolveDefaultApp(prepared);
      if (target) {
        openApp(target, { fileId: prepared.id, seq: Date.now() });
      } else {
        setOpenWithState({ file: prepared, reason: 'unsuitable' });
      }
    },
    [openApp, prepareAndroidFile, resolveDefaultApp]
  );

  const activeWin = windows.find((w) => w.id === activeWinId && !w.minimized && !w.closing) || null;
  const activeAppId: AppId = activeWin ? activeWin.appId : 'finder';
  const activeAppName = getAppName(activeAppId, lang);

  const trashCount = files.filter((f) => f.parentId === 'trash').length;
  const downloads = files.filter((f) => f.parentId === 'downloads');
  const desktopFiles = files.filter((f) => f.parentId === 'desktop');

  const beginDesktopMarquee = (
    startClientX: number,
    startClientY: number,
    addMode: boolean,
    touchId?: number
  ) => {
    if (touchId === undefined) {
      setContextMenu(null);
      setActiveWinId(null);
    }
    const baseSelection = addMode ? [...selectedDesktopIds] : [];
    if (touchId === undefined && !addMode) setSelectedDesktopIds([]);
    const startPt = clientToStage(startClientX, startClientY);
    if (touchId === undefined) {
      setMarquee({ x1: startPt.x, y1: startPt.y, x2: startPt.x, y2: startPt.y });
    }

    const computeMarqueeSelection = (x1: number, y1: number, x2: number, y2: number) => {
      const mLeft = Math.min(x1, x2);
      const mRight = Math.max(x1, x2);
      const mTop = Math.min(y1, y2);
      const mBottom = Math.max(y1, y2);
      if (mRight - mLeft < 3 && mBottom - mTop < 3) {
        return addMode ? baseSelection : [];
      }
      const hits = new Set<string>();
      const nodes = document.querySelectorAll<HTMLElement>('[data-desktop-icon-id]');
      nodes.forEach((node) => {
        const fid = node.dataset.desktopIconId;
        if (!fid) return;
        const r = rectToStage(node.getBoundingClientRect());
        if (r.left < mRight && r.right > mLeft && r.top < mBottom && r.bottom > mTop) {
          hits.add(fid);
        }
      });
      if (!addMode) return Array.from(hits);
      const next = new Set(baseSelection);
      hits.forEach((id) => {
        if (next.has(id)) next.delete(id);
        else next.add(id);
      });
      return Array.from(next);
    };

    const applyMove = (cx: number, cy: number) => {
      const pt = clientToStage(cx, cy);
      const clampedX = Math.max(0, Math.min(STAGE_WIDTH, pt.x));
      const clampedY = Math.max(23, Math.min(STAGE_HEIGHT, pt.y));
      setMarquee({ x1: startPt.x, y1: startPt.y, x2: clampedX, y2: clampedY });
      setSelectedDesktopIds(computeMarqueeSelection(startPt.x, startPt.y, clampedX, clampedY));
    };

    const applyEnd = (cx: number, cy: number) => {
      const pt = clientToStage(cx, cy);
      const clampedX = Math.max(0, Math.min(STAGE_WIDTH, pt.x));
      const clampedY = Math.max(23, Math.min(STAGE_HEIGHT, pt.y));
      setSelectedDesktopIds(computeMarqueeSelection(startPt.x, startPt.y, clampedX, clampedY));
      setMarquee(null);
    };

    if (touchId !== undefined) {
      let lastX = startClientX;
      let lastY = startClientY;
      let activeDrag = false;
      const cleanupTouch = () => {
        window.removeEventListener('touchmove', onTouchMove);
        window.removeEventListener('touchend', onTouchEnd);
        window.removeEventListener('touchcancel', onTouchEnd);
        window.removeEventListener('contextmenu', onContextTriggered, true);
      };
      const onContextTriggered = () => {
        cleanupTouch();
        setMarquee(null);
      };
      const onTouchMove = (ev: TouchEvent) => {
        const t = Array.from(ev.touches).find((item) => item.identifier === touchId);
        if (!t) return;
        lastX = t.clientX;
        lastY = t.clientY;
        if (!activeDrag) {
          if (Math.hypot(lastX - startClientX, lastY - startClientY) < 7) return;
          activeDrag = true;
          setContextMenu(null);
          setActiveWinId(null);
          if (!addMode) setSelectedDesktopIds([]);
        }
        ev.preventDefault();
        applyMove(lastX, lastY);
      };
      const onTouchEnd = () => {
        cleanupTouch();
        if (activeDrag) {
          applyEnd(lastX, lastY);
        } else {
          setContextMenu(null);
          setActiveWinId(null);
          if (!addMode) setSelectedDesktopIds([]);
          setMarquee(null);
        }
      };
      window.addEventListener('touchmove', onTouchMove, { passive: false });
      window.addEventListener('touchend', onTouchEnd);
      window.addEventListener('touchcancel', onTouchEnd);
      window.addEventListener('contextmenu', onContextTriggered, true);
      return;
    }

    const onMove = (ev: MouseEvent) => applyMove(ev.clientX, ev.clientY);
    const onUp = (ev: MouseEvent) => {
      applyEnd(ev.clientX, ev.clientY);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleDesktopMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('.desktop-icon, .mac-window-frame')) return;
    beginDesktopMarquee(e.clientX, e.clientY, e.shiftKey || e.metaKey || e.ctrlKey);
  };

  const handleDesktopTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    if ((e.target as HTMLElement).closest('.desktop-icon, .mac-window-frame, .mac-dock, .mac-menubar, .downloads-stack-popover, [role="dialog"]')) {
      return;
    }
    const t = e.touches[0];
    beginDesktopMarquee(t.clientX, t.clientY, false, t.identifier);
  };

  const getMoveTargetFoldersFor = useCallback(
    (excludeIds: string[]) => {
      const blocked = new Set<string>(excludeIds);
      let changed = true;
      while (changed) {
        changed = false;
        for (const f of files) {
          if (f.kind === 'folder' && blocked.has(f.parentId) && !blocked.has(f.id)) {
            blocked.add(f.id);
            changed = true;
          }
        }
      }
      const roots = ['desktop', 'documents', 'downloads', 'pictures', 'music'].map((id) => ({
        id,
        label: getFolderLabel(id, lang, id),
      }));
      const custom = files
        .filter((f) => f.kind === 'folder' && f.parentId !== 'trash' && !blocked.has(f.id))
        .map((f) => ({ id: f.id, label: f.name }));
      return [...roots, ...custom];
    },
    [files, lang]
  );

  const commitDesktopRename = useCallback(() => {
    if (desktopRenamingId && desktopRenameVal.trim()) {
      updateFile(desktopRenamingId, { name: desktopRenameVal.trim(), modified: 'Just now' });
    }
    setDesktopRenamingId(null);
  }, [desktopRenamingId, desktopRenameVal, updateFile]);

  const handleDesktopContextMenu = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('.mac-window-frame, .desktop-icon, .mac-dock, .mac-menubar, .downloads-stack-popover')) {
      return;
    }
    e.preventDefault();
    const pt = clientToStage(e.clientX, e.clientY);
    const clipCount = fileClipboard?.ids.length || 0;
    setContextMenu({
      x: pt.x,
      y: pt.y,
      items: [
        {
          label: t.newFolder,
          action: () => {
            createFolder('desktop', 'Untitled Folder');
            setSettings((s) => ({ ...s, showDesktopIcons: true }));
          },
        },
        ...(clipCount > 0 && fileClipboard
          ? [
              {
                label:
                  fileClipboard.mode === 'cut'
                    ? clipCount === 1
                      ? lang === 'ja'
                        ? '項目をここに移動'
                        : 'Move Item Here'
                      : lang === 'ja'
                      ? `${clipCount}個の項目をここに移動`
                      : `Move ${clipCount} Items Here`
                    : clipCount === 1
                    ? lang === 'ja'
                      ? '項目をペースト'
                      : 'Paste Item'
                    : lang === 'ja'
                    ? `${clipCount}個の項目をペースト`
                    : `Paste ${clipCount} Items`,
                action: () => {
                  if (fileClipboard.mode === 'cut') {
                    fileClipboard.ids.forEach((id) => moveFile(id, 'desktop'));
                    setFileClipboard(null);
                  } else {
                    fileClipboard.ids.forEach((id) => copyFileToFolder(id, 'desktop'));
                  }
                  setSettings((s) => ({ ...s, showDesktopIcons: true }));
                },
              },
            ]
          : []),
        { divider: true },
        {
          label: t.openVSCode,
          action: () => openApp('vscode'),
        },
        {
          label: t.openDevTools,
          shortcut: '⌥⌘I',
          action: () => openApp('devtools'),
        },
        {
          label: t.openTerminal,
          action: () => openApp('terminal'),
        },
        {
          label: t.openMonitor,
          action: () => openApp('monitor'),
        },
        { divider: true },
        {
          label: getAppName('word', lang),
          action: () => openApp('word'),
        },
        {
          label: getAppName('excel', lang),
          action: () => openApp('excel'),
        },
        {
          label: getAppName('powerpoint', lang),
          action: () => openApp('powerpoint'),
        },
        {
          label: getAppName('gimp', lang),
          action: () => openApp('gimp'),
        },
        {
          label: getAppName('photoshop', lang),
          action: () => openApp('photoshop'),
        },
        {
          label: getAppName('acrobat', lang),
          action: () => openApp('acrobat'),
        },
        {
          label: t.openVlc,
          action: () => openApp('vlc'),
        },
        {
          label: t.openMusic,
          action: () => openApp('music'),
        },
        {
          label: t.systemPrefs,
          action: () => openApp('settings'),
        },
        { divider: true },
        {
          label: t.showDesktopIcons,
          checked: settings.showDesktopIcons,
          action: () => setSettings((s) => ({ ...s, showDesktopIcons: !s.showDesktopIcons })),
        },
        {
          label: t.darkMode,
          checked: settings.theme === 'dark',
          action: () => setSettings((s) => ({ ...s, theme: s.theme === 'dark' ? 'light' : 'dark' })),
        },
        { divider: true },
        {
          label: t.aboutThisMac,
          action: () => setAboutOpen(true),
        },
      ],
    });
  };

  const buildAppContextMenu = useCallback(
    (win: WindowState): ContextMenuItem[] => {
      const ja = lang === 'ja';
      const exec = (cmd: string) => () => {
        try {
          document.execCommand(cmd);
        } catch {
          // ignore unsupported execCommand
        }
      };

      const windowFooter: ContextMenuItem[] = [
        { divider: true },
        {
          label: t.minimize,
          shortcut: '⌘M',
          action: () => minimizeWindow(win.id),
        },
        {
          label: win.maximized ? (ja ? '元のサイズに戻す' : 'Restore Window') : t.zoom,
          action: () => toggleMaximize(win.id),
        },
        {
          label: t.closeWindow,
          shortcut: '⌘W',
          action: () => closeWindow(win.id),
        },
      ];

      switch (win.appId) {
        case 'finder':
          return [
            {
              label: t.newFolder,
              shortcut: '⇧⌘N',
              action: () => createFolder('documents', 'Untitled Folder'),
            },
            {
              label: t.newTextFile,
              action: () => {
                createFile('documents', 'untitled.txt', '');
                openApp('finder', { folder: 'documents' });
              },
            },
            { divider: true },
            { label: t.openTerminal, action: () => openApp('terminal') },
            { label: t.openVSCode, action: () => openApp('vscode') },
            {
              label: t.showDesktopIcons,
              checked: settings.showDesktopIcons,
              action: () => setSettings((s) => ({ ...s, showDesktopIcons: !s.showDesktopIcons })),
            },
            ...windowFooter,
          ];
        case 'safari':
          return [
            { label: t.copy, shortcut: '⌘C', action: exec('copy') },
            { label: t.paste, shortcut: '⌘V', action: exec('paste') },
            { label: t.selectAll, shortcut: '⌘A', action: exec('selectAll') },
            { divider: true },
            {
              label: ja ? '要素を検証 (開発ツール)' : 'Inspect Element (DevTools)',
              shortcut: '⌥⌘I',
              action: () => openApp('devtools'),
            },
            { label: t.newSafariWindow, action: () => openApp('safari') },
            ...windowFooter,
          ];
        case 'terminal':
          return [
            { label: t.copy, shortcut: '⌘C', action: exec('copy') },
            { label: t.paste, shortcut: '⌘V', action: exec('paste') },
            { label: t.selectAll, shortcut: '⌘A', action: exec('selectAll') },
            { divider: true },
            { label: ja ? 'Finderで開く' : 'Open Finder', action: () => openApp('finder') },
            { label: t.openVSCode, action: () => openApp('vscode') },
            { label: t.openMonitor, action: () => openApp('monitor') },
            ...windowFooter,
          ];
        case 'monitor':
          return [
            { label: t.openTerminal, action: () => openApp('terminal') },
            { label: t.openDevTools, shortcut: '⌥⌘I', action: () => openApp('devtools') },
            { label: t.aboutThisMac, action: () => setAboutOpen(true) },
            ...windowFooter,
          ];
        case 'vscode':
          return [
            { label: t.cut, shortcut: '⌘X', action: exec('cut') },
            { label: t.copy, shortcut: '⌘C', action: exec('copy') },
            { label: t.paste, shortcut: '⌘V', action: exec('paste') },
            { label: t.selectAll, shortcut: '⌘A', action: exec('selectAll') },
            { divider: true },
            { label: t.openDevTools, shortcut: '⌥⌘I', action: () => openApp('devtools') },
            { label: ja ? 'ターミナルを開く' : 'Open Terminal', action: () => openApp('terminal') },
            { label: ja ? 'Finderで表示' : 'Reveal in Finder', action: () => openApp('finder', { folder: 'documents' }) },
            ...windowFooter,
          ];
        case 'devtools':
          return [
            { label: t.copy, shortcut: '⌘C', action: exec('copy') },
            { label: t.selectAll, shortcut: '⌘A', action: exec('selectAll') },
            { divider: true },
            { label: t.openVSCode, action: () => openApp('vscode') },
            { label: ja ? 'Safariを開く' : 'Open Safari', action: () => openApp('safari') },
            ...windowFooter,
          ];
        case 'word':
          return [
            { label: t.cut, shortcut: '⌘X', action: exec('cut') },
            { label: t.copy, shortcut: '⌘C', action: exec('copy') },
            { label: t.paste, shortcut: '⌘V', action: exec('paste') },
            { label: t.selectAll, shortcut: '⌘A', action: exec('selectAll') },
            { divider: true },
            { label: ja ? '太字' : 'Bold', shortcut: '⌘B', action: exec('bold') },
            { label: ja ? '斜体' : 'Italic', shortcut: '⌘I', action: exec('italic') },
            { label: ja ? '下線' : 'Underline', shortcut: '⌘U', action: exec('underline') },
            { divider: true },
            { label: ja ? '印刷…' : 'Print…', shortcut: '⌘P', action: () => window.print() },
            ...windowFooter,
          ];
        case 'excel':
          return [
            { label: t.cut, shortcut: '⌘X', action: exec('cut') },
            { label: t.copy, shortcut: '⌘C', action: exec('copy') },
            { label: t.paste, shortcut: '⌘V', action: exec('paste') },
            { label: t.selectAll, shortcut: '⌘A', action: exec('selectAll') },
            { divider: true },
            { label: ja ? '印刷…' : 'Print Sheet…', shortcut: '⌘P', action: () => window.print() },
            ...windowFooter,
          ];
        case 'powerpoint':
          return [
            { label: t.cut, shortcut: '⌘X', action: exec('cut') },
            { label: t.copy, shortcut: '⌘C', action: exec('copy') },
            { label: t.paste, shortcut: '⌘V', action: exec('paste') },
            { label: t.selectAll, shortcut: '⌘A', action: exec('selectAll') },
            { divider: true },
            { label: ja ? '印刷 / PDF書き出し…' : 'Print / Export PDF…', shortcut: '⌘P', action: () => window.print() },
            ...windowFooter,
          ];
        case 'gimp':
          return [
            {
              label: t.undo,
              shortcut: '⌘Z',
              action: () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true })),
            },
            {
              label: ja ? 'やり直し' : 'Redo',
              shortcut: '⇧⌘Z',
              action: () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true, shiftKey: true })),
            },
            { divider: true },
            {
              label: ja ? '選択範囲を解除' : 'Clear Selection',
              shortcut: 'Esc',
              action: () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })),
            },
            {
              label: ja ? 'ピクセルを消去' : 'Clear Layer Pixels',
              shortcut: 'Del',
              action: () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' })),
            },
            { divider: true },
            { label: ja ? 'ピクチャをFinderで表示' : 'Open Pictures in Finder', action: () => openApp('finder', { folder: 'pictures' }) },
            ...windowFooter,
          ];
        case 'photoshop':
          return [
            {
              label: ja ? '新規キャンバス' : 'New Canvas',
              action: () =>
                window.dispatchEvent(new CustomEvent('photoshop-menu-action', { detail: { action: 'new' } })),
            },
            {
              label: ja ? '開く…' : 'Open…',
              shortcut: '⌘O',
              action: () =>
                window.dispatchEvent(new CustomEvent('photoshop-menu-action', { detail: { action: 'open' } })),
            },
            {
              label: ja ? '保存' : 'Save to Finder',
              shortcut: '⌘S',
              action: () =>
                window.dispatchEvent(new CustomEvent('photoshop-menu-action', { detail: { action: 'save' } })),
            },
            { divider: true },
            {
              label: t.undo,
              shortcut: '⌘Z',
              action: () =>
                window.dispatchEvent(new CustomEvent('photoshop-menu-action', { detail: { action: 'undo' } })),
            },
            {
              label: ja ? 'やり直し' : 'Redo',
              shortcut: '⇧⌘Z',
              action: () =>
                window.dispatchEvent(new CustomEvent('photoshop-menu-action', { detail: { action: 'redo' } })),
            },
            { divider: true },
            { label: ja ? 'ピクチャをFinderで表示' : 'Open Pictures in Finder', action: () => openApp('finder', { folder: 'pictures' }) },
            ...windowFooter,
          ];
        case 'acrobat':
          return [
            {
              label: ja ? 'PDFを開く…' : 'Open PDF…',
              shortcut: '⌘O',
              action: () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', metaKey: true })),
            },
            {
              label: ja ? '検索…' : 'Find in PDF…',
              shortcut: '⌘F',
              action: () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', metaKey: true })),
            },
            {
              label: ja ? 'PDFを書き出し…' : 'Save / Export PDF…',
              shortcut: '⌘S',
              action: () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true })),
            },
            {
              label: ja ? '文書プロパティ…' : 'Document Properties…',
              shortcut: '⌘D',
              action: () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', metaKey: true })),
            },
            { divider: true },
            { label: ja ? '印刷…' : 'Print…', shortcut: '⌘P', action: () => window.print() },
            ...windowFooter,
          ];
        case 'vlc':
          return [
            { label: ja ? 'ミュージックを開く' : 'Open Music', action: () => openApp('music') },
            { label: ja ? 'Finderで開く' : 'Open Finder', action: () => openApp('finder', { folder: 'downloads' }) },
            ...windowFooter,
          ];
        case 'music':
          return [
            { label: ja ? 'VLCを開く' : 'Open VLC', action: () => openApp('vlc') },
            { label: ja ? 'ミュージックフォルダを開く' : 'Open Music Folder', action: () => openApp('finder', { folder: 'music' }) },
            ...windowFooter,
          ];
        case 'facetime':
          return [
            { label: ja ? 'FaceTimeを開く' : 'Open FaceTime', action: () => openApp('facetime') },
            { label: ja ? 'Safariを開く' : 'Open Safari', action: () => openApp('safari') },
            ...windowFooter,
          ];
        case 'photos':
          return [
            { label: ja ? '写真を開く' : 'Open Photos', action: () => openApp('photos') },
            { label: ja ? 'ピクチャフォルダを開く' : 'Open Pictures Folder', action: () => openApp('finder', { folder: 'pictures' }) },
            ...windowFooter,
          ];
        case 'audacity':
          return [
            { label: ja ? 'Audacityを開く' : 'Open Audacity', action: () => openApp('audacity') },
            { label: ja ? 'ミュージックフォルダを開く' : 'Open Music Folder', action: () => openApp('finder', { folder: 'music' }) },
            ...windowFooter,
          ];
        case 'kubeezcut':
          return [
            { label: ja ? 'KubeezCutを開く' : 'Open KubeezCut', action: () => openApp('kubeezcut') },
            { label: ja ? 'ムービーフォルダを開く' : 'Open Downloads Folder', action: () => openApp('finder', { folder: 'downloads' }) },
            ...windowFooter,
          ];
        case 'settings':
          return [
            { label: t.showAll, action: () => openApp('settings', { pane: 'home' }) },
            {
              label: settings.theme === 'dark' ? t.switchToLight : t.switchToDark,
              action: () => setSettings((s) => ({ ...s, theme: s.theme === 'dark' ? 'light' : 'dark' })),
            },
            { divider: true },
            {
              label: lang === 'ja' ? 'Englishに切り替え' : 'Switch to 日本語',
              action: () => handleChangeLanguage(lang === 'ja' ? 'en' : 'ja'),
            },
            { label: t.runSetup, action: () => setSetupOpen(true) },
            ...windowFooter,
          ];
        default:
          return windowFooter.slice(1);
      }
    },
    [
      lang,
      t,
      settings.showDesktopIcons,
      settings.theme,
      createFolder,
      createFile,
      openApp,
      minimizeWindow,
      toggleMaximize,
      closeWindow,
      handleChangeLanguage,
    ]
  );

  const showContextMenuAt = useCallback((x: number, y: number, items: ContextMenuItem[]) => {
    setContextMenu({ x, y, items });
  }, []);

  const renderAppContent = (win: WindowState) => {
    switch (win.appId) {
      case 'finder':
        return (
          <FinderApp
            key={String(win.payload?.folder || 'default')}
            initialFolder={(win.payload?.folder as string) || 'recents'}
            lang={lang}
            files={files}
            onCreateFolder={createFolder}
            onCreateFile={createFile}
            onUpdateFile={updateFile}
            onDuplicateFile={duplicateFile}
            onCopyFile={copyFileToFolder}
            fileClipboard={fileClipboard}
            onSetFileClipboard={setFileClipboard}
            onUploadFile={uploadFile}
            onUploadFiles={(parentId, droppedPayload) => {
              void copyExternalFiles(parentId, droppedPayload);
            }}
            onMoveFile={moveFile}
            onMoveToTrash={moveToTrash}
            onRestoreFromTrash={restoreFromTrash}
            onEmptyTrash={emptyTrash}
            onOpenApp={openApp}
            onOpenFile={handleOpenFile}
            onPrepareFile={prepareAndroidFile}
            onRequestOpenWith={(file, reason = 'choose') => {
              const prepared = prepareAndroidFile(file);
              setOpenWithState({ file: prepared, reason });
            }}
            onShowContextMenu={showContextMenuAt}
          />
        );
      case 'safari':
        return (
          <SafariApp
            bookmarks={bookmarks}
            files={allFiles}
            liveDrafts={vsCodeLiveDrafts}
            openFileId={win.payload?.fileId as string | undefined}
            openFileSeq={win.payload?.seq as number | undefined}
            openUrl={win.payload?.url as string | undefined}
            openUrlSeq={win.payload?.urlSeq as number | undefined}
            onAddBookmark={(label, url) => {
              const palette = ['#007aff', '#10b981', '#f59e0b', '#6366f1', '#f43f5e'];
              const color = palette[bookmarks.length % palette.length];
              setBookmarks((prev) => [
                ...prev,
                { id: `bm-${Date.now()}`, label: label.slice(0, 18), url, color },
              ]);
              showToast(`Bookmarked ${label}`);
            }}
            onRemoveBookmark={(id) => setBookmarks((prev) => prev.filter((b) => b.id !== id))}
            onOpenInVSCode={(fileId) => openApp('vscode', { fileId, seq: Date.now() })}
          />
        );
      case 'terminal':
        return (
          <TerminalApp
            files={allFiles}
            windows={windows}
            bootTime={bootTime}
            onCreateFolder={createFolder}
            onCreateFile={createFile}
            onUpdateFile={updateFile}
            onMoveToTrash={moveToTrash}
            onDuplicateFile={duplicateFile}
            onOpenApp={openApp}
          />
        );
      case 'monitor':
        return (
          <SystemMonitorApp
            windows={windows}
            files={allFiles}
            bootTime={bootTime}
            onKillWindow={(winId) => closeWindow(winId, true)}
          />
        );
      case 'vscode':
        return (
          <VSCodeApp
            files={allFiles}
            openFileId={win.payload?.fileId as string | undefined}
            openFileSeq={win.payload?.seq as number | undefined}
            onCreateFolder={createFolder}
            onCreateFile={createFile}
            onUpdateFile={updateFile}
            onMoveToTrash={moveToTrash}
            onLiveDraftsChange={setVsCodeLiveDrafts}
            onOpenInSafari={(fileId) => openApp('safari', { fileId, seq: Date.now() })}
            onOpenFinderDialog={setFinderOpenReq}
            onPrepareFile={prepareAndroidFile}
            onImportComputerFiles={(pickedFiles) =>
              void copyExternalFiles('f-doc-folder-projects', pickedFiles, { launchAppId: 'vscode' })
            }
            onUnsavedStateChange={getUnsavedHandler(win.id)}
          />
        );
      case 'devtools':
        return (
          <DevToolsApp
            files={allFiles}
            onOpenFileInVSCode={(fileId) => openApp('vscode', { fileId, seq: Date.now() })}
          />
        );
      case 'word':
        return (
          <WordApp
            files={allFiles}
            openFileId={win.payload?.fileId as string | undefined}
            openFileSeq={win.payload?.seq as number | undefined}
            onCreateFile={createFile}
            onUpdateFile={updateFile}
            onSaveOfficeFile={saveOfficeFile}
            onShowToast={showToast}
            onOpenFinderDialog={setFinderOpenReq}
            onUnsavedStateChange={getUnsavedHandler(win.id)}
          />
        );
      case 'excel':
        return (
          <ExcelApp
            files={allFiles}
            openFileId={win.payload?.fileId as string | undefined}
            openFileSeq={win.payload?.seq as number | undefined}
            onCreateFile={createFile}
            onUpdateFile={updateFile}
            onSaveOfficeFile={saveOfficeFile}
            onShowToast={showToast}
            onOpenFinderDialog={setFinderOpenReq}
            onUnsavedStateChange={getUnsavedHandler(win.id)}
          />
        );
      case 'powerpoint':
        return (
          <PowerPointApp
            files={allFiles}
            openFileId={win.payload?.fileId as string | undefined}
            openFileSeq={win.payload?.seq as number | undefined}
            onCreateFile={createFile}
            onUpdateFile={updateFile}
            onSaveOfficeFile={saveOfficeFile}
            onShowToast={showToast}
            onOpenFinderDialog={setFinderOpenReq}
            onUnsavedStateChange={getUnsavedHandler(win.id)}
          />
        );
      case 'gimp':
        return (
          <GimpApp
            files={allFiles}
            openFileId={win.payload?.fileId as string | undefined}
            openFileSeq={win.payload?.seq as number | undefined}
            onCreateFile={createFile}
            onUpdateFile={updateFile}
            onShowToast={showToast}
            onOpenFinderDialog={setFinderOpenReq}
            onUnsavedStateChange={getUnsavedHandler(win.id)}
          />
        );
      case 'photoshop':
        return (
          <PhotoshopApp
            files={allFiles}
            openFileId={win.payload?.fileId as string | undefined}
            openFileSeq={win.payload?.seq as number | undefined}
            onCreateFile={createFile}
            onUpdateFile={updateFile}
            onSaveImageFile={saveImageFile}
            onShowToast={showToast}
            onOpenFinderDialog={setFinderOpenReq}
            onUnsavedStateChange={getUnsavedHandler(win.id)}
          />
        );
      case 'acrobat':
        return (
          <AdobeReaderApp
            files={allFiles}
            openFileId={win.payload?.fileId as string | undefined}
            openFileSeq={win.payload?.seq as number | undefined}
            onCreateFile={createFile}
            onSavePdfFile={savePdfFile}
            onShowToast={showToast}
            onOpenFinderDialog={setFinderOpenReq}
            onUnsavedStateChange={getUnsavedHandler(win.id)}
          />
        );
      case 'vlc':
        return (
          <VlcApp
            files={allFiles}
            lang={lang}
            openFileId={win.payload?.fileId as string | undefined}
            openFileSeq={win.payload?.seq as number | undefined}
            onShowToast={showToast}
            onOpenFinderDialog={setFinderOpenReq}
          />
        );
      case 'music':
        return (
          <MusicApp
            files={allFiles}
            lang={lang}
            openFileId={win.payload?.fileId as string | undefined}
            openFileSeq={win.payload?.seq as number | undefined}
            onShowToast={showToast}
            onOpenFinderDialog={setFinderOpenReq}
          />
        );
      case 'facetime': {
        const activeUserObj = users.find((u) => u.id === activeUserId) || users[0];
        return (
          <FaceTimeApp
            initialRoomCode={win.payload?.roomCode as string | undefined}
            initialRoomSeq={win.payload?.seq as number | undefined}
            defaultName={activeUserObj?.fullName || settings.username || 'macworld'}
            onShowToast={showToast}
          />
        );
      }
      case 'photos':
        return (
          <PhotosApp
            files={allFiles}
            openFileId={win.payload?.fileId as string | undefined}
            openFileSeq={win.payload?.seq as number | undefined}
            onUploadFile={uploadFile}
            onMoveToTrash={moveToTrash}
            onRestoreFromTrash={restoreFromTrash}
            onOpenApp={openApp}
            onShowToast={showToast}
          />
        );
      case 'audacity':
        return (
          <AudacityApp
            files={allFiles}
            openFileId={win.payload?.fileId as string | undefined}
            openFileSeq={win.payload?.seq as number | undefined}
            volume={settings.volume}
            onSaveFile={saveAudioFile}
            onShowToast={showToast}
          />
        );
      case 'kubeezcut':
        return (
          <KubeezCutApp
            files={allFiles}
            openFileId={win.payload?.fileId as string | undefined}
            openFileSeq={win.payload?.seq as number | undefined}
            onShowToast={showToast}
          />
        );
      case 'settings':
        return (
          <SystemPreferencesApp
            key={String(win.payload?.pane || 'home')}
            initialPane={(win.payload?.pane as string) || 'home'}
            settings={settings}
            lang={lang}
            users={users}
            activeUserId={activeUserId}
            onChangeLanguage={handleChangeLanguage}
            onUpdateSettings={(patch) =>
              setSettings((s) => {
                const next = { ...s, ...patch };
                if (patch.wallpaper === 'custom' || patch.wallpaper === 'live-video') {
                  next.showDesktopCredit = false;
                }
                return next;
              })
            }
            liveVideoUrl={liveVideoUrl}
            onUploadLiveVideo={handleUploadLiveVideo}
            onDeleteLiveVideo={handleDeleteLiveVideo}
            onAddUser={handleAddUser}
            onUpdateUser={handleUpdateUser}
            onDeleteUser={handleDeleteUser}
            onSwitchUser={handleSwitchUser}
            onLockScreen={() => setLockMode('locked')}
            onResetSystem={handleResetSystem}
            onShowToast={showToast}
            onRunSetup={() => setSetupOpen(true)}
          />
        );
      default:
        return null;
    }
  };

  const desktopVisible = !booting && !setupOpen && lockMode === null;
  const handledDeepLinkRef = useRef(false);

  const handleUploadLiveVideo = useCallback(
    async (file: File) => {
      try {
        const rec = await saveLiveWallpaperVideo(file);
        const url = URL.createObjectURL(rec.blob);
        if (liveVideoUrlRef.current) URL.revokeObjectURL(liveVideoUrlRef.current);
        liveVideoUrlRef.current = url;
        setLiveVideoUrl(url);
        setSettings((s) => ({
          ...s,
          wallpaper: 'live-video',
          liveWallpaperVideoName: file.name,
          liveWallpaperPaused: false,
          liveWallpaperMuted: true,
          showDesktopCredit: false,
        }));
        showToast(lang === 'ja' ? 'ライブ壁紙を適用しました' : 'Applied live video wallpaper');
      } catch {
        showToast(lang === 'ja' ? '動画の保存に失敗しました' : 'Could not save live video wallpaper');
      }
    },
    [lang, showToast]
  );

  const handleDeleteLiveVideo = useCallback(async () => {
    await deleteLiveWallpaperVideo();
    if (liveVideoUrlRef.current) {
      URL.revokeObjectURL(liveVideoUrlRef.current);
      liveVideoUrlRef.current = null;
    }
    setLiveVideoUrl(null);
    setSettings((s) => ({
      ...s,
      liveWallpaperVideoName: undefined,
      wallpaper: s.wallpaper === 'live-video' ? 'solid-black' : s.wallpaper,
    }));
    showToast(lang === 'ja' ? 'ライブ動画を削除しました' : 'Removed live video wallpaper');
  }, [lang, showToast]);

  useEffect(() => {
    const vid = liveVideoRef.current;
    if (!vid) return;
    vid.playbackRate = settings.liveWallpaperSpeed ?? 1;
    vid.muted = settings.liveWallpaperMuted !== false;
    if (desktopVisible && !settings.liveWallpaperPaused && settings.wallpaper === 'live-video') {
      const p = vid.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } else {
      vid.pause();
    }
  }, [
    desktopVisible,
    liveVideoUrl,
    settings.liveWallpaperMuted,
    settings.liveWallpaperPaused,
    settings.liveWallpaperSpeed,
    settings.wallpaper,
  ]);

  // Auto-open FaceTime and join room if launched via a shared ?facetime=<code> invite link
  useEffect(() => {
    if (!desktopVisible || handledDeepLinkRef.current) return;
    try {
      const params = new URLSearchParams(window.location.search);
      const roomCode = params.get('facetime');
      if (roomCode && roomCode.trim()) {
        handledDeepLinkRef.current = true;
        openApp('facetime', { roomCode: roomCode.trim(), seq: Date.now() });
      }
    } catch {
      // ignore invalid URL search params
    }
  }, [desktopVisible, openApp]);

  // Android hardware Back & Launcher Home button bridges (only invoked in Android APK)
  const androidOverlayRef = useRef({
    contextMenu: false,
    unsavedClosePrompt: false,
    finderOpenReq: false,
    openWithState: false,
    aboutOpen: false,
    forceQuitOpen: false,
    spotlightOpen: false,
    launchpadOpen: false,
    missionControlOpen: false,
    notifOpen: false,
    siriOpen: false,
    activeWinId: null as string | null,
  });
  androidOverlayRef.current = {
    contextMenu: Boolean(contextMenu),
    unsavedClosePrompt: Boolean(unsavedClosePrompt),
    finderOpenReq: Boolean(finderOpenReq),
    openWithState: Boolean(openWithState),
    aboutOpen,
    forceQuitOpen,
    spotlightOpen,
    launchpadOpen,
    missionControlOpen,
    notifOpen,
    siriOpen,
    activeWinId,
  };

  useEffect(() => {
    if (!isAndroidApp()) return;
    window.__onAndroidBackPressed = () => {
      const s = androidOverlayRef.current;
      if (s.contextMenu) {
        setContextMenu(null);
        return 'handled';
      }
      if (s.unsavedClosePrompt) {
        setUnsavedClosePrompt(null);
        return 'handled';
      }
      if (s.finderOpenReq) {
        setFinderOpenReq(null);
        return 'handled';
      }
      if (s.openWithState) {
        setOpenWithState(null);
        return 'handled';
      }
      if (s.forceQuitOpen) {
        setForceQuitOpen(false);
        return 'handled';
      }
      if (s.aboutOpen) {
        setAboutOpen(false);
        return 'handled';
      }
      if (s.spotlightOpen) {
        setSpotlightOpen(false);
        return 'handled';
      }
      if (s.launchpadOpen) {
        setLaunchpadOpen(false);
        return 'handled';
      }
      if (s.missionControlOpen) {
        setMissionControlOpen(false);
        return 'handled';
      }
      if (s.notifOpen) {
        setNotifOpen(false);
        return 'handled';
      }
      if (s.siriOpen) {
        setSiriOpen(false);
        return 'handled';
      }
      if (s.activeWinId) {
        minimizeWindow(s.activeWinId);
        return 'handled';
      }
      return '';
    };
    window.__onAndroidHomePressed = () => {
      setContextMenu(null);
      setSpotlightOpen(false);
      setLaunchpadOpen(false);
      setMissionControlOpen(false);
      setForceQuitOpen(false);
      setNotifOpen(false);
      setSiriOpen(false);
    };
    return () => {
      delete window.__onAndroidBackPressed;
      delete window.__onAndroidHomePressed;
    };
  }, [minimizeWindow]);

  // Global keyboard shortcuts (placed after desktopFiles, desktopVisible, moveToTrash declarations)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.code === 'Space') {
        e.preventDefault();
        setMissionControlOpen(false);
        setSiriOpen(false);
        setSpotlightOpen((v) => !v);
      } else if (e.altKey && e.code === 'Space') {
        e.preventDefault();
        setSpotlightOpen(false);
        setMissionControlOpen(false);
        setNotifOpen(false);
        setSiriOpen((v) => !v);
      } else if (e.key === 'F3' || (e.ctrlKey && e.key === 'ArrowUp')) {
        e.preventDefault();
        setLaunchpadOpen(false);
        setSpotlightOpen(false);
        setSiriOpen(false);
        setMissionControlOpen((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && e.altKey && e.key === 'Escape') {
        e.preventDefault();
        setForceQuitOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setSpotlightOpen(false);
        setLaunchpadOpen(false);
        setMissionControlOpen(false);
        setForceQuitOpen(false);
        setContextMenu(null);
        setNotifOpen(false);
        setSiriOpen(false);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'w' && activeWinId) {
        e.preventDefault();
        closeWindow(activeWinId);
      } else if (((e.metaKey && e.altKey) || (e.ctrlKey && e.shiftKey)) && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        openApp('devtools');
      } else {
        const ae = document.activeElement as HTMLElement | null;
        const typing =
          ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable);
        if (!typing && !activeWinId && desktopVisible && !spotlightOpen && !launchpadOpen) {
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
            e.preventDefault();
            setSelectedDesktopIds(desktopFiles.map((f) => f.id));
          } else if (
            (e.key === 'Backspace' || e.key === 'Delete') &&
            selectedDesktopIds.length > 0
          ) {
            e.preventDefault();
            const toTrash = [...selectedDesktopIds];
            setSelectedDesktopIds([]);
            toTrash.forEach((id) => moveToTrash(id));
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeWinId,
    closeWindow,
    desktopFiles,
    desktopVisible,
    launchpadOpen,
    moveToTrash,
    openApp,
    selectedDesktopIds,
    spotlightOpen,
  ]);

  const handleExecuteSiriAction = useCallback(
    (action: SiriAction): { ok: boolean; label: string; kind: string; timer?: { seconds: number; label: string } } => {
      const args = action.args || {};
      const validFolders = ['desktop', 'documents', 'downloads', 'pictures', 'music', 'recents', 'applications', 'trash'];
      const validCreatableFolders = ['desktop', 'documents', 'downloads', 'pictures', 'music'];
      const validAccents: AccentColor[] = ['blue', 'purple', 'pink', 'red', 'orange', 'yellow', 'green', 'graphite'];

      switch (action.name) {
        case 'open_app': {
          const appId = String(args.appId || '') as AppId;
          if (!APPS.some((a) => a.id === appId)) return { ok: false, label: 'Unknown app', kind: 'app' };
          const payload: Record<string, unknown> = {};
          if (appId === 'finder' && typeof args.folder === 'string' && validFolders.includes(args.folder)) {
            payload.folder = args.folder;
          }
          if (appId === 'settings' && typeof args.pane === 'string') {
            payload.pane = args.pane;
          }
          openApp(appId, Object.keys(payload).length ? payload : undefined);
          return { ok: true, label: `Opened ${getAppName(appId, lang)}`, kind: 'app' };
        }
        case 'close_active_window':
          if (activeWinId) {
            closeWindow(activeWinId);
            return { ok: true, label: 'Closed window', kind: 'system' };
          }
          return { ok: false, label: 'No active window', kind: 'system' };
        case 'minimize_active_window':
          if (activeWinId) {
            minimizeWindow(activeWinId);
            return { ok: true, label: 'Minimized window', kind: 'system' };
          }
          return { ok: false, label: 'No active window', kind: 'system' };
        case 'open_mission_control':
          setLaunchpadOpen(false);
          setSpotlightOpen(false);
          setSiriOpen(false);
          setMissionControlOpen((v) => !v);
          return { ok: true, label: 'Mission Control', kind: 'system' };
        case 'lock_screen':
          setSiriOpen(false);
          setLockMode('locked');
          return { ok: true, label: 'Screen locked', kind: 'system' };
        case 'sleep_mac':
          setSiriOpen(false);
          setLockMode('sleeping');
          return { ok: true, label: 'Sleeping display', kind: 'system' };
        case 'restart_mac':
          setWindows([]);
          setActiveWinId(null);
          setContextMenu(null);
          setSpotlightOpen(false);
          setLaunchpadOpen(false);
          setMissionControlOpen(false);
          setForceQuitOpen(false);
          setNotifOpen(false);
          setSiriOpen(false);
          setBooting(true);
          return { ok: true, label: 'Restarting Mac', kind: 'system' };
        case 'open_about':
          setAboutOpen(true);
          return { ok: true, label: 'About This Mac', kind: 'app' };
        case 'set_theme': {
          const mode = args.mode === 'light' ? 'light' : 'dark';
          setSettings((s) => ({ ...s, theme: mode }));
          return { ok: true, label: mode === 'dark' ? 'Dark Mode on' : 'Light Mode on', kind: 'theme' };
        }
        case 'set_accent_color': {
          const raw = String(args.color || '').toLowerCase() as AccentColor;
          if (!validAccents.includes(raw)) return { ok: false, label: 'Invalid color', kind: 'accent' };
          setSettings((s) => ({ ...s, accent: raw }));
          return { ok: true, label: `Accent: ${raw}`, kind: 'accent' };
        }
        case 'set_volume': {
          const level = Math.max(0, Math.min(100, Math.round(Number(args.level ?? 50))));
          setSettings((s) => ({ ...s, volume: level }));
          playAlertSound('Pop', level / 100);
          return { ok: true, label: `Volume ${level}%`, kind: 'volume' };
        }
        case 'toggle_desktop_icons': {
          const visible = Boolean(args.visible);
          setSettings((s) => ({ ...s, showDesktopIcons: visible }));
          return { ok: true, label: visible ? 'Desktop icons shown' : 'Desktop icons hidden', kind: 'system' };
        }
        case 'set_dock_option': {
          const patch: Partial<OSSettings> = {};
          const parts: string[] = [];
          if (typeof args.autoHide === 'boolean') {
            patch.dockAutoHide = args.autoHide;
            parts.push(`Dock auto-hide ${args.autoHide ? 'on' : 'off'}`);
          }
          if (typeof args.magnification === 'boolean') {
            patch.dockMagnification = args.magnification;
            parts.push(`Dock zoom ${args.magnification ? 'on' : 'off'}`);
          }
          if (parts.length === 0) return { ok: false, label: 'No Dock option provided', kind: 'system' };
          setSettings((s) => ({ ...s, ...patch }));
          return { ok: true, label: parts.join(' · '), kind: 'system' };
        }
        case 'set_language': {
          const code = args.code === 'ja' ? 'ja' : 'en';
          handleChangeLanguage(code);
          return { ok: true, label: code === 'ja' ? 'Language: 日本語' : 'Language: English', kind: 'system' };
        }
        case 'create_folder': {
          const rawParent = String(args.parentId || 'desktop');
          const parentId = validCreatableFolders.includes(rawParent) ? rawParent : 'desktop';
          const name = String(args.name || 'New Folder').trim().slice(0, 64) || 'New Folder';
          createFolder(parentId, name);
          return { ok: true, label: `Folder “${name}” in ${parentId}`, kind: 'folder' };
        }
        case 'create_file': {
          const rawParent = String(args.parentId || 'desktop');
          const parentId = validCreatableFolders.includes(rawParent) ? rawParent : 'desktop';
          const name = String(args.name || 'note.txt').trim().slice(0, 80) || 'note.txt';
          const content = String(args.content ?? '');
          createFile(parentId, name, content);
          return { ok: true, label: `File “${name}” created`, kind: 'file' };
        }
        case 'search_web': {
          const query = String(args.query || '').trim();
          if (!query) return { ok: false, label: 'Empty search', kind: 'web' };
          openApp('safari', { url: query, urlSeq: Date.now() });
          return { ok: true, label: `Safari: “${query.slice(0, 28)}”`, kind: 'web' };
        }
        case 'open_url': {
          const rawUrl = String(args.url || '').trim();
          if (!rawUrl) return { ok: false, label: 'Empty URL', kind: 'web' };
          openApp('safari', { url: rawUrl, urlSeq: Date.now() });
          return { ok: true, label: `Opened ${rawUrl.replace(/^https?:\/\//i, '').slice(0, 28)}`, kind: 'web' };
        }
        case 'set_timer': {
          const seconds = Math.max(1, Math.min(86400, Math.round(Number(args.seconds || 60))));
          const label = String(args.label || 'Timer').trim().slice(0, 40) || 'Timer';
          const labelText =
            seconds >= 60
              ? `Timer · ${Math.round(seconds / 60)}m`
              : `Timer · ${seconds}s`;
          return { ok: true, label: labelText, kind: 'timer', timer: { seconds, label } };
        }
        case 'create_notification': {
          const title = String(args.title || 'Siri Reminder').trim().slice(0, 60);
          const body = String(args.body || '').trim().slice(0, 200);
          const time = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
          setNotifications((prev) => [
            { id: `siri-${Date.now()}`, app: 'Siri', title, body, time },
            ...prev,
          ]);
          showToast(`${title}${body ? ` — ${body}` : ''}`);
          playAlertSound('Pop', settings.volume / 100);
          return { ok: true, label: `Reminder: ${title}`, kind: 'notify' };
        }
        default:
          return { ok: false, label: `Unsupported: ${action.name}`, kind: 'system' };
      }
    },
    [
      activeWinId,
      closeWindow,
      createFile,
      createFolder,
      handleChangeLanguage,
      lang,
      minimizeWindow,
      openApp,
      settings.volume,
      showToast,
    ]
  );

  const handleSiriTimerFinished = useCallback(
    (label: string) => {
      playAlertSound('Glass', settings.volume / 100);
      const time = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      setNotifications((prev) => [
        {
          id: `tmr-done-${Date.now()}`,
          app: 'Siri',
          title: lang === 'ja' ? 'タイマー終了' : 'Timer Complete',
          body: label,
          time,
        },
        ...prev,
      ]);
      showToast(lang === 'ja' ? `タイマー終了: ${label}` : `Timer complete: ${label}`);
    },
    [lang, settings.volume, showToast]
  );

  const activeWallpaper = WALLPAPERS.find((w) => w.id === settings.wallpaper) || WALLPAPERS[0];
  const isCustomWp = settings.wallpaper === 'custom' && Boolean(settings.customWallpaperDataUrl);
  const isLocalVideo = settings.wallpaper === 'live-video' && Boolean(liveVideoUrl);
  const isLocalWallpaper = settings.wallpaper === 'custom' || settings.wallpaper === 'live-video';
  const liveBrightness = settings.liveWallpaperBrightness ?? 1;
  const desktopBgStyle: React.CSSProperties = isCustomWp
    ? {
        backgroundImage: `url(${settings.customWallpaperDataUrl})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }
    : settings.wallpaper === 'obsidian-grid'
    ? {
        backgroundImage: activeWallpaper.css,
        backgroundSize: '42px 42px, 42px 42px, 100% 100%',
      }
    : {
        background: activeWallpaper.css,
      };
  const isLightWallpaper = !isCustomWp && !isLocalVideo && activeWallpaper.lightText === false;

  return (
    <div className="fixed inset-0 bg-black flex items-center justify-center overflow-hidden select-none">
      {/* Crisp 1280x720 display frame with pure black left and right borders on phone, PC, and TV */}
      <div
        className="relative overflow-hidden border-l-2 border-r-2 border-black bg-black shrink-0"
        style={{
          width: `${STAGE_WIDTH * stageScale}px`,
          height: `${STAGE_HEIGHT * stageScale}px`,
          boxSizing: 'content-box',
        }}
      >
        <div
          id="webintosh-stage"
          className="relative overflow-hidden select-none bg-black"
          style={{
            width: `${STAGE_WIDTH}px`,
            height: `${STAGE_HEIGHT}px`,
            transform: `scale(${stageScale})`,
            transformOrigin: 'top left',
          }}
        >
      {/* Default Solid Black Base Layer (keeps Boot, Setup, and Login screens pure black) */}
      <div className="absolute inset-0 bg-black" />

      <div className={desktopVisible ? 'contents' : 'invisible pointer-events-none'}>
        {/* Active Desktop Wallpaper Layer (strictly hidden on Boot, Setup, and Login screens) */}
        {isLocalVideo ? (
          <video
            ref={liveVideoRef}
            src={liveVideoUrl || undefined}
            autoPlay
            loop
            muted={settings.liveWallpaperMuted !== false}
            playsInline
            style={{ filter: liveBrightness !== 1 ? `brightness(${liveBrightness})` : undefined }}
            className="fixed inset-0 w-full h-full object-cover pointer-events-none z-0 bg-black"
            aria-hidden="true"
          />
        ) : (
          <div
            aria-hidden="true"
            style={desktopBgStyle}
            className="fixed inset-0 z-0 transition-all duration-300"
          />
        )}

        {/* Desktop-only cursive credit in English & Japanese (hidden on Boot, Setup, Login, and all local static/live wallpapers) */}
        {!isLocalWallpaper && settings.showDesktopCredit !== false && (
          <div
            aria-hidden="true"
            className="fixed inset-0 flex items-center justify-center pointer-events-none select-none z-0"
          >
            <span
              className={`text-center px-8 -mt-10 leading-snug tracking-[0.02em] ${
                lang === 'ja'
                  ? 'font-credit-ja text-[24px] sm:text-[32px] font-semibold'
                  : 'font-credit-en text-[30px] sm:text-[42px] font-semibold'
              } ${
                isLightWallpaper
                  ? 'text-neutral-900/70 drop-shadow-[0_1px_10px_rgba(255,255,255,0.65)]'
                  : 'text-white/75 drop-shadow-[0_2px_18px_rgba(0,0,0,0.65)]'
              }`}
            >
              {lang === 'ja'
                ? 'DHXN と HELIOS_EXT より愛を込めて'
                : 'Made with Love from DHXN and HELIOS_EXT'}
            </span>
          </div>
        )}

        {/* Desktop Surface (also accepts external files dragged from user's computer) */}
        <main
          onMouseDown={handleDesktopMouseDown}
          onTouchStart={handleDesktopTouchStart}
          onContextMenu={handleDesktopContextMenu}
          onDragOver={(e) => {
            if (!Array.from(e.dataTransfer.types || []).includes('Files')) return;
            const target = e.target as HTMLElement;
            if (target.closest('.mac-window-frame, .mac-dock, .mac-menubar')) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            const folderEl = target.closest<HTMLElement>('[data-desktop-icon-kind="folder"]');
            const hoverFolderId = folderEl?.dataset.desktopIconId || null;
            setDesktopDropState((cur) =>
              cur.active && cur.hoverFolderId === hoverFolderId
                ? cur
                : { active: true, hoverFolderId }
            );
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setDesktopDropState({ active: false, hoverFolderId: null });
            }
          }}
          onDrop={(e) => {
            if (!hasExternalFilePayload(e.dataTransfer)) return;
            const target = e.target as HTMLElement;
            if (target.closest('.mac-window-frame, .mac-dock, .mac-menubar')) return;
            e.preventDefault();
            e.stopPropagation();
            const snap = captureExternalDrop(e.dataTransfer);
            const folderEl = target.closest<HTMLElement>('[data-desktop-icon-kind="folder"]');
            const targetFolderId = folderEl?.dataset.desktopIconId || 'desktop';
            setDesktopDropState({ active: false, hoverFolderId: null });
            const pt = clientToStage(e.clientX, e.clientY);
            void copyExternalFiles(targetFolderId, snap, {
              desktopPos: targetFolderId === 'desktop' ? { x: pt.x - 42, y: pt.y - 36 } : undefined,
            });
          }}
          className="absolute inset-0 top-[23px] overflow-hidden touch-none"
        >
          {desktopDropState.active && !desktopDropState.hoverFolderId && (
            <div className="pointer-events-none absolute inset-3 rounded-2xl border-2 border-dashed border-[var(--mac-accent)]/85 bg-[var(--mac-accent)]/10 z-[35] flex items-end justify-center pb-24">
              <div className="px-4 py-1.5 rounded-full mac-popover shadow-lg text-[12px] font-medium text-neutral-900 dark:text-neutral-100 border border-black/15 dark:border-white/20">
                {t.dropToCopyTo(lang === 'ja' ? 'デスクトップ' : 'Desktop')}
              </div>
            </div>
          )}
          {settings.showDesktopIcons && (
            <div className="relative w-full h-[calc(100%-78px)]">
              {desktopFiles.map((file, idx) => {
                const getDefaultDesktopPos = (i: number) => {
                  const col = Math.floor(i / 5);
                  const row = i % 5;
                  return {
                    x: Math.max(16, STAGE_WIDTH - 108 - col * 98),
                    y: 18 + row * 102,
                  };
                };
                const fallbackPos = getDefaultDesktopPos(idx);
                const basePosX = file.desktopPos?.x ?? fallbackPos.x;
                const basePosY = file.desktopPos?.y ?? fallbackPos.y;
                const isDragging = Boolean(dragDesktopGroup?.ids.includes(file.id));
                const isSelected = selectedDesktopIds.includes(file.id);
                const isDropTarget =
                  file.kind === 'folder' &&
                  ((dragDesktopGroup?.hoverFolderId === file.id &&
                    !dragDesktopGroup.ids.includes(file.id)) ||
                    desktopDropState.hoverFolderId === file.id);
                const posX = isDragging
                  ? Math.max(8, Math.min(STAGE_WIDTH - 92, basePosX + dragDesktopGroup!.dx))
                  : basePosX;
                const posY = isDragging
                  ? Math.max(8, Math.min(STAGE_HEIGHT - 165, basePosY + dragDesktopGroup!.dy))
                  : basePosY;
                const isPdf = file.kind === 'pdf' || /\.pdf$/i.test(file.name);

                return (
                  <button
                    key={file.id}
                    type="button"
                    data-desktop-icon-id={file.id}
                    data-desktop-icon-kind={file.kind}
                    onMouseDown={(e) => {
                      if (e.button !== 0) return;
                      e.stopPropagation();
                      setContextMenu(null);
                      setActiveWinId(null);
                      const startClientX = e.clientX;
                      const startClientY = e.clientY;
                      const isMod = e.metaKey || e.ctrlKey || e.shiftKey;
                      const wasSelected = selectedDesktopIds.includes(file.id);
                      const dragIds = wasSelected
                        ? selectedDesktopIds
                        : isMod
                        ? Array.from(new Set([...selectedDesktopIds, file.id]))
                        : [file.id];
                      if (!isMod && !wasSelected) {
                        setSelectedDesktopIds([file.id]);
                      }
                      let moved = false;

                      const findHoverDockTarget = (
                        cx: number,
                        cy: number
                      ): { type: 'app'; appId: AppId } | { type: 'downloads' } | { type: 'trash' } | null => {
                        const trashEl = document.querySelector<HTMLElement>('[data-dock-trash="true"]');
                        if (trashEl) {
                          const r = trashEl.getBoundingClientRect();
                          if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) {
                            return { type: 'trash' };
                          }
                        }
                        const dlEl = document.querySelector<HTMLElement>('[data-dock-downloads="true"]');
                        if (dlEl) {
                          const r = dlEl.getBoundingClientRect();
                          if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) {
                            return { type: 'downloads' };
                          }
                        }
                        const appEls = document.querySelectorAll<HTMLElement>('[data-dock-app-id]');
                        for (const el of appEls) {
                          const appId = el.dataset.dockAppId as AppId | undefined;
                          if (!appId) continue;
                          const r = el.getBoundingClientRect();
                          if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) {
                            return { type: 'app', appId };
                          }
                        }
                        return null;
                      };

                      const findHoverFolder = (cx: number, cy: number): string | null => {
                        const nodes = document.querySelectorAll<HTMLElement>('[data-desktop-icon-kind="folder"]');
                        for (const node of nodes) {
                          const fid = node.dataset.desktopIconId;
                          if (!fid || dragIds.includes(fid)) continue;
                          const r = node.getBoundingClientRect();
                          if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) {
                            return fid;
                          }
                        }
                        return null;
                      };

                      const onMove = (ev: MouseEvent) => {
                        const s = getViewportScale();
                        const dx = (ev.clientX - startClientX) / s;
                        const dy = (ev.clientY - startClientY) / s;
                        if (!moved && Math.hypot(dx, dy) < 5) return;
                        moved = true;
                        setSelectedDesktopIds(dragIds);
                        const dockTarget = findHoverDockTarget(ev.clientX, ev.clientY);
                        setDockDropPreview(dockTarget);
                        setDragDesktopGroup({
                          dx,
                          dy,
                          ids: dragIds,
                          hoverFolderId: dockTarget ? null : findHoverFolder(ev.clientX, ev.clientY),
                        });
                      };

                      const onUp = (ev: MouseEvent) => {
                        window.removeEventListener('mousemove', onMove);
                        window.removeEventListener('mouseup', onUp);
                        setDockDropPreview(null);
                        if (!moved) {
                          setDragDesktopGroup(null);
                          if (isMod) {
                            setSelectedDesktopIds((cur) =>
                              cur.includes(file.id)
                                ? cur.filter((id) => id !== file.id)
                                : [...cur, file.id]
                            );
                          } else {
                            setSelectedDesktopIds([file.id]);
                          }
                          return;
                        }
                        const dockTarget = findHoverDockTarget(ev.clientX, ev.clientY);
                        setDragDesktopGroup(null);
                        if (dockTarget) {
                          if (dockTarget.type === 'trash') {
                            dragIds.forEach((id) => moveToTrash(id));
                            setSelectedDesktopIds([]);
                          } else if (dockTarget.type === 'downloads') {
                            void copyFilesToFolder('downloads', dragIds);
                          } else if (dockTarget.type === 'app') {
                            openFilesWithDockApp(dockTarget.appId, dragIds);
                          }
                          return;
                        }
                        const targetFolderId = findHoverFolder(ev.clientX, ev.clientY);
                        if (targetFolderId) {
                          dragIds.forEach((id) => moveFile(id, targetFolderId));
                          setSelectedDesktopIds([]);
                          return;
                        }
                        const s = getViewportScale();
                        const dx = (ev.clientX - startClientX) / s;
                        const dy = (ev.clientY - startClientY) / s;
                        dragIds.forEach((id) => {
                          const targetIdx = desktopFiles.findIndex((f) => f.id === id);
                          if (targetIdx < 0) return;
                          const targetFile = desktopFiles[targetIdx];
                          const defP = getDefaultDesktopPos(targetIdx);
                          const bx = targetFile.desktopPos?.x ?? defP.x;
                          const by = targetFile.desktopPos?.y ?? defP.y;
                          const nx = Math.max(8, Math.min(STAGE_WIDTH - 92, bx + dx));
                          const ny = Math.max(8, Math.min(STAGE_HEIGHT - 165, by + dy));
                          updateFile(id, { desktopPos: { x: Math.round(nx), y: Math.round(ny) } });
                        });
                      };

                      window.addEventListener('mousemove', onMove);
                      window.addEventListener('mouseup', onUp);
                    }}
                    onTouchStart={(e) => {
                      if (e.touches.length !== 1) return;
                      e.stopPropagation();
                      const t0 = e.touches[0];
                      const touchId = t0.identifier;
                      setContextMenu(null);
                      setActiveWinId(null);
                      const startClientX = t0.clientX;
                      const startClientY = t0.clientY;
                      let lastClientX = startClientX;
                      let lastClientY = startClientY;
                      const wasSelected = selectedDesktopIds.includes(file.id);
                      const dragIds = wasSelected ? selectedDesktopIds : [file.id];
                      if (!wasSelected) setSelectedDesktopIds([file.id]);
                      let moved = false;
                      let cancelledByContext = false;

                      const findHoverDockTarget = (
                        cx: number,
                        cy: number
                      ): { type: 'app'; appId: AppId } | { type: 'downloads' } | { type: 'trash' } | null => {
                        const trashEl = document.querySelector<HTMLElement>('[data-dock-trash="true"]');
                        if (trashEl) {
                          const r = trashEl.getBoundingClientRect();
                          if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) return { type: 'trash' };
                        }
                        const dlEl = document.querySelector<HTMLElement>('[data-dock-downloads="true"]');
                        if (dlEl) {
                          const r = dlEl.getBoundingClientRect();
                          if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) return { type: 'downloads' };
                        }
                        const appEls = document.querySelectorAll<HTMLElement>('[data-dock-app-id]');
                        for (const el of appEls) {
                          const appId = el.dataset.dockAppId as AppId | undefined;
                          if (!appId) continue;
                          const r = el.getBoundingClientRect();
                          if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) return { type: 'app', appId };
                        }
                        return null;
                      };

                      const findHoverFolder = (cx: number, cy: number): string | null => {
                        const nodes = document.querySelectorAll<HTMLElement>('[data-desktop-icon-kind="folder"]');
                        for (const node of nodes) {
                          const fid = node.dataset.desktopIconId;
                          if (!fid || dragIds.includes(fid)) continue;
                          const r = node.getBoundingClientRect();
                          if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) return fid;
                        }
                        return null;
                      };

                      const cleanupIconTouch = () => {
                        window.removeEventListener('touchmove', onTouchMove);
                        window.removeEventListener('touchend', onTouchEnd);
                        window.removeEventListener('touchcancel', onTouchEnd);
                        window.removeEventListener('contextmenu', onContextTriggered, true);
                      };

                      const onContextTriggered = () => {
                        cancelledByContext = true;
                        desktopIconTapRef.current = null;
                        setDockDropPreview(null);
                        setDragDesktopGroup(null);
                        cleanupIconTouch();
                      };

                      const onTouchMove = (ev: TouchEvent) => {
                        const t = Array.from(ev.touches).find((item) => item.identifier === touchId);
                        if (!t) return;
                        lastClientX = t.clientX;
                        lastClientY = t.clientY;
                        const s = getViewportScale();
                        const dx = (lastClientX - startClientX) / s;
                        const dy = (lastClientY - startClientY) / s;
                        if (!moved && Math.hypot(dx, dy) < 6) return;
                        ev.preventDefault();
                        moved = true;
                        setSelectedDesktopIds(dragIds);
                        const dockTarget = findHoverDockTarget(lastClientX, lastClientY);
                        setDockDropPreview(dockTarget);
                        setDragDesktopGroup({
                          dx,
                          dy,
                          ids: dragIds,
                          hoverFolderId: dockTarget ? null : findHoverFolder(lastClientX, lastClientY),
                        });
                      };

                      const onTouchEnd = () => {
                        cleanupIconTouch();
                        setDockDropPreview(null);
                        if (cancelledByContext) {
                          setDragDesktopGroup(null);
                          return;
                        }
                        if (!moved) {
                          setDragDesktopGroup(null);
                          const now = Date.now();
                          const prev = desktopIconTapRef.current;
                          if (
                            prev &&
                            prev.id === file.id &&
                            now - prev.time < 360 &&
                            Math.hypot(lastClientX - prev.x, lastClientY - prev.y) < 30
                          ) {
                            desktopIconTapRef.current = null;
                            if (selectedDesktopIds.length > 1 && selectedDesktopIds.includes(file.id)) {
                              desktopFiles
                                .filter((f) => selectedDesktopIds.includes(f.id))
                                .forEach((f) => handleOpenFile(f));
                            } else {
                              handleOpenFile(file);
                            }
                          } else {
                            desktopIconTapRef.current = { id: file.id, time: now, x: lastClientX, y: lastClientY };
                            setSelectedDesktopIds([file.id]);
                          }
                          return;
                        }
                        desktopIconTapRef.current = null;
                        const dockTarget = findHoverDockTarget(lastClientX, lastClientY);
                        setDragDesktopGroup(null);
                        if (dockTarget) {
                          if (dockTarget.type === 'trash') {
                            dragIds.forEach((id) => moveToTrash(id));
                            setSelectedDesktopIds([]);
                          } else if (dockTarget.type === 'downloads') {
                            void copyFilesToFolder('downloads', dragIds);
                          } else if (dockTarget.type === 'app') {
                            openFilesWithDockApp(dockTarget.appId, dragIds);
                          }
                          return;
                        }
                        const targetFolderId = findHoverFolder(lastClientX, lastClientY);
                        if (targetFolderId) {
                          dragIds.forEach((id) => moveFile(id, targetFolderId));
                          setSelectedDesktopIds([]);
                          return;
                        }
                        const s = getViewportScale();
                        const dx = (lastClientX - startClientX) / s;
                        const dy = (lastClientY - startClientY) / s;
                        dragIds.forEach((id) => {
                          const targetIdx = desktopFiles.findIndex((f) => f.id === id);
                          if (targetIdx < 0) return;
                          const targetFile = desktopFiles[targetIdx];
                          const defP = getDefaultDesktopPos(targetIdx);
                          const bx = targetFile.desktopPos?.x ?? defP.x;
                          const by = targetFile.desktopPos?.y ?? defP.y;
                          const nx = Math.max(8, Math.min(STAGE_WIDTH - 92, bx + dx));
                          const ny = Math.max(8, Math.min(STAGE_HEIGHT - 165, by + dy));
                          updateFile(id, { desktopPos: { x: Math.round(nx), y: Math.round(ny) } });
                        });
                      };

                      window.addEventListener('touchmove', onTouchMove, { passive: false });
                      window.addEventListener('touchend', onTouchEnd);
                      window.addEventListener('touchcancel', onTouchEnd);
                      window.addEventListener('contextmenu', onContextTriggered, true);
                    }}
                    onDoubleClick={() => {
                      if (selectedDesktopIds.length > 1 && selectedDesktopIds.includes(file.id)) {
                        desktopFiles
                          .filter((f) => selectedDesktopIds.includes(f.id))
                          .forEach((f) => handleOpenFile(f));
                      } else {
                        handleOpenFile(file);
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const activeIds =
                        selectedDesktopIds.includes(file.id) && selectedDesktopIds.length > 1
                          ? selectedDesktopIds
                          : [file.id];
                      if (!selectedDesktopIds.includes(file.id)) {
                        setSelectedDesktopIds([file.id]);
                      }
                      const pt = clientToStage(e.clientX, e.clientY);
                      if (activeIds.length > 1) {
                        const selectedFiles = desktopFiles.filter((f) => activeIds.includes(f.id));
                        const moveTargets = getMoveTargetFoldersFor(activeIds);
                        setContextMenu({
                          x: pt.x,
                          y: pt.y,
                          items: [
                            {
                              label:
                                lang === 'ja'
                                  ? `${selectedFiles.length}個の項目を開く`
                                  : `Open ${selectedFiles.length} Items`,
                              action: () => selectedFiles.forEach((f) => handleOpenFile(f)),
                            },
                            { divider: true },
                            {
                              label:
                                lang === 'ja'
                                  ? `${selectedFiles.length}個の項目をコピー`
                                  : `Copy ${selectedFiles.length} Items`,
                              action: () => {
                                setFileClipboard({ mode: 'copy', ids: activeIds });
                                showToast(
                                  lang === 'ja'
                                    ? `${selectedFiles.length}個の項目をコピーしました`
                                    : `Copied ${selectedFiles.length} items`
                                );
                              },
                            },
                            {
                              label:
                                lang === 'ja'
                                  ? `${selectedFiles.length}個の項目をカット`
                                  : `Cut ${selectedFiles.length} Items`,
                              action: () => {
                                setFileClipboard({ mode: 'cut', ids: activeIds });
                                showToast(
                                  lang === 'ja'
                                    ? `${selectedFiles.length}個の項目を移動用に選択しました`
                                    : `Cut ${selectedFiles.length} items`
                                );
                              },
                            },
                            {
                              label:
                                lang === 'ja'
                                  ? `${selectedFiles.length}個の項目を複製`
                                  : `Duplicate ${selectedFiles.length} Items`,
                              action: () => activeIds.forEach((id) => duplicateFile(id)),
                            },
                            ...(moveTargets.length > 0
                              ? [
                                  {
                                    label:
                                      lang === 'ja'
                                        ? `${selectedFiles.length}個の項目を移動`
                                        : `Move ${selectedFiles.length} Items to`,
                                    submenu: moveTargets.map((dst) => ({
                                      label: dst.label,
                                      action: () => {
                                        activeIds.forEach((id) => moveFile(id, dst.id));
                                        setSelectedDesktopIds([]);
                                      },
                                    })),
                                  },
                                  {
                                    label:
                                      lang === 'ja'
                                        ? `${selectedFiles.length}個の項目を別フォルダにコピー`
                                        : `Copy ${selectedFiles.length} Items to`,
                                    submenu: moveTargets.map((dst) => ({
                                      label: dst.label,
                                      action: () => {
                                        activeIds.forEach((id) => copyFileToFolder(id, dst.id));
                                      },
                                    })),
                                  },
                                ]
                              : []),
                            { divider: true },
                            {
                              label:
                                lang === 'ja'
                                  ? `${selectedFiles.length}個の項目をゴミ箱に入れる`
                                  : `Move ${selectedFiles.length} Items to Trash`,
                              action: () => {
                                activeIds.forEach((id) => moveToTrash(id));
                                setSelectedDesktopIds([]);
                              },
                            },
                          ],
                        });
                        return;
                      }

                      const isVid = isVideoFile(file);
                      const isAud = isAudioFile(file);
                      const isCode = isVSCodeFile(file);
                      const isImg = isImageFile(file);
                      const unsuitable = isUnsuitableFileType(file);
                      const openWithOptions = getOpenWithApps(file);
                      const moveTargets = getMoveTargetFoldersFor([file.id]);
                      setContextMenu({
                        x: pt.x,
                        y: pt.y,
                        items: [
                          {
                            label:
                              file.kind === 'folder'
                                ? t.openFolder
                                : isPdf
                                ? t.openInReader
                                : isVid
                                ? t.openInVlc
                                : isAud
                                ? t.openInMusic
                                : isImg
                                ? t.openInGimp
                                : isCode
                                ? t.openInVSCode
                                : unsuitable
                                ? t.openWithEllipsis
                                : t.openEdit,
                            action: () => handleOpenFile(file),
                          },
                          ...(file.kind !== 'folder'
                            ? [
                                {
                                  label: t.openWith,
                                  submenu: [
                                    ...openWithOptions.map((opt) => ({
                                      label: opt.isDefault
                                        ? `${getAppName(opt.appId, lang)} ${t.defaultAppTag}`
                                        : getAppName(opt.appId, lang),
                                      icon: <AppIcon appId={opt.appId} size={15} />,
                                      action: () => openApp(opt.appId, { fileId: file.id, seq: Date.now() }),
                                    })),
                                    ...(openWithOptions.length > 0 ? [{ divider: true }] : []),
                                    {
                                      label: t.chooseAppOption,
                                      action: () =>
                                        setOpenWithState({
                                          file,
                                          reason: unsuitable ? 'unsuitable' : 'choose',
                                        }),
                                    },
                                  ],
                                },
                              ]
                            : []),
                          { divider: true },
                          {
                            label: t.rename,
                            action: () => {
                              setDesktopRenamingId(file.id);
                              setDesktopRenameVal(file.name);
                            },
                          },
                          {
                            label: lang === 'ja' ? 'コピー' : 'Copy',
                            action: () => {
                              setFileClipboard({ mode: 'copy', ids: [file.id] });
                              showToast(lang === 'ja' ? `「${file.name}」をコピーしました` : `Copied "${file.name}"`);
                            },
                          },
                          {
                            label: lang === 'ja' ? 'カット' : 'Cut',
                            action: () => {
                              setFileClipboard({ mode: 'cut', ids: [file.id] });
                              showToast(
                                lang === 'ja' ? `「${file.name}」を移動用に選択しました` : `Cut "${file.name}"`
                              );
                            },
                          },
                          {
                            label: t.duplicate,
                            action: () => duplicateFile(file.id),
                          },
                          ...(moveTargets.length > 0
                            ? [
                                {
                                  label: lang === 'ja' ? '移動先' : 'Move to',
                                  submenu: moveTargets.map((dst) => ({
                                    label: dst.label,
                                    action: () => {
                                      moveFile(file.id, dst.id);
                                      setSelectedDesktopIds((cur) => cur.filter((id) => id !== file.id));
                                    },
                                  })),
                                },
                                {
                                  label: lang === 'ja' ? 'コピー先' : 'Copy to',
                                  submenu: moveTargets.map((dst) => ({
                                    label: dst.label,
                                    action: () => copyFileToFolder(file.id, dst.id),
                                  })),
                                },
                              ]
                            : []),
                          { divider: true },
                          {
                            label: t.moveToTrash,
                            action: () => {
                              moveToTrash(file.id);
                              setSelectedDesktopIds((cur) => cur.filter((id) => id !== file.id));
                            },
                          },
                        ],
                      });
                    }}
                    style={{ left: posX, top: posY }}
                    className={`desktop-icon absolute w-22 flex flex-col items-center gap-1 p-1.5 rounded-md text-white transition-shadow ${
                      isDragging ? 'opacity-80 scale-105 z-[40] cursor-grabbing' : 'cursor-default'
                    } ${
                      isDropTarget
                        ? 'bg-[var(--mac-accent)]/35 ring-2 ring-[var(--mac-accent)] scale-105'
                        : !isSelected
                        ? 'hover:bg-white/10'
                        : ''
                    }`}
                  >
                    <div
                      className={`p-1 rounded-[7px] transition-colors ${
                        isSelected ? 'bg-black/35 ring-1 ring-white/40' : ''
                      }`}
                    >
                      {file.kind === 'folder' ? (
                        <FolderIcon size={48} />
                      ) : isPdf ? (
                        <div className="w-11 h-13 rounded bg-gradient-to-b from-white to-[#fee2e2] border border-[#dc2626]/50 shadow-md flex flex-col items-center justify-center">
                          <div className="px-1.5 py-0.5 rounded bg-[#dc2626] text-white text-[9px] font-bold">PDF</div>
                        </div>
                      ) : isVideoFile(file) ? (
                        <div className="w-11 h-13 rounded bg-gradient-to-b from-[#2b2b30] to-[#141416] border border-[#ff7a00]/50 shadow-md flex flex-col items-center justify-center">
                          <Film className="w-6 h-6 text-[#ff8c1f]" />
                        </div>
                      ) : isAudioFile(file) ? (
                        <div className="w-11 h-13 rounded bg-gradient-to-b from-[#fc5c7d] to-[#d10f28] border border-white/25 shadow-md flex flex-col items-center justify-center">
                          <Music className="w-6 h-6 text-white" />
                        </div>
                      ) : (
                        <div className="w-11 h-13 rounded bg-white/95 text-neutral-700 shadow-md flex items-center justify-center">
                          <FileText className="w-6 h-6 text-[var(--mac-accent)]" />
                        </div>
                      )}
                    </div>
                    {desktopRenamingId === file.id ? (
                      <input
                        autoFocus
                        value={desktopRenameVal}
                        onChange={(e) => setDesktopRenameVal(e.target.value)}
                        onBlur={commitDesktopRename}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter') commitDesktopRename();
                          if (e.key === 'Escape') setDesktopRenamingId(null);
                        }}
                        className="w-full text-[11px] font-medium text-center bg-white text-neutral-900 border border-[var(--mac-accent)] rounded-[4px] px-1 py-[1px] outline-none shadow"
                      />
                    ) : (
                      <span
                        className={`text-[11px] font-medium leading-tight text-center line-clamp-2 px-1.5 py-[1px] rounded-[4px] ${
                          isSelected
                            ? 'bg-[var(--mac-accent)] text-white'
                            : 'drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]'
                        }`}
                      >
                        {file.name}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {marquee && (
            <div
              className="fixed pointer-events-none border border-white/75 bg-sky-300/25 rounded-[2px] z-[50]"
              style={{
                left: Math.min(marquee.x1, marquee.x2),
                top: Math.min(marquee.y1, marquee.y2),
                width: Math.abs(marquee.x2 - marquee.x1),
                height: Math.abs(marquee.y2 - marquee.y1),
              }}
            />
          )}

          {windows.map((win) => {
            const def = APPS.find((a) => a.id === win.appId)!;
            return (
              <WindowFrame
                key={win.id}
                win={{ ...win, title: getAppName(win.appId, lang) }}
                isActive={activeWinId === win.id}
                hideTitleText={def.hideTitleText}
                overlayTitleBar={Boolean(def.overlayTitleBar)}
                resizable={def.resizable !== false}
                minWidth={def.minSize.width}
                minHeight={def.minSize.height}
                onFocus={() => focusWindow(win.id)}
                onClose={() => closeWindow(win.id)}
                onMinimize={() => minimizeWindow(win.id)}
                onToggleMaximize={() => toggleMaximize(win.id)}
                onUpdateBounds={(b) => updateWindowBounds(win.id, b)}
                onContextMenu={(e) => {
                  const pt = clientToStage(e.clientX, e.clientY);
                  setContextMenu({
                    x: pt.x,
                    y: pt.y,
                    items: buildAppContextMenu(win),
                  });
                }}
              >
                <Suspense fallback={<div className="w-full h-full bg-neutral-100 dark:bg-neutral-900" />}>
                  {renderAppContent(win)}
                </Suspense>
              </WindowFrame>
            );
          })}
        </main>

        <MenuBar
          activeAppId={activeAppId}
          activeAppName={activeAppName}
          settings={settings}
          lang={lang}
          entered={desktopVisible}
          onChangeLanguage={handleChangeLanguage}
          onOpenApp={openApp}
          onOpenAbout={() => setAboutOpen(true)}
          onOpenSpotlight={() => setSpotlightOpen(true)}
          onOpenForceQuit={() => setForceQuitOpen(true)}
          onOpenMissionControl={() => {
            setLaunchpadOpen(false);
            setSpotlightOpen(false);
            setMissionControlOpen((v) => !v);
          }}
          onToggleNotifications={() => {
            setSiriOpen(false);
            setNotifOpen((v) => !v);
          }}
          siriOpen={siriOpen}
          onToggleSiri={() => {
            setNotifOpen(false);
            setSpotlightOpen(false);
            setMissionControlOpen(false);
            setSiriOpen((v) => !v);
          }}
          onLockScreen={() => setLockMode('locked')}
          onSleep={() => setLockMode('sleeping')}
          onCloseActiveWindow={() => activeWinId && closeWindow(activeWinId)}
          onMinimizeActiveWindow={() => activeWinId && minimizeWindow(activeWinId)}
          onToggleTheme={() => setSettings((s) => ({ ...s, theme: s.theme === 'dark' ? 'light' : 'dark' }))}
          onToggleDesktopIcons={() => setSettings((s) => ({ ...s, showDesktopIcons: !s.showDesktopIcons }))}
          onNewFolder={() => {
            createFolder('documents', 'Untitled Folder');
            openApp('finder', { folder: 'documents' });
          }}
          onRestart={() => {
            setWindows([]);
            setActiveWinId(null);
            setContextMenu(null);
            setSpotlightOpen(false);
            setLaunchpadOpen(false);
            setMissionControlOpen(false);
            setForceQuitOpen(false);
            setNotifOpen(false);
            setSiriOpen(false);
            setBooting(true);
          }}
          onShowAlert={showToast}
        />

        <Dock
          settings={settings}
          lang={lang}
          entered={desktopVisible}
          openAppIds={windows.filter((w) => !w.closing).map((w) => w.appId)}
          windows={windows}
          bouncingAppId={bouncingAppId}
          trashCount={trashCount}
          downloads={downloads}
          onLaunchApp={(appId) => {
            if (appId === 'finder') openApp('finder', { folder: 'recents' });
            else openApp(appId);
          }}
          onFocusWindow={focusWindow}
          onCloseWindow={closeWindow}
          onOpenMissionControl={() => {
            setLaunchpadOpen(false);
            setSpotlightOpen(false);
            setMissionControlOpen((v) => !v);
          }}
          onOpenFolder={(folderId) => openApp('finder', { folder: folderId })}
          onOpenFile={handleOpenFile}
          onCloseApp={(appId) => {
            const win = windows.find((w) => w.appId === appId && !w.closing);
            if (win) closeWindow(win.id);
          }}
          onMinimizeApp={(appId) => {
            const win = windows.find((w) => w.appId === appId && !w.closing);
            if (win) minimizeWindow(win.id);
          }}
          onEmptyTrash={emptyTrash}
          onMoveToTrash={moveToTrash}
          onToggleAutoHide={() => setSettings((s) => ({ ...s, dockAutoHide: !s.dockAutoHide }))}
          onToggleMagnification={() => setSettings((s) => ({ ...s, dockMagnification: !s.dockMagnification }))}
          onChangeDockStyle={(style) => setSettings((s) => ({ ...s, dockStyle: style }))}
          onOpenDockPrefs={() => openApp('settings', { pane: 'dock' })}
          onReorderDockApps={handleReorderDockApps}
          onRemoveDockApp={handleRemoveFromDock}
          onAddDockApp={(id) => handleAddToDock(id)}
          onShowContextMenu={showContextMenuAt}
          onDropExternalFiles={(targetFolderId, droppedFiles) => {
            void copyExternalFiles(targetFolderId, droppedFiles);
          }}
          onDropExternalFilesOnApp={(appId, droppedFiles) => {
            void copyExternalFiles('downloads', droppedFiles, { launchAppId: appId });
          }}
          onDropFilesOnApp={openFilesWithDockApp}
          onCopyFilesToFolder={(targetFolderId, fileIds) => {
            void copyFilesToFolder(targetFolderId, fileIds);
          }}
          externalHoverTarget={dockDropPreview}
        />

        <Spotlight
          open={spotlightOpen}
          lang={lang}
          files={allFiles}
          onClose={() => setSpotlightOpen(false)}
          onOpenApp={openApp}
          onOpenFile={handleOpenFile}
        />

        <Launchpad
          open={launchpadOpen}
          lang={lang}
          dockApps={activeDockApps}
          dockStyle={settings.dockStyle || 'docked'}
          onClose={() => setLaunchpadOpen(false)}
          onOpenApp={openApp}
          onAddToDock={handleAddToDock}
          onRemoveFromDock={handleRemoveFromDock}
          onShowContextMenu={showContextMenuAt}
        />

        <MissionControl
          open={missionControlOpen}
          lang={lang}
          windows={windows}
          activeWinId={activeWinId}
          onClose={() => setMissionControlOpen(false)}
          onSelectWindow={focusWindow}
          onCloseWindow={closeWindow}
        />

        <NotificationCenter
          open={notifOpen}
          lang={lang}
          notifications={notifications}
          fileCount={files.length}
          openWindowCount={windows.length}
          onClose={() => setNotifOpen(false)}
          onClearNotifications={() => setNotifications([])}
          onOpenApp={openApp}
        />

        <SiriOverlay
          open={siriOpen}
          lang={lang}
          volume={settings.volume}
          osContext={{
            theme: settings.theme,
            volume: settings.volume,
            lang,
            username: settings.username || 'User',
            openApps: Array.from(new Set(windows.filter((w) => !w.closing).map((w) => getAppName(w.appId, lang)))),
            desktopIcons: settings.showDesktopIcons,
            screenSize: `${window.screen.width}x${window.screen.height}`,
            cpuCores: navigator.hardwareConcurrency || 8,
            fileCount: files.filter((f) => f.parentId !== 'trash').length,
            fileNames: files
              .filter((f) => f.parentId !== 'trash' && f.kind !== 'app')
              .slice(0, 12)
              .map((f) => f.name),
          }}
          onClose={() => setSiriOpen(false)}
          onExecuteAction={handleExecuteSiriAction}
          onTimerFinished={handleSiriTimerFinished}
        />

        <AboutMac
          open={aboutOpen}
          lang={lang}
          onClose={() => setAboutOpen(false)}
          onOpenMonitor={() => openApp('monitor')}
          onContextMenu={(e) => {
            const pt = clientToStage(e.clientX, e.clientY);
            setContextMenu({
              x: pt.x,
              y: pt.y,
              items: [
                {
                  label: lang === 'ja' ? 'システム情報をコピー' : 'Copy System Info',
                  action: () => {
                    const specs = `Webintosh 10.15 (19A583) · ${navigator.hardwareConcurrency || 8} cores · ${window.screen.width}x${window.screen.height}`;
                    navigator.clipboard?.writeText(specs).catch(() => {});
                    showToast(lang === 'ja' ? 'システム情報をコピーしました' : 'Copied system info');
                  },
                },
                { label: t.systemMonitor, action: () => openApp('monitor') },
                { divider: true },
                { label: t.closeWindow, action: () => setAboutOpen(false) },
              ],
            });
          }}
        />

        {contextMenu && (
          <DesktopContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            items={contextMenu.items}
            onClose={() => setContextMenu(null)}
          />
        )}

        <ForceQuitDialog
          open={forceQuitOpen}
          lang={lang}
          windows={windows}
          onClose={() => setForceQuitOpen(false)}
          onForceQuit={(winId) => closeWindow(winId, true)}
        />

        <UnsavedCloseDialog
          prompt={unsavedClosePrompt}
          lang={lang}
          onCancel={() => setUnsavedClosePrompt(null)}
          onCloseWithoutSaving={(winId) => {
            setUnsavedClosePrompt(null);
            closeWindow(winId, true);
          }}
          onSaveAndClose={async (winId) => {
            const entry = unsavedMapRef.current.get(winId);
            await entry?.onSave?.();
            setUnsavedClosePrompt(null);
            closeWindow(winId, true);
          }}
        />

        <CopyProgressDialog
          job={copyJob}
          lang={lang}
          customFolderName={
            copyJob ? files.find((f) => f.id === copyJob.targetFolderId)?.name : undefined
          }
          onCancel={cancelCopyJob}
        />

        <FinderOpenDialog
          request={finderOpenReq}
          files={allFiles}
          lang={lang}
          onPrepareFile={prepareAndroidFile}
          onClose={() => setFinderOpenReq(null)}
        />

        <OpenWithDialog
          file={openWithState?.file || null}
          reason={openWithState?.reason}
          attemptedAppId={openWithState?.attemptedAppId}
          lang={lang}
          onClose={() => setOpenWithState(null)}
          onSelectApp={(file, appId, alwaysOpenWith) => {
            if (alwaysOpenWith) {
              const ext = getFileExtension(file.name);
              if (ext) {
                setExtAppDefaults((prev) => {
                  const next = { ...prev, [ext]: appId };
                  try {
                    localStorage.setItem('webintosh_open_with_defaults', JSON.stringify(next));
                  } catch {
                    // ignore quota errors
                  }
                  return next;
                });
              }
            }
            setOpenWithState(null);
            openApp(appId, { fileId: file.id, seq: Date.now() });
          }}
        />

        <DisclaimerSheet
          open={desktopVisible && !disclaimerDismissed}
          lang={lang}
          onDismiss={() => {
            try {
              localStorage.setItem('webintosh_disclaimer_seen', '1');
            } catch {
              // ignore storage errors
            }
            setDisclaimerDismissed(true);
          }}
        />
      </div>

      <LockScreen
        mode={booting || setupOpen ? null : lockMode}
        lang={lang}
        users={users}
        activeUserId={activeUserId}
        autoLogin={settings.autoLogin !== false}
        onUnlock={(unlockedUserId) => {
          const target = users.find((u) => u.id === unlockedUserId);
          if (target) {
            setSettings((s) => ({
              ...s,
              activeUserId: target.id,
              username: target.username,
              loginPassword: target.password,
            }));
          }
          setLockMode(null);
        }}
      />

      <SetupAssistant
        visible={!booting && setupOpen}
        initialSettings={settings}
        onUpdateSettings={(patch) => setSettings((s) => ({ ...s, ...patch }))}
        onComplete={(finalPatch) => {
          setSettings((s) => ({ ...s, ...finalPatch }));
          setSetupOpen(false);
          setLockMode(null);
          const nextLang = normalizeLang(finalPatch.language ?? settings.language);
          showToast(I18N[nextLang].welcomeToast);
        }}
      />

      <BootScreen
        visible={booting}
        onComplete={() => {
          setBooting(false);
          if (!settings.setupComplete) {
            setSetupOpen(true);
            setLockMode(null);
          } else {
            setLockMode('locked');
          }
        }}
      />

      {toast && desktopVisible && (
        <div className="mac-popover fixed top-10 left-1/2 -translate-x-1/2 z-[1100] px-4 py-1.5 rounded-full text-[12.5px] font-medium text-neutral-900 dark:text-neutral-100 animate-mac-fade-in">
          {toast}
        </div>
      )}
        </div>
      </div>
    </div>
  );
}
