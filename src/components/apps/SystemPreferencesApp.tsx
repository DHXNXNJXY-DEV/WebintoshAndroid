import React, { useEffect, useState } from 'react';
import {
  Accessibility,
  BatteryCharging,
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Film,
  HardDrive,
  Image as ImageIcon,
  Keyboard,
  Languages,
  LayoutGrid,
  Loader2,
  Lock,
  Minus,
  Monitor,
  Mouse,
  Palette,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Touchpad,
  Trash2,
  Upload,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from 'lucide-react';
import { AccentColor, OSSettings, UserAccount } from '../../types/os';
import { ACCENT_COLORS, DEFAULT_DOCK_APPS, DEFAULT_USER_AVATAR_COLORS, WALLPAPERS } from '../../data/initialData';
import { playAlertSound } from '../../utils/audio';
import { I18N, LangCode, SUPPORTED_LANGUAGES } from '../../utils/i18n';
import { UserAvatar } from '../os/LockScreen';
import { getAndroidLauncherBridge } from '../../utils/androidBridge';

interface SystemPreferencesAppProps {
  initialPane?: string;
  settings: OSSettings;
  lang: LangCode;
  users: UserAccount[];
  activeUserId: string;
  onChangeLanguage: (code: LangCode) => void;
  onUpdateSettings: (patch: Partial<OSSettings>) => void;
  liveVideoUrl?: string | null;
  onUploadLiveVideo?: (file: File) => void | Promise<void>;
  onDeleteLiveVideo?: () => void | Promise<void>;
  onAddUser: (user: Omit<UserAccount, 'id'>) => void;
  onUpdateUser: (id: string, patch: Partial<UserAccount>) => void;
  onDeleteUser: (id: string) => void;
  onSwitchUser: (id: string) => void;
  onLockScreen: () => void;
  onResetSystem: () => void;
  onShowToast: (msg: string) => void;
  onRunSetup?: () => void;
}

type PaneId =
  | 'home'
  | 'general'
  | 'desktop'
  | 'dock'
  | 'mission'
  | 'language'
  | 'security'
  | 'spotlight'
  | 'notifications'
  | 'displays'
  | 'energy'
  | 'keyboard'
  | 'mouse'
  | 'trackpad'
  | 'sound'
  | 'network'
  | 'users'
  | 'accessibility'
  | 'update'
  | 'datetime'
  | 'startup';

const ShowAllIcon: React.FC = () => (
  <svg width="14" height="11" viewBox="0 0 14 11" fill="currentColor" aria-hidden="true">
    {[0, 4.5, 9].map((y) =>
      [0, 3.6, 7.2, 10.8].map((x) => (
        <rect key={`${x}-${y}`} x={x} y={y} width="2.2" height="2" rx="0.4" />
      ))
    )}
  </svg>
);

const PrefToggle: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}> = ({ checked, onChange, label, disabled = false }) => (
  <label
    className={`flex items-center gap-2.5 select-none ${
      disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
    }`}
  >
    <input
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      className="w-3.5 h-3.5 accent-[var(--mac-accent)] rounded"
    />
    <span className="text-[12.5px]">{label}</span>
  </label>
);

