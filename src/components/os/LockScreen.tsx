import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { UserAccount } from '../../types/os';
import { I18N, LangCode } from '../../utils/i18n';

interface LockScreenProps {
  mode: 'locked' | 'sleeping' | null;
  lang: LangCode;
  users: UserAccount[];
  activeUserId: string;
  autoLogin?: boolean;
  onUnlock: (userId: string) => void;
}

export const MacSpinner: React.FC<{ size?: number; className?: string }> = ({
  size = 24,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 28 28"
    className={className}
    aria-label="Logging in"
    role="status"
  >
    {Array.from({ length: 12 }).map((_, i) => (
      <rect
        key={i}
        x="12.7"
        y="2"
        width="2.6"
        height="7"
        rx="1.3"
        fill="#ffffff"
        transform={`rotate(${i * 30} 14 14)`}
        className="mac-spinner-blade"
        style={{ animationDelay: `${-(1 - i / 12) * 0.85}s` }}
      />
    ))}
  </svg>
);

export const UserAvatar: React.FC<{
  user: UserAccount;
  sizeClass?: string;
  textClass?: string;
}> = ({ user, sizeClass = 'w-[88px] h-[88px]', textClass = 'text-[30px]' }) => {
  if (user.avatarStyle === 'initials') {
    const parts = (user.fullName || user.username || 'U').trim().split(/\s+/);
    const initials =
      parts.length >= 2
        ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
        : (user.fullName || user.username || 'U').slice(0, 2).toUpperCase();
    return (
      <div
        className={`${sizeClass} rounded-full flex items-center justify-center font-semibold text-white tracking-tight select-none shrink-0`}
        style={{
          background: `radial-gradient(circle at 32% 28%, ${user.avatarColor}ee, ${user.avatarColor} 58%, #0a0a0c 135%)`,
        }}
      >
        <span className={textClass}>{initials}</span>
      </div>
    );
  }

  return (
    <div className={`${sizeClass} rounded-full overflow-hidden shrink-0`}>
      <svg viewBox="0 0 100 100" className="w-full h-full">
        <defs>
          <radialGradient id={`sandBg-${user.id}`} cx="50%" cy="50%" r="55%">
            <stop offset="68%" stopColor="#9d7b56" />
            <stop offset="86%" stopColor="#7a5e40" />
            <stop offset="100%" stopColor="#56412b" />
          </radialGradient>
          <radialGradient id={`shellGrad-${user.id}`} cx="42%" cy="38%" r="60%">
            <stop offset="0%" stopColor="#fbfaf5" />
            <stop offset="72%" stopColor="#e8e2d1" />
            <stop offset="100%" stopColor="#c7bea8" />
          </radialGradient>
        </defs>
        <circle cx="50" cy="50" r="50" fill={`url(#sandBg-${user.id})`} />
        {[
          [14, 28], [22, 16], [78, 18], [86, 36], [82, 74], [68, 86], [28, 84], [14, 62],
          [48, 10], [90, 52], [44, 90], [10, 46], [35, 11], [66, 12], [87, 62], [18, 74],
        ].map(([cx, cy], i) => (
          <circle
            key={i}
            cx={cx}
            cy={cy}
            r={i % 3 === 0 ? 2.2 : 1.5}
            fill={i % 2 === 0 ? '#b79772' : '#4a3622'}
            opacity="0.7"
          />
        ))}
        <circle cx="50" cy="50" r="36" fill={`url(#shellGrad-${user.id})`} stroke="#a89e88" strokeWidth="1" />
        {[0, 72, 144, 216, 288].map((deg) => (
          <g key={deg} transform={`rotate(${deg} 50 50)`}>
            <ellipse cx="50" cy="31" rx="4.2" ry="11.5" fill="none" stroke="#857c68" strokeWidth="1.5" opacity="0.82" />
            <line
              x1="50"
              y1="22"
              x2="50"
              y2="39"
              stroke="#6f6653"
              strokeWidth="0.9"
              strokeDasharray="1.5 1.8"
              opacity="0.6"
            />
          </g>
        ))}
        <circle cx="50" cy="49" r="2.2" fill="#5e5544" />
        <ellipse cx="50" cy="70" rx="1.6" ry="5.2" fill="#5a5140" opacity="0.85" />
        <ellipse cx="32" cy="52" rx="1.4" ry="4.4" fill="#6d6452" opacity="0.65" transform="rotate(14 32 52)" />
        <ellipse cx="68" cy="52" rx="1.4" ry="4.4" fill="#6d6452" opacity="0.65" transform="rotate(-14 68 52)" />
      </svg>
    </div>
  );
};

export const LockScreen: React.FC<LockScreenProps> = ({
  mode,
  lang,
  users,
  activeUserId,
  autoLogin = true,
  onUnlock,
}) => {
  const t = I18N[lang];
  const fallbackUser: UserAccount = {
    id: 'user-default',
    fullName: 'macworld',
    username: 'macworld',
    password: '',
    isAdmin: true,
    avatarColor: '#007aff',
    avatarStyle: 'sanddollar',
  };
  const safeUsers = users.length > 0 ? users : [fallbackUser];

  const [selectedUserId, setSelectedUserId] = useState(activeUserId || safeUsers[0].id);
  const [password, setPassword] = useState('');
  const [view, setView] = useState<'prompt' | 'picker'>('prompt');
  const [loggingIn, setLoggingIn] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [shakeKey, setShakeKey] = useState(0);

  const timerRef = useRef<number | null>(null);
  const onUnlockRef = useRef(onUnlock);
  onUnlockRef.current = onUnlock;

  const clearLoginTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const startLoginSequence = (userId: string) => {
    clearLoginTimer();
    setErrorMsg('');
    setPassword('');
    setSelectedUserId(userId);
    setView('prompt');
    setLoggingIn(true);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setLoggingIn(false);
      onUnlockRef.current(userId);
    }, 2000);
  };

  // Initialize when entering locked mode
  const prevModeRef = useRef<'locked' | 'sleeping' | null>(null);
  useEffect(() => {
    if (mode === 'locked' && prevModeRef.current !== 'locked') {
      const targetUser = safeUsers.find((u) => u.id === activeUserId) || safeUsers[0];
      setSelectedUserId(targetUser.id);
      setPassword('');
      setErrorMsg('');
      setView('prompt');
      if (!targetUser.password && autoLogin) {
        startLoginSequence(targetUser.id);
      } else {
        setLoggingIn(false);
      }
    } else if (mode !== 'locked') {
      clearLoginTimer();
      setLoggingIn(false);
    }
    prevModeRef.current = mode;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, activeUserId, autoLogin]);

  useEffect(() => {
    return () => clearLoginTimer();
  }, []);

  if (!mode) return null;

  if (mode === 'sleeping') {
    return (
      <div
        onClick={() => {
          const targetUser = safeUsers.find((u) => u.id === activeUserId) || safeUsers[0];
          if (!targetUser.password) {
            onUnlock(targetUser.id);
          } else {
            onUnlock(targetUser.id);
          }
        }}
        className="fixed inset-0 z-[1200] bg-black flex flex-col items-center justify-center cursor-pointer animate-mac-fade-in"
      />
    );
  }

  const selectedUser = safeUsers.find((u) => u.id === selectedUserId) || safeUsers[0];
  const hasPassword = Boolean(selectedUser.password && selectedUser.password.length > 0);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (loggingIn) return;
    if (!hasPassword) {
      startLoginSequence(selectedUser.id);
      return;
    }
    if (password !== selectedUser.password) {
      setErrorMsg(t.incorrectPassword);
      setPassword('');
      setShakeKey((k) => k + 1);
      return;
    }
    startLoginSequence(selectedUser.id);
  };

  // Multi-user picker view (pure black, NO credit text on login screen)
  if (view === 'picker') {
    return (
      <div className="fixed inset-0 z-[1200] bg-black flex flex-col items-center justify-center text-white animate-mac-fade-in select-none px-6">
        <div className="flex flex-wrap items-center justify-center gap-10">
          {safeUsers.map((user) => (
            <button
              key={user.id}
              type="button"
              onClick={() => {
                setSelectedUserId(user.id);
                setPassword('');
                setErrorMsg('');
                if (!user.password) {
                  // Passwordless user: NEVER show password box — immediately show 2s macOS circle loader & login
                  startLoginSequence(user.id);
                } else {
                  setView('prompt');
                }
              }}
              className="group flex flex-col items-center focus:outline-none cursor-pointer"
            >
              <div className="rounded-full shadow-[0_6px_24px_rgba(0,0,0,0.85)] ring-1 ring-white/10 transition-transform duration-150 group-hover:scale-105 group-active:scale-95">
                <UserAvatar user={user} sizeClass="w-[88px] h-[88px]" textClass="text-[28px]" />
              </div>
              <div className="mt-3.5 text-[14px] font-medium tracking-[-0.01em] text-white/95 group-hover:text-white">
                {user.fullName || user.username}
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[1200] bg-black flex flex-col items-center justify-between py-10 text-white animate-mac-fade-in select-none">
      <div className="h-12" />

      <form onSubmit={handleSubmit} className="flex flex-col items-center -mt-12">
        <div className="rounded-full shadow-[0_6px_24px_rgba(0,0,0,0.85)] ring-1 ring-white/10">
          <UserAvatar user={selectedUser} sizeClass="w-[88px] h-[88px]" textClass="text-[28px]" />
        </div>

        <div className="mt-3.5 text-[14px] font-medium tracking-[-0.01em] text-white/95">
          {selectedUser.fullName || selectedUser.username}
        </div>

        {/* Either 2-second macOS 12-spoke circle loader OR password input (never shown for passwordless users) */}
        <div className="mt-5 min-h-[36px] flex flex-col items-center justify-center">
          {loggingIn || !hasPassword ? (
            <div className="flex flex-col items-center gap-2.5">
              {loggingIn ? (
                <MacSpinner size={24} />
              ) : (
                <button
                  type="submit"
                  className="px-5 py-1.5 rounded-full bg-white/[0.16] hover:bg-white/[0.24] border border-white/[0.2] text-[12.5px] font-medium text-white transition-colors"
                >
                  {lang === 'ja' ? 'ログイン' : 'Log In'}
                </button>
              )}
            </div>
          ) : (
            <div
              key={shakeKey}
              className={`relative w-[188px] h-[28px] flex items-center rounded-[4px] bg-white/[0.18] border border-white/[0.14] focus-within:bg-white/[0.24] focus-within:border-white/30 transition-colors ${
                errorMsg ? 'animate-mac-shake border-rose-400/70' : ''
              }`}
            >
              <input
                type="password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errorMsg) setErrorMsg('');
                }}
                placeholder={t.enterPassword}
                autoFocus
                className="w-full h-full bg-transparent px-2.5 pr-7 text-[12.5px] text-white placeholder:text-white/55 outline-none"
              />
              {password.length > 0 && (
                <button
                  type="submit"
                  aria-label="Log in"
                  className="absolute right-1.5 w-[18px] h-[18px] rounded-full border border-white/60 hover:bg-white/20 flex items-center justify-center"
                >
                  <ArrowRight className="w-2.5 h-2.5 text-white" />
                </button>
              )}
            </div>
          )}
        </div>

        {errorMsg && !loggingIn && <div className="mt-2 text-[11px] text-rose-400">{errorMsg}</div>}
      </form>

      <button
        type="button"
        onClick={() => {
          clearLoginTimer();
          setLoggingIn(false);
          setPassword('');
          setErrorMsg('');
          setView('picker');
        }}
        className="group flex flex-col items-center gap-2 focus:outline-none cursor-pointer"
      >
        <div className="w-[34px] h-[34px] rounded-full border border-white/80 group-hover:bg-white/15 flex items-center justify-center transition-colors">
          <X className="w-4 h-4 text-white" strokeWidth={1.8} />
        </div>
        <span className="text-[12px] font-medium text-white/90 group-hover:text-white">
          {safeUsers.length > 1 ? (lang === 'ja' ? 'ユーザを切り替える' : 'Switch User') : t.cancel}
        </span>
      </button>
    </div>
  );
};