export const SystemPreferencesApp: React.FC<SystemPreferencesAppProps> = ({
  initialPane = 'home',
  settings,
  lang,
  users,
  activeUserId,
  onChangeLanguage,
  onUpdateSettings,
  liveVideoUrl,
  onUploadLiveVideo,
  onDeleteLiveVideo,
  onAddUser,
  onUpdateUser,
  onDeleteUser,
  onSwitchUser,
  onLockScreen,
  onResetSystem,
  onShowToast,
  onRunSetup,
}) => {
  const t = I18N[lang];
  const ja = lang === 'ja';

  const [history, setHistory] = useState<PaneId[]>([(initialPane as PaneId) || 'home']);
  const [histIdx, setHistIdx] = useState(0);
  const [, setLauncherTick] = useState(0);
  const pane = history[histIdx] || 'home';

  useEffect(() => {
    const launcher = getAndroidLauncherBridge();
    if (!launcher) return;
    const refresh = () => setLauncherTick((v) => v + 1);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  const navigate = (next: PaneId) => {
    if (next === pane) return;
    const sliced = history.slice(0, histIdx + 1);
    setHistory([...sliced, next]);
    setHistIdx(sliced.length);
  };

  const canBack = histIdx > 0;
  const canForward = histIdx < history.length - 1;

  const [query, setQuery] = useState('');
  const [showResetModal, setShowResetModal] = useState(false);

  // Interactive pane states
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [lastChecked, setLastChecked] = useState<string>(ja ? 'たった今' : 'Just now');
  const [clockNow, setClockNow] = useState(new Date());
  const [use24h, setUse24h] = useState(false);
  const [autoTime, setAutoTime] = useState(true);
  const [dndEnabled, setDndEnabled] = useState(false);
  const [keyRepeat, setKeyRepeat] = useState(6);
  const [mouseSpeed, setMouseSpeed] = useState(7);
  const [naturalScroll, setNaturalScroll] = useState(true);
  const [tapToClick, setTapToClick] = useState(true);
  const [brightness, setBrightness] = useState(100);
  const [sleepMins, setSleepMins] = useState(15);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [increaseContrast, setIncreaseContrast] = useState(false);
  const [batteryInfo, setBatteryInfo] = useState<{ level: number; charging: boolean } | null>(null);
  const [spotCategories, setSpotCategories] = useState<Record<string, boolean>>({
    apps: true,
    docs: true,
    pdfs: true,
    images: true,
    folders: true,
  });

  // Users & Groups state
  const [selectedUserPanel, setSelectedUserPanel] = useState<string>(activeUserId || users[0]?.id || 'user-default');
  const [showAddUser, setShowAddUser] = useState(false);
  const [newFullName, setNewFullName] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newVerify, setNewVerify] = useState('');
  const [newIsAdmin, setNewIsAdmin] = useState(false);
  const [newAvatarStyle, setNewAvatarStyle] = useState<'sanddollar' | 'initials'>('initials');
  const [newAvatarColor, setNewAvatarColor] = useState(DEFAULT_USER_AVATAR_COLORS[1]);
  const [addUserError, setAddUserError] = useState('');

  const [editingPwUserId, setEditingPwUserId] = useState<string | null>(null);
  const [pwDraft, setPwDraft] = useState('');
  const [pwVerifyDraft, setPwVerifyDraft] = useState('');
  const [pwEditError, setPwEditError] = useState('');
  const [nameDraft, setNameDraft] = useState('');
  const [editingNameId, setEditingNameId] = useState<string | null>(null);
  const [showAvatarPicker, setShowAvatarPicker] = useState(false);

  useEffect(() => {
    if (pane !== 'datetime') return;
    const id = window.setInterval(() => setClockNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, [pane]);

  useEffect(() => {
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{ level: number; charging: boolean }>;
    };
    nav.getBattery?.()
      .then((b) => setBatteryInfo({ level: Math.round(b.level * 100), charging: b.charging }))
      .catch(() => {});
  }, []);

  const activeUser = users.find((u) => u.id === activeUserId) || users[0];
  const selectedUser =
    selectedUserPanel === 'login-options'
      ? null
      : users.find((u) => u.id === selectedUserPanel) || activeUser;

  type TileDef = {
    id: PaneId;
    label: string;
    gradient: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  };

  const rows: TileDef[][] = [
    [
      { id: 'general', label: t.prefGeneral, gradient: 'linear-gradient(180deg, #98989d 0%, #636366 100%)', icon: Palette },
      { id: 'desktop', label: t.prefDesktop, gradient: 'linear-gradient(180deg, #32ade6 0%, #007aff 100%)', icon: ImageIcon },
      { id: 'dock', label: t.prefDock, gradient: 'linear-gradient(180deg, #5ac8fa 0%, #2563eb 100%)', icon: LayoutGrid },
      { id: 'mission', label: t.prefMissionControl, gradient: 'linear-gradient(180deg, #64748b 0%, #334155 100%)', icon: Sparkles },
      { id: 'language', label: t.prefLanguage, gradient: 'linear-gradient(180deg, #38bdf8 0%, #0284c7 100%)', icon: Languages },
      { id: 'security', label: t.prefSecurity, gradient: 'linear-gradient(180deg, #60a5fa 0%, #1d4ed8 100%)', icon: Shield },
      { id: 'spotlight', label: t.prefSpotlight, gradient: 'linear-gradient(180deg, #3b82f6 0%, #1e40af 100%)', icon: Search },
      { id: 'notifications', label: t.prefNotifications, gradient: 'linear-gradient(180deg, #fb7185 0%, #e11d48 100%)', icon: Bell },
    ],
    [
      { id: 'displays', label: t.prefDisplays, gradient: 'linear-gradient(180deg, #38bdf8 0%, #0369a1 100%)', icon: Monitor },
      { id: 'energy', label: t.prefEnergy, gradient: 'linear-gradient(180deg, #fbbf24 0%, #d97706 100%)', icon: BatteryCharging },
      { id: 'keyboard', label: t.prefKeyboard, gradient: 'linear-gradient(180deg, #a1a1aa 0%, #52525b 100%)', icon: Keyboard },
      { id: 'mouse', label: t.prefMouse, gradient: 'linear-gradient(180deg, #d4d4d8 0%, #71717a 100%)', icon: Mouse },
      { id: 'trackpad', label: t.prefTrackpad, gradient: 'linear-gradient(180deg, #94a3b8 0%, #475569 100%)', icon: Touchpad },
      { id: 'sound', label: t.prefSound, gradient: 'linear-gradient(180deg, #f472b6 0%, #db2777 100%)', icon: Volume2 },
      { id: 'network', label: t.prefNetwork, gradient: 'linear-gradient(180deg, #4ade80 0%, #16a34a 100%)', icon: Wifi },
    ],
    [
      { id: 'users', label: t.prefUsers, gradient: 'linear-gradient(180deg, #818cf8 0%, #4f46e5 100%)', icon: Users },
      { id: 'accessibility', label: t.prefAccessibility, gradient: 'linear-gradient(180deg, #38bdf8 0%, #1d4ed8 100%)', icon: Accessibility },
      { id: 'update', label: t.prefUpdate, gradient: 'linear-gradient(180deg, #9ca3af 0%, #4b5563 100%)', icon: RefreshCw },
      { id: 'datetime', label: t.prefDateTime, gradient: 'linear-gradient(180deg, #334155 0%, #0f172a 100%)', icon: Clock },
      { id: 'startup', label: t.prefStartupDisk, gradient: 'linear-gradient(180deg, #a8a29e 0%, #57534e 100%)', icon: HardDrive },
    ],
  ];

  const allTiles = rows.flat();
  const q = query.trim().toLowerCase();
  const matchesSearch = (tile: TileDef) => !q || tile.label.toLowerCase().includes(q);

  const titleMap: Record<PaneId, string> = {
    home: ja ? 'システム環境設定' : 'System Preferences',
    general: t.prefGeneral,
    desktop: t.prefDesktop,
    dock: t.prefDock,
    mission: t.prefMissionControl,
    language: t.prefLanguage,
    security: t.prefSecurity,
    spotlight: t.prefSpotlight,
    notifications: t.prefNotifications,
    displays: t.prefDisplays,
    energy: t.prefEnergy,
    keyboard: t.prefKeyboard,
    mouse: t.prefMouse,
    trackpad: t.prefTrackpad,
    sound: t.prefSound,
    network: t.prefNetwork,
    users: t.prefUsers,
    accessibility: t.prefAccessibility,
    update: t.prefUpdate,
    datetime: t.prefDateTime,
    startup: t.prefStartupDisk,
  };

  const handleCreateUser = (e: React.FormEvent) => {
    e.preventDefault();
    const fn = newFullName.trim();
    const un =
      newUsername
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, '') ||
      fn
        .toLowerCase()
        .replace(/\s+/g, '')
        .replace(/[^a-z0-9._-]/g, '');

    if (!fn || !un) {
      setAddUserError(ja ? '名前を入力してください。' : 'Please enter a full name and account name.');
      return;
    }
    if (users.some((u) => u.username.toLowerCase() === un)) {
      setAddUserError(ja ? 'このアカウント名は既に使用されています。' : 'That account name is already in use.');
      return;
    }
    if (newPassword !== newVerify) {
      setAddUserError(t.setupPwMismatch);
      return;
    }

    onAddUser({
      fullName: fn,
      username: un,
      password: newPassword,
      isAdmin: newIsAdmin,
      avatarColor: newAvatarColor,
      avatarStyle: newAvatarStyle,
    });
    setShowAddUser(false);
    setNewFullName('');
    setNewUsername('');
    setNewPassword('');
    setNewVerify('');
    setNewIsAdmin(false);
    setAddUserError('');
    onShowToast(ja ? `ユーザ「${fn}」を作成しました` : `Created user "${fn}"`);
  };

  const handleSavePassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPwUserId) return;
    if (pwDraft !== pwVerifyDraft) {
      setPwEditError(t.setupPwMismatch);
      return;
    }
    onUpdateUser(editingPwUserId, { password: pwDraft });
    setEditingPwUserId(null);
    setPwDraft('');
    setPwVerifyDraft('');
    setPwEditError('');
    onShowToast(
      pwDraft
        ? ja ? 'パスワードを更新しました' : 'Password updated'
        : ja ? 'パスワードを解除しました（自動ログイン）' : 'Password removed (auto-login enabled)'
    );
  };

  const cardClass =
    'rounded-[9px] bg-white dark:bg-[#2d2d30] border border-black/[0.08] dark:border-white/[0.09] shadow-[0_1px_2px_rgba(0,0,0,0.04)]';

  return (
    <div className="relative flex flex-col flex-1 min-h-0 bg-[#ececee] dark:bg-[#232325] text-neutral-900 dark:text-neutral-100 select-none">
      {/* Authentic macOS Catalina Toolbar */}
      <div className="h-[38px] shrink-0 px-3 border-b border-black/12 dark:border-white/10 bg-[#f2f2f4] dark:bg-[#2e2e31] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <div className="flex items-center rounded-[5px] border border-black/15 dark:border-white/15 bg-white/80 dark:bg-[#3a3a3d] overflow-hidden shadow-[0_0.5px_1px_rgba(0,0,0,0.06)]">
            <button
              type="button"
              disabled={!canBack}
              onClick={() => canBack && setHistIdx((i) => i - 1)}
              aria-label="Back"
              className="w-[26px] h-[22px] flex items-center justify-center border-r border-black/10 dark:border-white/10 disabled:opacity-30 hover:bg-black/5 dark:hover:bg-white/10"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canForward}
              onClick={() => canForward && setHistIdx((i) => i + 1)}
              aria-label="Forward"
              className="w-[26px] h-[22px] flex items-center justify-center disabled:opacity-30 hover:bg-black/5 dark:hover:bg-white/10"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              navigate('home');
            }}
            title={t.showAll}
            className={`w-[28px] h-[22px] rounded-[5px] border border-black/15 dark:border-white/15 flex items-center justify-center shadow-[0_0.5px_1px_rgba(0,0,0,0.06)] transition-colors ${
              pane === 'home'
                ? 'bg-black/10 dark:bg-white/15 text-neutral-900 dark:text-white'
                : 'bg-white/80 dark:bg-[#3a3a3d] text-neutral-600 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            <ShowAllIcon />
          </button>
        </div>

        <div className="text-[12.5px] font-semibold tracking-[-0.01em] truncate">{titleMap[pane]}</div>

        <div className="flex items-center gap-1.5 bg-white dark:bg-[#3a3a3d] border border-black/15 dark:border-white/15 rounded-[5px] px-2 h-[22px] w-[158px] focus-within:ring-2 focus-within:ring-[var(--mac-accent)]/50">
          <Search className="w-3 h-3 text-neutral-400 shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (pane !== 'home') navigate('home');
            }}
            placeholder={t.search}
            className="flex-1 min-w-0 bg-transparent text-[11.5px] outline-none placeholder:text-neutral-400"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} className="text-neutral-400 hover:text-neutral-600">
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className={`flex-1 min-h-0 ${pane === 'users' ? 'flex flex-col' : 'overflow-y-auto mac-scrollbar'}`}>
        {/* HOME: Authentic macOS Catalina Grid */}
        {pane === 'home' && (
          <div className="flex flex-col">
            {/* Catalina Account / Apple ID Banner */}
            <div className="px-6 py-4 bg-[#e4e4e7] dark:bg-[#2a2a2d] border-b border-black/10 dark:border-white/10 flex items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <div className="rounded-full shadow ring-1 ring-black/10 dark:ring-white/15">
                  <UserAvatar user={activeUser} sizeClass="w-[54px] h-[54px]" textClass="text-[20px]" />
                </div>
                <div className="min-w-0">
                  <div className="text-[16px] font-semibold leading-tight truncate">
                    {activeUser.fullName || activeUser.username}
                  </div>
                  <div className="text-[11.5px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                    {activeUser.isAdmin ? t.adminLocal : ja ? '標準ユーザ · ローカル' : 'Standard · Local Account'}
                    {!activeUser.password && (ja ? ' · 自動ログイン' : ' · Auto-login')}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedUserPanel(activeUser.id);
                    navigate('users');
                  }}
                  className="px-3 py-1 rounded-[5px] bg-white dark:bg-[#3a3a3d] border border-black/15 dark:border-white/15 text-[11.5px] font-medium hover:bg-black/5 dark:hover:bg-white/10 shadow-[0_0.5px_1px_rgba(0,0,0,0.06)]"
                >
                  {t.manageAccount}
                </button>
                <button
                  type="button"
                  onClick={onLockScreen}
                  className="px-2.5 py-1 rounded-[5px] bg-white dark:bg-[#3a3a3d] border border-black/15 dark:border-white/15 text-[11.5px] font-medium hover:bg-black/5 dark:hover:bg-white/10 shadow-[0_0.5px_1px_rgba(0,0,0,0.06)] flex items-center gap-1"
                  title={t.lockScreen}
                >
                  <Lock className="w-3 h-3" />
                  <span>{ja ? 'ロック' : 'Lock'}</span>
                </button>
              </div>
            </div>

            {/* Grouped macOS Icon Rows */}
            <div className="px-6 py-4 space-y-3">
              {rows.map((row, rIdx) => (
                <div
                  key={rIdx}
                  className={`grid grid-cols-4 sm:grid-cols-8 gap-x-1 gap-y-4 py-2 ${
                    rIdx < rows.length - 1 ? 'border-b border-black/[0.08] dark:border-white/[0.08] pb-4' : ''
                  }`}
                >
                  {row.map((tile) => {
                    const Icon = tile.icon;
                    const hit = matchesSearch(tile);
                    return (
                      <button
                        key={tile.id}
                        type="button"
                        onClick={() => navigate(tile.id)}
                        className={`flex flex-col items-center gap-1.5 group focus:outline-none transition-opacity ${
                          hit ? 'opacity-100' : 'opacity-25'
                        }`}
                      >
                        <div className="relative">
                          {q && hit && (
                            <span className="absolute -inset-1.5 rounded-full bg-[var(--mac-accent)]/25 ring-2 ring-[var(--mac-accent)] pointer-events-none" />
                          )}
                          <div
                            className="w-[42px] h-[42px] rounded-[10px] flex items-center justify-center text-white shadow-[0_2px_5px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.28)] group-hover:scale-105 group-active:scale-95 transition-transform"
                            style={{ background: tile.gradient }}
                          >
                            <Icon className="w-[21px] h-[21px]" strokeWidth={1.9} />
                          </div>
                        </div>
                        <span className="text-[10.5px] leading-[1.18] text-center text-neutral-800 dark:text-neutral-200 line-clamp-2 max-w-[74px]">
                          {tile.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))}
              {q && allTiles.filter(matchesSearch).length === 0 && (
                <div className="py-6 text-center text-[12.5px] text-neutral-500">
                  {ja ? '一致する環境設定がありません' : `No results for "${query}"`}
                </div>
              )}
            </div>
          </div>
        )}

        {/* GENERAL */}
        {pane === 'general' && (
          <div className="max-w-[560px] mx-auto p-6 space-y-6 text-[13px]">
            <div className="grid grid-cols-[150px_1fr] items-start gap-4">
              <span className="text-right font-medium text-neutral-600 dark:text-neutral-300 pt-3">{t.appearance}</span>
              <div className="flex gap-5">
                {(['light', 'dark'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onUpdateSettings({ theme: mode })}
                    className="flex flex-col items-center gap-1.5"
                  >
                    <div
                      className={`w-[92px] h-[60px] rounded-[8px] border-2 p-2 flex flex-col justify-between bg-black shadow-sm transition-all ${
                        settings.theme === mode
                          ? 'border-[var(--mac-accent)] scale-[1.03]'
                          : 'border-black/15 dark:border-white/15 hover:border-black/30 dark:hover:border-white/30'
                      }`}
                    >
                      <div
                        className={`w-4/5 h-3/4 rounded-[4px] border overflow-hidden ${
                          mode === 'light' ? 'bg-[#f4f4f6] border-black/15' : 'bg-[#2c2c2f] border-white/15'
                        }`}
                      >
                        <div className={`h-2.5 px-1 flex items-center gap-0.5 ${mode === 'light' ? 'bg-[#e3e3e6]' : 'bg-[#3a3a3d]'}`}>
                          <span className="w-1 h-1 rounded-full bg-[#ff5f57]" />
                          <span className="w-1 h-1 rounded-full bg-[#febc2e]" />
                          <span className="w-1 h-1 rounded-full bg-[#28c840]" />
                        </div>
                      </div>
                    </div>
                    <span className="text-[12px]">{mode === 'light' ? t.light : t.dark}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="border-t border-black/10 dark:border-white/10 pt-5 grid grid-cols-[150px_1fr] items-center gap-4">
              <span className="text-right font-medium text-neutral-600 dark:text-neutral-300">{t.accentColor}</span>
              <div className="flex items-center gap-2.5 flex-wrap">
                {(Object.keys(ACCENT_COLORS) as AccentColor[]).map((colorKey) => (
                  <button
                    key={colorKey}
                    type="button"
                    title={ACCENT_COLORS[colorKey].label}
                    onClick={() => onUpdateSettings({ accent: colorKey })}
                    className={`w-[18px] h-[18px] rounded-full ring-offset-2 dark:ring-offset-[#232325] transition-transform hover:scale-110 ${
                      settings.accent === colorKey ? 'ring-2 ring-neutral-500' : ''
                    }`}
                    style={{ backgroundColor: ACCENT_COLORS[colorKey].hex }}
                  />
                ))}
              </div>
            </div>

            <div className="border-t border-black/10 dark:border-white/10 pt-5 grid grid-cols-[150px_1fr] items-center gap-4">
              <span className="text-right font-medium text-neutral-600 dark:text-neutral-300">{t.desktopIconsLabel}</span>
              <PrefToggle
                checked={settings.showDesktopIcons}
                onChange={(v) => onUpdateSettings({ showDesktopIcons: v })}
                label={t.showFilesOnDesktop}
              />
            </div>

            <div className="grid grid-cols-[150px_1fr] items-center gap-4">
              <span className="text-right font-medium text-neutral-600 dark:text-neutral-300">
                {ja ? 'ログイン設定:' : 'Login:'}
              </span>
              <PrefToggle
                checked={settings.autoLogin !== false}
                onChange={(v) => onUpdateSettings({ autoLogin: v })}
                label={ja ? 'パスワードなしの場合に自動ログイン' : 'Auto-login when account has no password'}
              />
            </div>

            {(() => {
              const launcher = getAndroidLauncherBridge();
              if (!launcher) return null;
              const isDefault = launcher.isDefaultLauncher();
              return (
                <div className="border-t border-black/10 dark:border-white/10 pt-5 grid grid-cols-[150px_1fr] items-start gap-4">
                  <span className="text-right font-medium text-neutral-600 dark:text-neutral-300 pt-1">
                    {ja ? 'Androidランチャー:' : 'Android Launcher:'}
                  </span>
                  <div className="space-y-2">
                    <div className="text-[12.5px] text-neutral-700 dark:text-neutral-200">
                      {isDefault
                        ? ja
                          ? 'Webintoshは現在デフォルトのホームランチャーです。'
                          : 'Webintosh is currently set as your default Home Launcher.'
                        : ja
                        ? 'WebintoshをAndroidのデフォルトホームアプリに設定できます。'
                        : 'Set Webintosh as your default Android Home app to launch directly from Home.'}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => launcher.openHomeSettings()}
                        className="px-3 py-1 rounded-[5px] bg-[var(--mac-accent)] text-white text-[12px] font-medium hover:opacity-90"
                      >
                        {isDefault
                          ? ja
                            ? 'ホームアプリ設定を変更'
                            : 'Change Default Home App'
                          : ja
                          ? 'デフォルトランチャーに設定'
                          : 'Set as Default Launcher'}
                      </button>
                      <button
                        type="button"
                        onClick={() => launcher.openAndroidSettings()}
                        className="px-3 py-1 rounded-[5px] bg-white dark:bg-[#3a3a3d] border border-black/15 dark:border-white/15 text-[12px] font-medium hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        {ja ? 'Android設定を開く' : 'Android Settings'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* DESKTOP & SCREEN SAVER */}
        {pane === 'desktop' && (() => {
          const isLocalWallpaper = settings.wallpaper === 'custom' || settings.wallpaper === 'live-video';
          const isLocalVideo = settings.wallpaper === 'live-video' && Boolean(liveVideoUrl);
          const isLiveActive = settings.wallpaper === 'live-video';
          const liveSpeed = settings.liveWallpaperSpeed ?? 1;
          const liveBrightness = settings.liveWallpaperBrightness ?? 1;
          const livePaused = Boolean(settings.liveWallpaperPaused);
          const liveMuted = settings.liveWallpaperMuted !== false;
          const activeStaticMeta =
            WALLPAPERS.find((w) => w.id === settings.wallpaper) || WALLPAPERS[0];

          const previewTitle =
            settings.wallpaper === 'custom'
              ? ja ? 'カスタム画像' : 'Custom Image'
              : settings.wallpaper === 'live-video'
              ? settings.liveWallpaperVideoName || (ja ? 'ローカル動画ライブ壁紙' : 'Local Video Wallpaper')
              : ja ? activeStaticMeta.nameJa : activeStaticMeta.name;

          return (
            <div className="max-w-[600px] mx-auto p-6 space-y-5 text-[13px]">
              {/* Current Wallpaper Preview */}
              <div className={`${cardClass} p-4 flex items-center gap-4`}>
                <div
                  style={
                    isLocalVideo
                      ? undefined
                      : {
                          background:
                            settings.wallpaper === 'custom' && settings.customWallpaperDataUrl
                              ? `url(${settings.customWallpaperDataUrl}) center/cover no-repeat`
                              : activeStaticMeta.css,
                          backgroundSize:
                            settings.wallpaper === 'obsidian-grid'
                              ? '14px 14px, 14px 14px, 100% 100%'
                              : undefined,
                        }
                  }
                  className="relative w-40 aspect-[16/10] rounded-lg border-2 border-[var(--mac-accent)] shadow shrink-0 flex items-center justify-center px-2 overflow-hidden bg-black"
                >
                  {isLocalVideo && (
                    <video
                      src={liveVideoUrl || undefined}
                      autoPlay
                      loop
                      muted
                      playsInline
                      style={{ filter: liveBrightness !== 1 ? `brightness(${liveBrightness})` : undefined }}
                      className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                    />
                  )}
                  {!isLocalWallpaper && settings.showDesktopCredit !== false && (
                    <span
                      className={`relative z-10 text-[9.5px] text-center leading-tight drop-shadow ${
                        settings.wallpaper === 'frost-studio' ? 'text-neutral-800/80' : 'text-white/80'
                      } ${lang === 'ja' ? 'font-credit-ja' : 'font-credit-en'}`}
                    >
                      {lang === 'ja' ? 'DHXN と HELIOS_EXT より愛を込めて' : 'Made with Love from DHXN and HELIOS_EXT'}
                    </span>
                  )}
                </div>
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="text-[14px] font-semibold truncate">{previewTitle}</div>
                  <div className="text-[12px] text-neutral-500 dark:text-neutral-400">
                    {isLocalWallpaper
                      ? ja
                        ? 'ローカル壁紙ではクレジット表示は自動的にオフになります。'
                        : 'Credits are automatically turned off for local wallpapers.'
                      : ja
                      ? '静止画またはローカルの画像・動画を壁紙に設定できます。'
                      : 'Pick a wallpaper or upload your own local image or video.'}
                  </div>
                  <div className="pt-1.5 flex flex-wrap items-center gap-2">
                    <label className="px-3 py-1 rounded-[5px] bg-[var(--mac-accent)] text-white text-[11.5px] font-medium cursor-pointer flex items-center gap-1.5 hover:opacity-90">
                      <Upload className="w-3 h-3" />
                      <span>{ja ? '画像をアップロード…' : 'Choose Image…'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = () => {
                            onUpdateSettings({
                              wallpaper: 'custom',
                              customWallpaperDataUrl: reader.result as string,
                              showDesktopCredit: false,
                            });
                            onShowToast(ja ? 'カスタム壁紙を適用しました' : 'Applied custom wallpaper');
                          };
                          reader.readAsDataURL(file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {onUploadLiveVideo && (
                      <label className="px-3 py-1 rounded-[5px] border border-[var(--mac-accent)]/50 text-[var(--mac-accent)] dark:text-sky-300 dark:border-sky-400/40 text-[11.5px] font-medium cursor-pointer flex items-center gap-1.5 hover:bg-[var(--mac-accent)]/10">
                        <Film className="w-3 h-3" />
                        <span>{ja ? '動画を追加…' : 'Upload Video (Live)…'}</span>
                        <input
                          type="file"
                          accept="video/mp4,video/webm,video/quicktime,video/*"
                          className="sr-only"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            onUploadLiveVideo(file);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    )}
                    {settings.wallpaper !== 'solid-black' && (
                      <button
                        type="button"
                        onClick={() => onUpdateSettings({ wallpaper: 'solid-black' })}
                        className="px-2.5 py-1 rounded-[5px] border border-black/15 dark:border-white/15 text-[11.5px] hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        {ja ? 'デフォルトに戻す' : 'Reset Default'}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Live Wallpaper Engine Controls */}
              {isLiveActive && (
                <div className={`${cardClass} p-4 space-y-3`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-semibold text-[12.5px] flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[var(--mac-accent)]" />
                      <span>{ja ? 'ライブ壁紙エンジン' : 'Live Wallpaper Engine'}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onUpdateSettings({ liveWallpaperPaused: !livePaused })}
                        className="px-2.5 py-1 rounded-[5px] border border-black/15 dark:border-white/15 text-[11.5px] flex items-center gap-1 hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        {livePaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                        <span>{livePaused ? (ja ? '再生' : 'Resume') : ja ? '一時停止' : 'Pause'}</span>
                      </button>
                      {settings.wallpaper === 'live-video' && (
                        <button
                          type="button"
                          onClick={() => onUpdateSettings({ liveWallpaperMuted: !liveMuted })}
                          className="px-2.5 py-1 rounded-[5px] border border-black/15 dark:border-white/15 text-[11.5px] flex items-center gap-1 hover:bg-black/5 dark:hover:bg-white/10"
                        >
                          {liveMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                          <span>{liveMuted ? (ja ? 'ミュート中' : 'Muted') : ja ? '音声オン' : 'Sound On'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11.5px]">
                        <span className="text-neutral-600 dark:text-neutral-300">
                          {ja ? 'モーション速度' : 'Motion Speed'}
                        </span>
                        <span className="tabular-nums text-neutral-500">{liveSpeed.toFixed(2)}x</span>
                      </div>
                      <input
                        type="range"
                        min={0.25}
                        max={2}
                        step={0.05}
                        value={liveSpeed}
                        onChange={(e) => onUpdateSettings({ liveWallpaperSpeed: parseFloat(e.target.value) })}
                        className="w-full accent-[var(--mac-accent)]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11.5px]">
                        <span className="text-neutral-600 dark:text-neutral-300">
                          {ja ? '明るさ' : 'Brightness'}
                        </span>
                        <span className="tabular-nums text-neutral-500">{Math.round(liveBrightness * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0.4}
                        max={1.2}
                        step={0.05}
                        value={liveBrightness}
                        onChange={(e) => onUpdateSettings({ liveWallpaperBrightness: parseFloat(e.target.value) })}
                        className="w-full accent-[var(--mac-accent)]"
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* Local Live Video Wallpaper Tile (shown when user has uploaded a video) */}
              {liveVideoUrl && (
                <div className="space-y-2.5">
                  <div className="font-semibold text-[12.5px] text-neutral-600 dark:text-neutral-300 flex items-center gap-1.5">
                    <Film className="w-3.5 h-3.5" />
                    <span>{ja ? 'ローカル動画ライブ壁紙' : 'Local Live Wallpaper'}</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div className="text-left space-y-1 group relative">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateSettings({
                            wallpaper: 'live-video',
                            liveWallpaperPaused: false,
                            showDesktopCredit: false,
                          })
                        }
                        className="w-full text-left focus:outline-none"
                      >
                        <div
                          className={`relative aspect-[16/10] rounded-[7px] border-2 shadow-sm transition-all flex items-center justify-center overflow-hidden bg-black ${
                            settings.wallpaper === 'live-video'
                              ? 'border-[var(--mac-accent)] scale-[1.03]'
                              : 'border-black/15 dark:border-white/15 group-hover:border-black/40 dark:group-hover:border-white/40'
                          }`}
                        >
                          <video
                            src={liveVideoUrl}
                            muted
                            loop
                            playsInline
                            className="absolute inset-0 w-full h-full object-cover opacity-90 pointer-events-none"
                          />
                          <span className="absolute z-10 top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/65 text-[9px] font-semibold text-white uppercase tracking-wider">
                            Video
                          </span>
                          {settings.wallpaper === 'live-video' && (
                            <span className="relative z-10 w-5 h-5 rounded-full bg-[var(--mac-accent)] text-white flex items-center justify-center shadow">
                              <Check className="w-3 h-3" strokeWidth={2.5} />
                            </span>
                          )}
                        </div>
                      </button>
                      <div className="flex items-center justify-between gap-1">
                        <div className="text-[11px] font-medium truncate">
                          {settings.liveWallpaperVideoName || (ja ? 'ローカル動画' : 'Local Video')}
                        </div>
                        {onDeleteLiveVideo && (
                          <button
                            type="button"
                            onClick={() => onDeleteLiveVideo()}
                            title={ja ? '動画を削除' : 'Remove video'}
                            className="p-0.5 rounded text-neutral-400 hover:text-red-500 hover:bg-red-500/10 shrink-0"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Static Wallpaper Thumbnail Grid */}
              <div className="space-y-2.5">
                <div className="font-semibold text-[12.5px] text-neutral-600 dark:text-neutral-300">
                  {t.desktopBackground}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {WALLPAPERS.map((wp) => {
                    const active = settings.wallpaper === wp.id;
                    return (
                      <button
                        key={wp.id}
                        type="button"
                        onClick={() => onUpdateSettings({ wallpaper: wp.id })}
                        className="text-left space-y-1 group focus:outline-none"
                      >
                        <div
                          style={{
                            background: wp.css,
                            backgroundSize: wp.id === 'obsidian-grid' ? '12px 12px, 12px 12px, 100% 100%' : undefined,
                          }}
                          className={`aspect-[16/10] rounded-[7px] border-2 shadow-sm transition-all flex items-center justify-center ${
                            active
                              ? 'border-[var(--mac-accent)] scale-[1.03]'
                              : 'border-black/15 dark:border-white/15 group-hover:border-black/40 dark:group-hover:border-white/40'
                          }`}
                        >
                          {active && (
                            <span className="w-5 h-5 rounded-full bg-[var(--mac-accent)] text-white flex items-center justify-center shadow">
                              <Check className="w-3 h-3" strokeWidth={2.5} />
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-medium truncate">
                          {lang === 'ja' ? wp.nameJa : wp.name}
                        </div>
                      </button>
                    );
                  })}
                  {settings.customWallpaperDataUrl && (
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ wallpaper: 'custom', showDesktopCredit: false })}
                      className="text-left space-y-1 group focus:outline-none"
                    >
                      <div
                        style={{
                          background: `url(${settings.customWallpaperDataUrl}) center/cover no-repeat`,
                        }}
                        className={`aspect-[16/10] rounded-[7px] border-2 shadow-sm transition-all flex items-center justify-center ${
                          settings.wallpaper === 'custom'
                            ? 'border-[var(--mac-accent)] scale-[1.03]'
                            : 'border-black/15 dark:border-white/15'
                        }`}
                      >
                        {settings.wallpaper === 'custom' && (
                          <span className="w-5 h-5 rounded-full bg-[var(--mac-accent)] text-white flex items-center justify-center shadow">
                            <Check className="w-3 h-3" strokeWidth={2.5} />
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-medium truncate">
                        {ja ? 'カスタム画像' : 'Custom Image'}
                      </div>
                    </button>
                  )}
                </div>
              </div>

              <div className={`${cardClass} p-4 space-y-3`}>
                <div className="space-y-1">
                  <PrefToggle
                    checked={!isLocalWallpaper && settings.showDesktopCredit !== false}
                    disabled={isLocalWallpaper}
                    onChange={(v) => {
                      if (isLocalWallpaper) return;
                      onUpdateSettings({ showDesktopCredit: v });
                    }}
                    label={
                      ja
                        ? 'デスクトップにクレジット文字を表示（ログイン画面は非表示）'
                        : 'Show cursive credit text on Desktop (hidden on login screen)'
                    }
                  />
                  {isLocalWallpaper && (
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 pl-6">
                      {ja
                        ? 'ローカルの静止画・ライブ壁紙の使用中は自動的にオフになります。'
                        : 'Credits are automatically turned off for local static and live wallpapers.'}
                    </p>
                  )}
                </div>
                <PrefToggle
                  checked={settings.showDesktopIcons}
                  onChange={(v) => onUpdateSettings({ showDesktopIcons: v })}
                  label={t.showFilesOnDesktop}
                />
              </div>
            </div>
          );
        })()}

        {/* DOCK */}
        {pane === 'dock' && (
          <div className="max-w-[500px] mx-auto p-6 space-y-5 text-[13px]">
            <div className={`${cardClass} p-5 space-y-5`}>
              <label className="block space-y-1.5">
                <div className="flex justify-between">
                  <span>{t.dockSizeLabel}</span>
                  <span className="tabular-nums text-neutral-500">{settings.dockSize}px</span>
                </div>
                <input
                  type="range"
                  min={36}
                  max={64}
                  value={settings.dockSize}
                  onChange={(e) => onUpdateSettings({ dockSize: Number(e.target.value) })}
                  className="w-full accent-[var(--mac-accent)]"
                />
              </label>

              <PrefToggle
                checked={settings.dockMagnification}
                onChange={(v) => onUpdateSettings({ dockMagnification: v })}
                label={t.magnification}
              />

              <label className="block space-y-1.5">
                <div className="flex justify-between">
                  <span>{t.magnificationScale}</span>
                  <span className="tabular-nums text-neutral-500">{settings.dockMagnificationSize.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={1.1}
                  max={1.9}
                  step={0.05}
                  disabled={!settings.dockMagnification}
                  value={settings.dockMagnificationSize}
                  onChange={(e) => onUpdateSettings({ dockMagnificationSize: Number(e.target.value) })}
                  className="w-full accent-[var(--mac-accent)]"
                />
              </label>

              <PrefToggle
                checked={settings.dockAutoHide}
                onChange={(v) => onUpdateSettings({ dockAutoHide: v })}
                label={t.autoHideDock}
              />

              <div className="pt-2 border-t border-black/10 dark:border-white/10 space-y-2.5">
                <div className="text-[12.5px] font-medium">{t.dockStyleLabel}</div>
                <div className="grid grid-cols-2 gap-3">
                  {(
                    [
                      { id: 'docked', label: t.dockStyleDocked },
                      { id: 'floating', label: t.dockStyleFloating },
                    ] as const
                  ).map((opt) => {
                    const active = (settings.dockStyle || 'docked') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdateSettings({ dockStyle: opt.id })}
                        className={`flex flex-col items-center gap-2 p-2.5 rounded-[10px] border transition-all cursor-default ${
                          active
                            ? 'border-[var(--mac-accent)] bg-[var(--mac-accent)]/10 ring-1 ring-[var(--mac-accent)]/40'
                            : 'border-black/12 dark:border-white/12 bg-black/[0.03] dark:bg-white/[0.04] hover:bg-black/[0.06] dark:hover:bg-white/[0.08]'
                        }`}
                      >
                        <div className="w-full h-12 rounded-[6px] bg-gradient-to-br from-sky-500/35 via-indigo-500/30 to-slate-800/50 relative overflow-hidden flex items-end justify-center border border-black/10 dark:border-white/10">
                          <div
                            className={`flex items-center gap-1 px-2 py-1 border ${
                              opt.id === 'floating'
                                ? 'mb-1.5 rounded-[7px] bg-white/45 dark:bg-neutral-900/50 backdrop-blur-md border-white/55 dark:border-white/25 shadow-md'
                                : 'rounded-t-[4px] bg-white/90 dark:bg-neutral-900/90 border-black/15 dark:border-white/20 border-b-0'
                            }`}
                          >
                            <span className="w-2.5 h-2.5 rounded-[2.5px] bg-sky-500" />
                            <span className="w-2.5 h-2.5 rounded-[2.5px] bg-emerald-500" />
                            <span className="w-2.5 h-2.5 rounded-[2.5px] bg-amber-500" />
                            <span className="w-2.5 h-2.5 rounded-[2.5px] bg-indigo-500" />
                          </div>
                        </div>
                        <span className="text-[12px] font-medium">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 border-t border-black/10 dark:border-white/10 flex items-center justify-between gap-3">
                <span className="text-[11.5px] text-neutral-500 dark:text-neutral-400">
                  {ja
                    ? 'アイコンをドラッグして並べ替え、上へドラッグしてDockから削除できます。'
                    : 'Drag Dock icons to reorder, drag up to remove, or add from Launchpad.'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateSettings({ dockApps: [...DEFAULT_DOCK_APPS] });
                    onShowToast(t.dockResetToast);
                  }}
                  className="shrink-0 px-3 py-1 rounded-[5px] text-[12px] font-medium bg-black/[0.06] dark:bg-white/[0.1] hover:bg-black/[0.12] dark:hover:bg-white/[0.18] transition-colors cursor-default"
                >
                  {t.resetDock}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MISSION CONTROL */}
        {pane === 'mission' && (
          <div className="max-w-[500px] mx-auto p-6 space-y-4">
            <div className={`${cardClass} p-5 space-y-3`}>
              <PrefToggle checked={true} onChange={() => onShowToast(ja ? '操作スペース設定を更新しました' : 'Spaces preference updated')} label={ja ? '最新の使用状況に基づいて操作スペースを自動的に並べ替える' : 'Automatically rearrange Spaces based on most recent use'} />
              <PrefToggle checked={true} onChange={() => {}} label={ja ? 'アプリケーションごとにウインドウをグループ化' : 'Group windows by application'} />
              <PrefToggle checked={false} onChange={() => {}} label={ja ? 'ディスプレイごとに個別の操作スペース' : 'Displays have separate Spaces'} />
            </div>
          </div>
        )}

        {/* LANGUAGE & REGION */}
        {pane === 'language' && (
          <div className="max-w-[480px] mx-auto p-6 space-y-5 text-[13px]">
            <div>
              <div className="font-semibold mb-1">{t.preferredLanguage}</div>
              <div className="text-[12px] text-neutral-500">{t.languageHint}</div>
            </div>
            <div className="rounded-[9px] overflow-hidden bg-white dark:bg-[#2d2d30] border border-black/10 dark:border-white/10 divide-y divide-black/10 dark:divide-white/10">
              {SUPPORTED_LANGUAGES.map((l) => {
                const active = lang === l.code;
                return (
                  <button
                    key={l.code}
                    type="button"
                    onClick={() => onChangeLanguage(l.code)}
                    className={`w-full px-4 py-3 flex items-center justify-between text-left transition-colors ${
                      active ? 'bg-[var(--mac-accent)] text-white font-medium' : 'hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-[14px]">{l.nativeLabel}</span>
                      <span className={`text-[11.5px] ${active ? 'text-white/80' : 'text-neutral-500'}`}>{l.keyboard}</span>
                    </div>
                    {active && <Check className="w-4 h-4" strokeWidth={2.5} />}
                  </button>
                );
              })}
            </div>
            <div className={`${cardClass} p-3.5 flex items-center justify-between`}>
              <span className="text-neutral-500">{t.region}</span>
              <div className="flex gap-1.5">
                {(['United States', 'Japan'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => onUpdateSettings({ country: r })}
                    className={`px-3 py-1 rounded-[5px] text-[12px] font-medium ${
                      settings.country === r
                        ? 'bg-[var(--mac-accent)] text-white'
                        : 'bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15'
                    }`}
                  >
                    {r === 'Japan' ? t.countryJP : t.countryUS}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* SECURITY & PRIVACY */}
        {pane === 'security' && (
          <div className="max-w-[500px] mx-auto p-6 space-y-4 text-[12.5px]">
            <div className={`${cardClass} p-5 space-y-3`}>
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold text-[13.5px]">{ja ? 'ログインセキュリティ' : 'Login Security'}</div>
                  <div className="text-neutral-500 mt-0.5">
                    {activeUser.password
                      ? ja ? 'このアカウントはパスワードで保護されています。' : 'Your account is protected with a password.'
                      : ja ? 'パスワード未設定のため自動ログインが有効です。' : 'No password set — automatic login is active.'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedUserPanel(activeUser.id);
                    navigate('users');
                  }}
                  className="px-3 py-1.5 rounded-[5px] bg-[var(--mac-accent)] text-white text-[12px] font-medium shrink-0"
                >
                  {ja ? 'パスワード変更…' : 'Change Password…'}
                </button>
              </div>
              <div className="border-t border-black/10 dark:border-white/10 pt-3 flex items-center justify-between">
                <span>{ja ? 'ローカルストレージ保護' : 'Local Data Isolation'}</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">{ja ? '有効' : 'Enabled'}</span>
              </div>
            </div>
          </div>
        )}

        {/* SPOTLIGHT */}
        {pane === 'spotlight' && (
          <div className="max-w-[480px] mx-auto p-6 space-y-4 text-[12.5px]">
            <div className="text-neutral-500">
              {ja ? '⌘+Space または Ctrl+Space でSpotlight検索を開きます。' : 'Press ⌘+Space or Ctrl+Space to open Spotlight Search.'}
            </div>
            <div className={`${cardClass} p-4 space-y-2.5`}>
              {[
                { key: 'apps', label: ja ? 'アプリケーション' : 'Applications' },
                { key: 'docs', label: ja ? '書類' : 'Documents' },
                { key: 'pdfs', label: ja ? 'PDF書類' : 'PDF Documents' },
                { key: 'images', label: ja ? '画像' : 'Images' },
                { key: 'folders', label: ja ? 'フォルダ' : 'Folders' },
              ].map((c) => (
                <PrefToggle
                  key={c.key}
                  checked={spotCategories[c.key]}
                  onChange={(v) => setSpotCategories((p) => ({ ...p, [c.key]: v }))}
                  label={c.label}
                />
              ))}
            </div>
          </div>
        )}

        {/* NOTIFICATIONS */}
        {pane === 'notifications' && (
          <div className="max-w-[480px] mx-auto p-6 space-y-4 text-[12.5px]">
            <div className={`${cardClass} p-5 space-y-3`}>
              <PrefToggle
                checked={dndEnabled}
                onChange={(v) => {
                  setDndEnabled(v);
                  onShowToast(v ? (ja ? 'おやすみモードをオンにしました' : 'Do Not Disturb enabled') : (ja ? 'おやすみモードをオフにしました' : 'Do Not Disturb disabled'));
                }}
                label={ja ? 'おやすみモードを有効にする' : 'Enable Do Not Disturb'}
              />
              <PrefToggle checked={true} onChange={() => {}} label={ja ? 'ロック画面に通知を表示' : 'Show notifications on lock screen'} />
              <PrefToggle checked={true} onChange={() => {}} label={ja ? '通知音を再生' : 'Play sound for notifications'} />
            </div>
          </div>
        )}

        {/* DISPLAYS */}
        {pane === 'displays' && (
          <div className="max-w-[500px] mx-auto p-6 space-y-4 text-[13px]">
            <div className={`${cardClass} p-5 space-y-4`}>
              <div>
                <div className="font-semibold text-[14px]">{t.builtInDisplay}</div>
                <div className="text-neutral-500 tabular-nums mt-1">
                  {t.resolutionLabel}: {window.screen.width} × {window.screen.height}
                </div>
                <div className="text-neutral-500 tabular-nums">
                  {t.pixelRatioLabel}: {window.devicePixelRatio || 1}×
                </div>
              </div>
              <label className="block space-y-1.5 border-t border-black/10 dark:border-white/10 pt-4">
                <div className="flex justify-between">
                  <span>{ja ? '輝度' : 'Brightness'}</span>
                  <span className="tabular-nums text-neutral-500">{brightness}%</span>
                </div>
                <input
                  type="range"
                  min={40}
                  max={100}
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  className="w-full accent-[var(--mac-accent)]"
                />
              </label>
            </div>
          </div>
        )}

        {/* ENERGY SAVER */}
        {pane === 'energy' && (
          <div className="max-w-[500px] mx-auto p-6 space-y-4 text-[13px]">
            <div className={`${cardClass} p-5 space-y-4`}>
              <div className="flex items-center justify-between">
                <span className="font-semibold">{ja ? '電源状態' : 'Power Status'}</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-medium tabular-nums">
                  {batteryInfo
                    ? `${batteryInfo.level}% ${batteryInfo.charging ? (ja ? '(充電中)' : '(Charging)') : ''}`
                    : ja ? 'AC電源接続中' : 'Connected to Power'}
                </span>
              </div>
              <label className="block space-y-1.5 border-t border-black/10 dark:border-white/10 pt-4">
                <div className="flex justify-between">
                  <span>{ja ? 'ディスプレイのスリープ' : 'Turn display off after'}</span>
                  <span className="tabular-nums text-neutral-500">{sleepMins} min</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={60}
                  value={sleepMins}
                  onChange={(e) => setSleepMins(Number(e.target.value))}
                  className="w-full accent-[var(--mac-accent)]"
                />
              </label>
            </div>
          </div>
        )}

        {/* KEYBOARD */}
        {pane === 'keyboard' && (
          <div className="max-w-[500px] mx-auto p-6 space-y-4 text-[13px]">
            <div className={`${cardClass} p-5 space-y-4`}>
              <label className="block space-y-1.5">
                <div className="flex justify-between">
                  <span>{ja ? 'キーのリピート' : 'Key Repeat'}</span>
                  <span className="tabular-nums text-neutral-500">{keyRepeat}</span>
                </div>
                <input type="range" min={1} max={10} value={keyRepeat} onChange={(e) => setKeyRepeat(Number(e.target.value))} className="w-full accent-[var(--mac-accent)]" />
              </label>
              <div className="text-[12px] text-neutral-500 border-t border-black/10 dark:border-white/10 pt-3">
                {ja ? 'ショートカット: ⌘Space (Spotlight), ⌘W (閉じる), ⌥⌘I (開発ツール)' : 'Shortcuts: ⌘Space (Spotlight), ⌘W (Close), ⌥⌘I (DevTools)'}
              </div>
            </div>
          </div>
        )}

        {/* MOUSE */}
        {pane === 'mouse' && (
          <div className="max-w-[500px] mx-auto p-6 space-y-4 text-[13px]">
            <div className={`${cardClass} p-5 space-y-4`}>
              <PrefToggle checked={naturalScroll} onChange={setNaturalScroll} label={ja ? 'スクロールの方向: ナチュラル' : 'Scroll direction: Natural'} />
              <label className="block space-y-1.5">
                <div className="flex justify-between">
                  <span>{ja ? '軌跡の速さ' : 'Tracking speed'}</span>
                  <span className="tabular-nums text-neutral-500">{mouseSpeed}</span>
                </div>
                <input type="range" min={1} max={10} value={mouseSpeed} onChange={(e) => setMouseSpeed(Number(e.target.value))} className="w-full accent-[var(--mac-accent)]" />
              </label>
            </div>
          </div>
        )}

        {/* TRACKPAD */}
        {pane === 'trackpad' && (
          <div className="max-w-[500px] mx-auto p-6 space-y-4 text-[13px]">
            <div className={`${cardClass} p-5 space-y-3`}>
              <PrefToggle checked={tapToClick} onChange={setTapToClick} label={ja ? 'タップでクリック' : 'Tap to click'} />
              <PrefToggle checked={naturalScroll} onChange={setNaturalScroll} label={ja ? 'スクロールの方向: ナチュラル' : 'Scroll direction: Natural'} />
              <PrefToggle checked={true} onChange={() => {}} label={ja ? '副ボタンのクリック（2本指）' : 'Secondary click (two fingers)'} />
            </div>
          </div>
        )}

        {/* SOUND */}
        {pane === 'sound' && (
          <div className="max-w-[500px] mx-auto p-6 space-y-5 text-[13px]">
            <div className={`${cardClass} p-5 space-y-5`}>
              <label className="block space-y-1.5">
                <div className="flex justify-between">
                  <span>{t.outputVolume}</span>
                  <span className="tabular-nums text-neutral-500">{settings.volume}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={settings.volume}
                  onChange={(e) => onUpdateSettings({ volume: Number(e.target.value) })}
                  className="w-full accent-[var(--mac-accent)]"
                />
              </label>
              <div>
                <div className="font-medium mb-2">{t.alertSounds}</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(['Glass', 'Ping', 'Pop', 'Purr', 'Tink'] as const).map((snd) => (
                    <button
                      key={snd}
                      type="button"
                      onClick={() => playAlertSound(snd, settings.volume / 100)}
                      className="px-3 py-2 rounded-lg bg-black/[0.04] dark:bg-white/[0.06] border border-black/10 dark:border-white/10 text-left hover:bg-[var(--mac-accent)] hover:text-white transition-colors"
                    >
                      {snd}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* NETWORK */}
        {pane === 'network' && (
          <div className="max-w-[500px] mx-auto p-6 space-y-4 text-[13px]">
            <div className={`${cardClass} p-5 space-y-2.5`}>
              <div className="flex items-center justify-between">
                <span className="font-semibold flex items-center gap-2">
                  <span className={`w-2.5 h-2.5 rounded-full ${navigator.onLine ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                  Wi-Fi
                </span>
                <span className={navigator.onLine ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-rose-500 font-medium'}>
                  {navigator.onLine ? t.connected : t.offline}
                </span>
              </div>
              <div className="text-neutral-500 border-t border-black/10 dark:border-white/10 pt-2.5">
                {t.connectionLabel}:{' '}
                {(navigator as Navigator & { connection?: { effectiveType?: string } }).connection?.effectiveType?.toUpperCase() ||
                  'Ethernet / Wi-Fi'}
              </div>
            </div>
          </div>
        )}

        {/* USERS & GROUPS — Authentic macOS Catalina Split Pane */}
        {pane === 'users' && (
          <div className="flex-1 min-h-0 flex p-4 gap-3.5 text-[12.5px]">
            {/* Left Sidebar */}
            <div className="w-[210px] shrink-0 flex flex-col rounded-[8px] border border-black/15 dark:border-white/15 bg-white dark:bg-[#1e1e20] overflow-hidden">
              <div className="flex-1 overflow-y-auto mac-scrollbar divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                {/* Current User */}
                <div>
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-500 bg-black/[0.03] dark:bg-white/[0.04]">
                    {ja ? '現在のユーザ' : 'Current User'}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedUserPanel(activeUser.id);
                      setEditingPwUserId(null);
                      setEditingNameId(null);
                      setShowAvatarPicker(false);
                    }}
                    className={`w-full px-2.5 py-2 flex items-center gap-2.5 text-left ${
                      selectedUserPanel === activeUser.id
                        ? 'bg-[var(--mac-accent)] text-white'
                        : 'hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                  >
                    <UserAvatar user={activeUser} sizeClass="w-7 h-7" textClass="text-[11px]" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">{activeUser.fullName || activeUser.username}</div>
                      <div className={`text-[10.5px] truncate ${selectedUserPanel === activeUser.id ? 'text-white/80' : 'text-neutral-500'}`}>
                        {activeUser.isAdmin ? (ja ? '管理者' : 'Admin') : (ja ? '標準' : 'Standard')}
                      </div>
                    </div>
                  </button>
                </div>

                {/* Other Users */}
                {users.filter((u) => u.id !== activeUser.id).length > 0 && (
                  <div>
                    <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-500 bg-black/[0.03] dark:bg-white/[0.04]">
                      {ja ? 'ほかのユーザ' : 'Other Users'}
                    </div>
                    {users
                      .filter((u) => u.id !== activeUser.id)
                      .map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            setSelectedUserPanel(u.id);
                            setEditingPwUserId(null);
                            setEditingNameId(null);
                            setShowAvatarPicker(false);
                          }}
                          className={`w-full px-2.5 py-2 flex items-center gap-2.5 text-left ${
                            selectedUserPanel === u.id
                              ? 'bg-[var(--mac-accent)] text-white'
                              : 'hover:bg-black/5 dark:hover:bg-white/5'
                          }`}
                        >
                          <UserAvatar user={u} sizeClass="w-7 h-7" textClass="text-[11px]" />
                          <div className="min-w-0">
                            <div className="font-medium truncate">{u.fullName || u.username}</div>
                            <div className={`text-[10.5px] truncate ${selectedUserPanel === u.id ? 'text-white/80' : 'text-neutral-500'}`}>
                              {u.isAdmin ? (ja ? '管理者' : 'Admin') : (ja ? '標準' : 'Standard')}
                            </div>
                          </div>
                        </button>
                      ))}
                  </div>
                )}

                {/* Login Options */}
                <button
                  type="button"
                  onClick={() => setSelectedUserPanel('login-options')}
                  className={`w-full px-2.5 py-2.5 flex items-center gap-2.5 text-left ${
                    selectedUserPanel === 'login-options'
                      ? 'bg-[var(--mac-accent)] text-white'
                      : 'hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  <div className="w-7 h-7 rounded-full bg-neutral-200 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-200 flex items-center justify-center shrink-0">
                    <Settings2 className="w-4 h-4" />
                  </div>
                  <div className="font-medium">{ja ? 'ログインオプション' : 'Login Options'}</div>
                </button>
              </div>

              {/* + / - buttons */}
              <div className="h-[28px] shrink-0 border-t border-black/15 dark:border-white/15 bg-[#f4f4f6] dark:bg-[#2a2a2d] flex items-center">
                <button
                  type="button"
                  onClick={() => {
                    setAddUserError('');
                    setShowAddUser(true);
                  }}
                  title={ja ? 'ユーザを追加' : 'Add User'}
                  className="w-7 h-full flex items-center justify-center border-r border-black/12 dark:border-white/12 hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!selectedUser || users.length <= 1 || selectedUser.id === activeUser.id}
                  onClick={() => {
                    if (!selectedUser || users.length <= 1 || selectedUser.id === activeUser.id) return;
                    const removedName = selectedUser.fullName || selectedUser.username;
                    onDeleteUser(selectedUser.id);
                    setSelectedUserPanel(activeUser.id);
                    onShowToast(ja ? `ユーザ「${removedName}」を削除しました` : `Removed user "${removedName}"`);
                  }}
                  title={ja ? '選択したユーザを削除' : 'Delete Selected User'}
                  className="w-7 h-full flex items-center justify-center border-r border-black/12 dark:border-white/12 disabled:opacity-30 hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <div className="flex-1 text-[10.5px] text-neutral-500 px-2 truncate">
                  {users.length} {ja ? 'ユーザ' : users.length === 1 ? 'user' : 'users'}
                </div>
              </div>
            </div>

            {/* Right Detail Pane */}
            <div className="flex-1 min-w-0 rounded-[8px] border border-black/15 dark:border-white/15 bg-white dark:bg-[#2a2a2d] p-5 overflow-y-auto mac-scrollbar">
              {selectedUserPanel === 'login-options' ? (
                <div className="space-y-5">
                  <div className="text-[15px] font-semibold">{ja ? 'ログインオプション' : 'Login Options'}</div>
                  <div className="space-y-3 border-t border-black/10 dark:border-white/10 pt-4">
                    <label className="grid grid-cols-[150px_1fr] items-center gap-3">
                      <span className="text-right font-medium text-neutral-600 dark:text-neutral-300">
                        {ja ? '自動ログイン:' : 'Automatic login:'}
                      </span>
                      <select
                        value={settings.autoLogin !== false ? activeUser.id : 'off'}
                        onChange={(e) => {
                          if (e.target.value === 'off') {
                            onUpdateSettings({ autoLogin: false });
                          } else {
                            onUpdateSettings({ autoLogin: true });
                          }
                        }}
                        className="h-7 px-2 rounded-[5px] bg-white dark:bg-[#3a3a3d] border border-black/15 dark:border-white/15 text-[12px] outline-none"
                      >
                        <option value="off">{ja ? 'オフ' : 'Off'}</option>
                        <option value={activeUser.id}>
                          {activeUser.fullName || activeUser.username}
                          {activeUser.password ? (ja ? ' (パスワードあり)' : ' (password set)') : ''}
                        </option>
                      </select>
                    </label>
                    <p className="text-[11.5px] text-neutral-500 pl-[162px]">
                      {ja
                        ? 'パスワードが空のユーザは、ログイン画面でパスワード欄を表示せず2秒のmacOSスピナーで自動ログインします。'
                        : 'Users without a password skip the password prompt and auto-login with the 2-second macOS circle loader.'}
                    </p>
                  </div>
                  <div className="border-t border-black/10 dark:border-white/10 pt-4 flex flex-wrap items-center gap-2.5">
                    {onRunSetup && (
                      <button
                        type="button"
                        onClick={onRunSetup}
                        className="px-3.5 py-1.5 rounded-[5px] border border-black/15 dark:border-white/15 text-[12px] hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        {t.runSetup}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowResetModal(true)}
                      className="px-3.5 py-1.5 rounded-[5px] bg-rose-600/10 text-rose-600 dark:text-rose-400 border border-rose-500/30 text-[12px] hover:bg-rose-600/20"
                    >
                      {t.resetSystem}
                    </button>
                  </div>
                </div>
              ) : selectedUser ? (
                <div className="space-y-4">
                  <div className="flex items-start gap-4">
                    <button
                      type="button"
                      onClick={() => setShowAvatarPicker((v) => !v)}
                      className="relative group rounded-full ring-2 ring-transparent hover:ring-[var(--mac-accent)] transition-all"
                      title={ja ? 'アイコンを変更' : 'Change picture'}
                    >
                      <UserAvatar user={selectedUser} sizeClass="w-[68px] h-[68px]" textClass="text-[24px]" />
                      <span className="absolute inset-0 rounded-full bg-black/45 opacity-0 group-hover:opacity-100 text-white text-[10px] font-medium flex items-center justify-center transition-opacity">
                        {ja ? '編集' : 'Edit'}
                      </span>
                    </button>

                    <div className="flex-1 min-w-0 space-y-1.5">
                      {editingNameId === selectedUser.id ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (nameDraft.trim()) {
                              onUpdateUser(selectedUser.id, { fullName: nameDraft.trim() });
                              onShowToast(t.accountSaved);
                            }
                            setEditingNameId(null);
                          }}
                          className="flex items-center gap-2"
                        >
                          <input
                            type="text"
                            value={nameDraft}
                            onChange={(e) => setNameDraft(e.target.value)}
                            autoFocus
                            className="h-7 px-2 rounded border border-black/20 dark:border-white/20 bg-white dark:bg-[#1e1e20] text-[13px] outline-none"
                          />
                          <button type="submit" className="px-2.5 py-1 rounded bg-[var(--mac-accent)] text-white text-[11.5px]">
                            {t.save}
                          </button>
                        </form>
                      ) : (
                        <div className="flex items-center gap-2">
                          <div className="text-[17px] font-semibold truncate">
                            {selectedUser.fullName || selectedUser.username}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNameId(selectedUser.id);
                              setNameDraft(selectedUser.fullName || selectedUser.username);
                            }}
                            className="text-[11px] text-[var(--mac-accent)] hover:underline"
                          >
                            {t.rename}
                          </button>
                        </div>
                      )}
                      <div className="text-[11.5px] text-neutral-500">
                        @{selectedUser.username} · {selectedUser.isAdmin ? (ja ? '管理者' : 'Admin') : (ja ? '標準' : 'Standard')}
                      </div>
                      <div className="text-[11.5px]">
                        {selectedUser.password ? (
                          <span className="text-neutral-600 dark:text-neutral-300">
                            {ja ? 'パスワード保護: 有効' : 'Password protection: On'}
                          </span>
                        ) : (
                          <span className="text-emerald-600 dark:text-emerald-400">
                            {ja ? 'パスワードなし（自動ログイン有効）' : 'No password (auto-login enabled)'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Avatar Picker */}
                  {showAvatarPicker && (
                    <div className="p-3 rounded-lg bg-black/[0.04] dark:bg-white/[0.05] border border-black/10 dark:border-white/10 space-y-2.5">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onUpdateUser(selectedUser.id, { avatarStyle: 'sanddollar' })}
                          className={`px-2.5 py-1 rounded text-[11.5px] ${
                            selectedUser.avatarStyle === 'sanddollar'
                              ? 'bg-[var(--mac-accent)] text-white'
                              : 'bg-white dark:bg-[#3a3a3d] border border-black/15 dark:border-white/15'
                          }`}
                        >
                          Sand Dollar
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateUser(selectedUser.id, { avatarStyle: 'initials' })}
                          className={`px-2.5 py-1 rounded text-[11.5px] ${
                            selectedUser.avatarStyle === 'initials'
                              ? 'bg-[var(--mac-accent)] text-white'
                              : 'bg-white dark:bg-[#3a3a3d] border border-black/15 dark:border-white/15'
                          }`}
                        >
                          {ja ? 'イニシャル' : 'Initials'}
                        </button>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        {DEFAULT_USER_AVATAR_COLORS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => onUpdateUser(selectedUser.id, { avatarStyle: 'initials', avatarColor: hex })}
                            className={`w-6 h-6 rounded-full ring-offset-2 dark:ring-offset-[#2a2a2d] ${
                              selectedUser.avatarStyle === 'initials' && selectedUser.avatarColor === hex
                                ? 'ring-2 ring-neutral-500'
                                : ''
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Password Actions */}
                  <div className="border-t border-black/10 dark:border-white/10 pt-3.5 space-y-3">
                    {editingPwUserId === selectedUser.id ? (
                      <form onSubmit={handleSavePassword} className="space-y-2.5 max-w-[300px]">
                        <input
                          type="password"
                          value={pwDraft}
                          onChange={(e) => {
                            setPwDraft(e.target.value);
                            setPwEditError('');
                          }}
                          placeholder={ja ? '新しいパスワード（空欄で解除）' : 'New password (blank to remove)'}
                          className="w-full h-7 px-2.5 rounded border border-black/20 dark:border-white/20 bg-white dark:bg-[#1e1e20] outline-none"
                        />
                        <input
                          type="password"
                          value={pwVerifyDraft}
                          onChange={(e) => {
                            setPwVerifyDraft(e.target.value);
                            setPwEditError('');
                          }}
                          placeholder={t.setupRepeatPw}
                          className="w-full h-7 px-2.5 rounded border border-black/20 dark:border-white/20 bg-white dark:bg-[#1e1e20] outline-none"
                        />
                        {pwEditError && <div className="text-[11px] text-rose-500">{pwEditError}</div>}
                        <div className="flex items-center gap-2">
                          <button type="submit" className="px-3 py-1 rounded bg-[var(--mac-accent)] text-white text-[12px]">
                            {t.saveChanges}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPwUserId(null);
                              setPwEditError('');
                            }}
                            className="px-3 py-1 rounded border border-black/15 dark:border-white/15 text-[12px]"
                          >
                            {t.cancel}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPwUserId(selectedUser.id);
                            setPwDraft('');
                            setPwVerifyDraft('');
                            setPwEditError('');
                          }}
                          className="px-3 py-1 rounded-[5px] border border-black/15 dark:border-white/15 bg-[#f7f7f9] dark:bg-[#3a3a3d] hover:bg-black/5 dark:hover:bg-white/10 text-[12px]"
                        >
                          {selectedUser.password
                            ? ja ? 'パスワードを変更…' : 'Change Password…'
                            : ja ? 'パスワードを設定…' : 'Set Password…'}
                        </button>
                        {selectedUser.password && (
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateUser(selectedUser.id, { password: '' });
                              onShowToast(ja ? 'パスワードを削除しました（自動ログイン有効）' : 'Password removed (auto-login enabled)');
                            }}
                            className="px-3 py-1 rounded-[5px] border border-black/15 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/10 text-[12px]"
                          >
                            {ja ? 'パスワードを削除' : 'Remove Password'}
                          </button>
                        )}
                      </div>
                    )}

                    <PrefToggle
                      checked={selectedUser.isAdmin}
                      onChange={(v) => {
                        if (!v && users.filter((u) => u.isAdmin).length <= 1 && selectedUser.isAdmin) {
                          onShowToast(ja ? '少なくとも1人の管理者が必要です' : 'At least one administrator is required');
                          return;
                        }
                        onUpdateUser(selectedUser.id, { isAdmin: v });
                      }}
                      label={ja ? 'このコンピュータの管理を許可' : 'Allow user to administer this computer'}
                    />

                    <div className="pt-2 flex flex-wrap items-center gap-2">
                      {selectedUser.id !== activeUser.id && (
                        <button
                          type="button"
                          onClick={() => onSwitchUser(selectedUser.id)}
                          className="px-3.5 py-1.5 rounded-[5px] bg-[var(--mac-accent)] text-white text-[12px] font-medium"
                        >
                          {ja ? `「${selectedUser.fullName}」に切り替え` : `Switch to ${selectedUser.fullName}`}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onLockScreen}
                        className="px-3 py-1.5 rounded-[5px] border border-black/15 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/10 text-[12px]"
                      >
                        {t.lockScreen}
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        )}

        {/* ACCESSIBILITY */}
        {pane === 'accessibility' && (
          <div className="max-w-[500px] mx-auto p-6 space-y-4">
            <div className={`${cardClass} p-5 space-y-3`}>
              <PrefToggle checked={increaseContrast} onChange={setIncreaseContrast} label={ja ? 'コントラストを上げる' : 'Increase contrast'} />
              <PrefToggle checked={reduceMotion} onChange={setReduceMotion} label={ja ? '視差効果を減らす' : 'Reduce motion'} />
            </div>
          </div>
        )}

        {/* SOFTWARE UPDATE */}
        {pane === 'update' && (
          <div className="max-w-[520px] mx-auto p-6 space-y-4 text-[13px]">
            <div className={`${cardClass} p-5 flex items-center justify-between gap-4`}>
              <div className="space-y-1">
                <div className="text-[16px] font-semibold">
                  {checkingUpdate ? (ja ? 'アップデートを確認中…' : 'Checking for updates…') : t.upToDate}
                </div>
                <div className="text-neutral-500">Webintosh 10.15 (Build 19A583)</div>
                <div className="text-[11.5px] text-neutral-400">
                  {ja ? `最終確認: ${lastChecked}` : `Last checked: ${lastChecked}`}
                </div>
              </div>
              <button
                type="button"
                disabled={checkingUpdate}
                onClick={() => {
                  setCheckingUpdate(true);
                  window.setTimeout(() => {
                    setCheckingUpdate(false);
                    setLastChecked(new Date().toLocaleTimeString());
                    onShowToast(t.upToDate);
                  }, 1200);
                }}
                className="px-3.5 py-1.5 rounded-[5px] border border-black/15 dark:border-white/15 text-[12px] font-medium hover:bg-black/5 dark:hover:bg-white/10 flex items-center gap-1.5 shrink-0"
              >
                {checkingUpdate && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {ja ? '今すぐ確認' : 'Check Now'}
              </button>
            </div>
          </div>
        )}

        {/* DATE & TIME */}
        {pane === 'datetime' && (
          <div className="max-w-[500px] mx-auto p-6 space-y-4 text-[13px]">
            <div className={`${cardClass} p-5 space-y-4`}>
              <div className="text-[30px] font-light tabular-nums tracking-tight">
                {clockNow.toLocaleTimeString(lang === 'ja' ? 'ja-JP' : 'en-US', {
                  hour12: !use24h,
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </div>
              <div className="text-neutral-500">
                {clockNow.toLocaleDateString(lang === 'ja' ? 'ja-JP' : 'en-US', {
                  weekday: 'long',
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                })}
              </div>
              <div className="text-[12px] text-neutral-500">
                {ja ? '時間帯' : 'Time Zone'}: {Intl.DateTimeFormat().resolvedOptions().timeZone}
              </div>
              <div className="border-t border-black/10 dark:border-white/10 pt-3 space-y-2.5">
                <PrefToggle checked={autoTime} onChange={setAutoTime} label={ja ? '日付と時刻を自動的に設定' : 'Set date and time automatically'} />
                <PrefToggle checked={use24h} onChange={setUse24h} label={ja ? '24時間表示を使用' : 'Use 24-hour clock'} />
              </div>
            </div>
          </div>
        )}

        {/* STARTUP DISK + RESET SYSTEM */}
        {pane === 'startup' && (
          <div className="max-w-[520px] mx-auto p-6 space-y-5 text-[13px]">
            <div className={`${cardClass} p-5 flex items-center gap-4`}>
              <div className="w-16 h-16 rounded-xl bg-gradient-to-b from-neutral-200 to-neutral-400 dark:from-neutral-600 dark:to-neutral-800 border border-black/15 dark:border-white/15 flex items-center justify-center shadow-inner shrink-0">
                <HardDrive className="w-9 h-9 text-neutral-700 dark:text-neutral-200" strokeWidth={1.6} />
              </div>
              <div>
                <div className="text-[15px] font-semibold">Macintosh HD</div>
                <div className="text-neutral-500 text-[12px]">Webintosh 10.15 (Build 19A583)</div>
                <div className="text-[11.5px] text-emerald-600 dark:text-emerald-400 mt-0.5">
                  {ja ? '起動ディスクとして選択中' : 'Currently selected startup disk'}
                </div>
              </div>
            </div>

            <div className={`${cardClass} p-5 space-y-3 border-rose-500/25`}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-[14px] font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                    <RotateCcw className="w-4 h-4" />
                    {t.resetSystem}
                  </div>
                  <p className="text-[12px] text-neutral-500 mt-1 leading-relaxed">
                    {t.resetSystemBody}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowResetModal(true)}
                  className="px-3.5 py-1.5 rounded-[6px] bg-rose-600 hover:bg-rose-700 text-white text-[12px] font-medium shrink-0 transition-colors"
                >
                  {t.resetSystem}
                </button>
              </div>
              {onRunSetup && (
                <div className="border-t border-black/10 dark:border-white/10 pt-3">
                  <button
                    type="button"
                    onClick={onRunSetup}
                    className="px-3 py-1 rounded-[5px] border border-black/15 dark:border-white/15 text-[12px] hover:bg-black/5 dark:hover:bg-white/10"
                  >
                    {t.runSetup}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Add User Modal */}
      {showAddUser && (
        <div className="absolute inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateUser}
            className="w-[380px] max-w-full rounded-[10px] bg-[#f4f4f6] dark:bg-[#2a2a2d] border border-black/20 dark:border-white/20 shadow-2xl p-5 space-y-3 text-[12.5px]"
          >
            <div className="text-[14.5px] font-semibold">{ja ? '新規ユーザアカウント' : 'New User Account'}</div>

            <label className="grid grid-cols-[108px_1fr] items-center gap-2.5">
              <span className="text-right text-neutral-600 dark:text-neutral-300">{ja ? 'アカウント:' : 'New Account:'}</span>
              <select
                value={newIsAdmin ? 'admin' : 'standard'}
                onChange={(e) => setNewIsAdmin(e.target.value === 'admin')}
                className="h-7 px-2 rounded border border-black/15 dark:border-white/15 bg-white dark:bg-[#1e1e20] outline-none"
              >
                <option value="standard">{ja ? '標準' : 'Standard'}</option>
                <option value="admin">{ja ? '管理者' : 'Administrator'}</option>
              </select>
            </label>

            <label className="grid grid-cols-[108px_1fr] items-center gap-2.5">
              <span className="text-right text-neutral-600 dark:text-neutral-300">{t.setupFullName}</span>
              <input
                type="text"
                value={newFullName}
                onChange={(e) => {
                  const val = e.target.value;
                  setNewFullName(val);
                  setNewUsername(val.toLowerCase().replace(/\s+/g, '').replace(/[^a-z0-9._-]/g, ''));
                  setAddUserError('');
                }}
                autoFocus
                className="h-7 px-2 rounded border border-black/15 dark:border-white/15 bg-white dark:bg-[#1e1e20] outline-none"
              />
            </label>

            <label className="grid grid-cols-[108px_1fr] items-center gap-2.5">
              <span className="text-right text-neutral-600 dark:text-neutral-300">{t.setupAccountName}</span>
              <input
                type="text"
                value={newUsername}
                onChange={(e) => {
                  setNewUsername(e.target.value);
                  setAddUserError('');
                }}
                className="h-7 px-2 rounded border border-black/15 dark:border-white/15 bg-white dark:bg-[#1e1e20] outline-none"
              />
            </label>

            <label className="grid grid-cols-[108px_1fr] items-center gap-2.5">
              <span className="text-right text-neutral-600 dark:text-neutral-300">{t.setupPassword}</span>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  setAddUserError('');
                }}
                placeholder={ja ? '空欄で自動ログイン' : 'Optional (blank = auto-login)'}
                className="h-7 px-2 rounded border border-black/15 dark:border-white/15 bg-white dark:bg-[#1e1e20] outline-none"
              />
            </label>

            <label className="grid grid-cols-[108px_1fr] items-center gap-2.5">
              <span className="text-right text-neutral-600 dark:text-neutral-300">{t.setupVerify}</span>
              <input
                type="password"
                value={newVerify}
                onChange={(e) => {
                  setNewVerify(e.target.value);
                  setAddUserError('');
                }}
                placeholder={t.setupRepeatPw}
                className="h-7 px-2 rounded border border-black/15 dark:border-white/15 bg-white dark:bg-[#1e1e20] outline-none"
              />
            </label>

            <div className="grid grid-cols-[108px_1fr] items-center gap-2.5 pt-1">
              <span className="text-right text-neutral-600 dark:text-neutral-300">{ja ? 'カラー:' : 'Avatar:'}</span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {DEFAULT_USER_AVATAR_COLORS.slice(0, 6).map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => {
                      setNewAvatarStyle('initials');
                      setNewAvatarColor(hex);
                    }}
                    className={`w-5 h-5 rounded-full ${newAvatarStyle === 'initials' && newAvatarColor === hex ? 'ring-2 ring-neutral-500 ring-offset-1 dark:ring-offset-[#2a2a2d]' : ''}`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>

            {addUserError && <div className="text-[11.5px] text-rose-500 text-center">{addUserError}</div>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowAddUser(false);
                  setAddUserError('');
                }}
                className="px-3.5 py-1 rounded-[5px] border border-black/15 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/10"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                className="px-4 py-1 rounded-[5px] bg-[var(--mac-accent)] text-white font-medium"
              >
                {ja ? 'ユーザを作成' : 'Create User'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset System Confirmation Modal */}
      {showResetModal && (
        <div className="absolute inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-[360px] max-w-full rounded-[12px] bg-[#f4f4f6] dark:bg-[#2a2a2d] border border-black/20 dark:border-white/20 shadow-2xl p-6 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-600/15 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <RotateCcw className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-[15px] font-semibold">{t.resetSystemTitle}</h3>
              <p className="text-[12px] text-neutral-500 dark:text-neutral-400 mt-1.5 leading-relaxed">
                {t.resetSystemBody}
              </p>
            </div>
            <div className="flex items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowResetModal(false)}
                className="flex-1 py-1.5 rounded-[6px] border border-black/15 dark:border-white/15 text-[12.5px] font-medium hover:bg-black/5 dark:hover:bg-white/10"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowResetModal(false);
                  onResetSystem();
                }}
                className="flex-1 py-1.5 rounded-[6px] bg-rose-600 hover:bg-rose-700 text-white text-[12.5px] font-medium"
              >
                {t.eraseAndReset}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
