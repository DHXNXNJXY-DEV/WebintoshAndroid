import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Globe,
  Languages,
  Loader2,
  Lock,
  ShieldCheck,
  UserRound,
  Wifi,
} from 'lucide-react';
import { OSSettings } from '../../types/os';
import {
  getLangSettingValue,
  I18N,
  LangCode,
  normalizeLang,
  SUPPORTED_LANGUAGES,
} from '../../utils/i18n';

interface SetupAssistantProps {
  visible: boolean;
  initialSettings: OSSettings;
  onUpdateSettings: (patch: Partial<OSSettings>) => void;
  onComplete: (finalPatch: Partial<OSSettings>) => void;
}

type StepId = 'welcome' | 'language' | 'wifi' | 'privacy' | 'account' | 'look' | 'finishing';

const STEP_ORDER: StepId[] = [
  'welcome',
  'language',
  'wifi',
  'privacy',
  'account',
  'look',
  'finishing',
];

export const SetupAssistant: React.FC<SetupAssistantProps> = ({
  visible,
  initialSettings,
  onUpdateSettings,
  onComplete,
}) => {
  const [step, setStep] = useState<StepId>('welcome');
  const [country, setCountry] = useState<'United States' | 'Japan'>(
    initialSettings.country === 'Japan' ? 'Japan' : 'United States'
  );
  const [langCode, setLangCode] = useState<LangCode>(() => normalizeLang(initialSettings.language));
  const [selectedNetwork, setSelectedNetwork] = useState<'current' | 'offline'>(
    navigator.onLine ? 'current' : 'offline'
  );
  const [fullName, setFullName] = useState(initialSettings.username || 'macworld');
  const [accountName, setAccountName] = useState(initialSettings.username || 'macworld');
  const [password, setPassword] = useState('');
  const [verifyPassword, setVerifyPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [look, setLook] = useState<'light' | 'dark'>(initialSettings.theme || 'dark');

  const wasVisibleRef = useRef(false);
  const initialSettingsRef = useRef(initialSettings);
  initialSettingsRef.current = initialSettings;

  useEffect(() => {
    if (visible && !wasVisibleRef.current) {
      const s = initialSettingsRef.current;
      setStep('welcome');
      setCountry(s.country === 'Japan' ? 'Japan' : 'United States');
      setLangCode(normalizeLang(s.language));
      setFullName(s.username || 'macworld');
      setAccountName(s.username || 'macworld');
      setPassword('');
      setVerifyPassword('');
      setPasswordError('');
      setLook(s.theme || 'dark');
    }
    wasVisibleRef.current = visible;
  }, [visible]);

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!visible || step !== 'finishing') return;
    const cleanFullName = fullName.trim() || accountName.trim() || 'macworld';
    const cleanAccount =
      accountName
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, '') ||
      cleanFullName
        .toLowerCase()
        .replace(/[^a-z0-9._-]/g, '') ||
      'macworld';
    const timer = window.setTimeout(() => {
      const existingUsers = initialSettingsRef.current.users;
      const primaryId = existingUsers?.[0]?.id || 'user-default';
      const updatedUsers = [
        {
          id: primaryId,
          fullName: cleanFullName,
          username: cleanAccount,
          password,
          isAdmin: true,
          avatarColor: '#007aff',
          avatarStyle: 'sanddollar' as const,
        },
        ...(existingUsers ? existingUsers.slice(1) : []),
      ];
      onCompleteRef.current({
        country,
        language: getLangSettingValue(langCode),
        username: cleanAccount,
        loginPassword: password,
        theme: look,
        wallpaper: 'solid-black',
        setupComplete: true,
        users: updatedUsers,
        activeUserId: primaryId,
        autoLogin: password.length === 0,
      });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [visible, step, accountName, fullName, country, langCode, password, look]);

  if (!visible) return null;

  const t = I18N[langCode];
  const currentIdx = STEP_ORDER.indexOf(step);
  const selectedLangObj = SUPPORTED_LANGUAGES.find((l) => l.code === langCode) || SUPPORTED_LANGUAGES[0];
  const connectionType =
    (navigator as Navigator & { connection?: { effectiveType?: string } }).connection?.effectiveType?.toUpperCase() ||
    'Wi-Fi';

  const countries = [
    { id: 'United States' as const, label: t.countryUS },
    { id: 'Japan' as const, label: t.countryJP },
  ];

  const handleSelectLanguage = (code: LangCode) => {
    setLangCode(code);
    onUpdateSettings({ language: getLangSettingValue(code) });
  };

  const handleNext = () => {
    if (step === 'account') {
      if (password !== verifyPassword) {
        setPasswordError(t.setupPwMismatch);
        return;
      }
      setPasswordError('');
    }
    if (currentIdx < STEP_ORDER.length - 1) {
      setStep(STEP_ORDER[currentIdx + 1]);
    }
  };

  const handleBack = () => {
    if (currentIdx > 0 && step !== 'finishing') {
      setStep(STEP_ORDER[currentIdx - 1]);
    }
  };

  const isLight = look === 'light';

  return (
    <div className="fixed inset-0 z-[1300] bg-black flex items-center justify-center p-4 select-none animate-mac-fade-in">
      <div
        className={`w-[740px] max-w-[96%] h-[516px] max-h-[90%] rounded-[11px] overflow-hidden flex flex-col border transition-colors duration-200 ${
          isLight
            ? 'bg-[#f4f4f6] text-neutral-900 border-black/15 shadow-[0_32px_90px_rgba(0,0,0,0.75)]'
            : 'bg-[#252528] text-neutral-100 border-white/15 shadow-[0_32px_90px_rgba(0,0,0,0.92)]'
        }`}
      >
        {/* Minimal macOS traffic lights bar */}
        <div className="h-[34px] shrink-0 flex items-center px-3.5 gap-2">
          <span className={`w-3 h-3 rounded-full ${isLight ? 'bg-black/15' : 'bg-white/15'}`} />
          <span className={`w-3 h-3 rounded-full ${isLight ? 'bg-black/15' : 'bg-white/15'}`} />
          <span className={`w-3 h-3 rounded-full ${isLight ? 'bg-black/15' : 'bg-white/15'}`} />
        </div>

        {/* Main Content */}
        <div className="flex-1 min-h-0 px-10 pb-4 flex flex-col overflow-y-auto mac-scrollbar">
          {step === 'welcome' && (
            <div className="flex-1 flex flex-col items-center justify-center">
              <div className="w-12 h-12 rounded-2xl bg-sky-500/15 text-[#007aff] flex items-center justify-center mb-3">
                <Globe className="w-7 h-7" strokeWidth={1.6} />
              </div>
              <h1 className="text-[24px] font-semibold tracking-tight">{t.setupWelcome}</h1>
              <p className={`text-[13px] mt-1 mb-6 ${isLight ? 'text-neutral-600' : 'text-neutral-400'}`}>
                {t.setupWelcomeSub}
              </p>

              <div
                className={`w-full max-w-[440px] rounded-[7px] border overflow-hidden divide-y ${
                  isLight
                    ? 'bg-white border-black/15 divide-black/10'
                    : 'bg-[#1c1c1e] border-white/12 divide-white/10'
                }`}
              >
                {countries.map((c) => {
                  const active = country === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setCountry(c.id);
                        handleSelectLanguage(c.id === 'Japan' ? 'ja' : 'en');
                      }}
                      onDoubleClick={handleNext}
                      className={`w-full px-4 py-3 text-left text-[14px] flex items-center justify-between transition-colors ${
                        active
                          ? 'bg-[#007aff] text-white font-medium'
                          : isLight
                          ? 'hover:bg-black/5'
                          : 'hover:bg-white/5'
                      }`}
                    >
                      <span>{c.label}</span>
                      {active && <Check className="w-4 h-4" strokeWidth={2.5} />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 'language' && (
            <div className="flex-1 flex flex-col items-center justify-center">
              <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 text-[#007aff] flex items-center justify-center mb-3">
                <Languages className="w-7 h-7" strokeWidth={1.6} />
              </div>
              <h1 className="text-[24px] font-semibold tracking-tight text-center">{t.setupLangTitle}</h1>
              <p className={`text-[13px] mt-1 mb-6 text-center max-w-[480px] ${isLight ? 'text-neutral-600' : 'text-neutral-400'}`}>
                {t.setupLangSub}
              </p>

              <div
                className={`w-full max-w-[440px] rounded-[7px] border overflow-hidden divide-y ${
                  isLight
                    ? 'bg-white border-black/15 divide-black/10'
                    : 'bg-[#1c1c1e] border-white/12 divide-white/10'
                }`}
              >
                {SUPPORTED_LANGUAGES.map((l) => {
                  const active = langCode === l.code;
                  return (
                    <button
                      key={l.code}
                      type="button"
                      onClick={() => handleSelectLanguage(l.code)}
                      className={`w-full px-4 py-3 text-left text-[14px] flex items-center justify-between ${
                        active
                          ? 'bg-[#007aff] text-white font-medium'
                          : isLight
                          ? 'hover:bg-black/5'
                          : 'hover:bg-white/5'
                      }`}
                    >
                      <span>{l.nativeLabel}</span>
                      <div className="flex items-center gap-2">
                        <span className={`text-[12px] ${active ? 'text-white/85' : 'text-neutral-500'}`}>
                          {l.keyboard}
                        </span>
                        {active && <Check className="w-4 h-4" strokeWidth={2.5} />}
                      </div>
                    </button>
                  );
                })}
              </div>
              <div className={`mt-4 text-[11.5px] ${isLight ? 'text-neutral-500' : 'text-neutral-400'}`}>
                {t.region}: {country === 'Japan' ? t.countryJP : t.countryUS} · {t.inputSource}: {selectedLangObj.keyboard}
              </div>
            </div>
          )}

          {step === 'wifi' && (
            <div className="flex-1 flex flex-col items-center justify-center">
              <div className="w-12 h-12 rounded-2xl bg-sky-500/15 text-[#007aff] flex items-center justify-center mb-3">
                <Wifi className="w-7 h-7" strokeWidth={1.6} />
              </div>
              <h1 className="text-[24px] font-semibold tracking-tight text-center">{t.setupWifiTitle}</h1>
              <p className={`text-[13px] mt-1 mb-5 text-center max-w-[460px] ${isLight ? 'text-neutral-600' : 'text-neutral-400'}`}>
                {t.setupWifiSub}
              </p>

              <div
                className={`w-full max-w-[440px] rounded-[7px] border overflow-hidden divide-y ${
                  isLight
                    ? 'bg-white border-black/15 divide-black/10'
                    : 'bg-[#1c1c1e] border-white/12 divide-white/10'
                }`}
              >
                {[
                  {
                    id: 'current' as const,
                    title: t.setupCurrentNet,
                    subtitle: navigator.onLine ? `${t.connected} · ${connectionType}` : t.offline,
                    secure: true,
                  },
                  {
                    id: 'offline' as const,
                    title: t.setupDoNotConnect,
                    subtitle: t.setupOfflineSub,
                    secure: false,
                  },
                ].map((net) => {
                  const active = selectedNetwork === net.id;
                  return (
                    <button
                      key={net.id}
                      type="button"
                      onClick={() => setSelectedNetwork(net.id)}
                      className={`w-full px-4 py-3 text-left flex items-center justify-between ${
                        active
                          ? 'bg-[#007aff] text-white'
                          : isLight
                          ? 'hover:bg-black/5'
                          : 'hover:bg-white/5'
                      }`}
                    >
                      <div>
                        <div className="text-[13px] font-medium">{net.title}</div>
                        <div className={`text-[11.5px] ${active ? 'text-white/80' : 'text-neutral-500'}`}>
                          {net.subtitle}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {net.secure && <Lock className="w-3.5 h-3.5 opacity-80" />}
                        {active && <Check className="w-4 h-4" strokeWidth={2.5} />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 'privacy' && (
            <div className="flex-1 flex flex-col items-center justify-center max-w-[520px] mx-auto text-center">
              <div className="w-16 h-16 rounded-2xl bg-[#007aff]/15 text-[#007aff] flex items-center justify-center mb-5">
                <ShieldCheck className="w-9 h-9" strokeWidth={1.6} />
              </div>
              <h1 className="text-[24px] font-semibold tracking-tight">{t.setupPrivacyTitle}</h1>
              <p className={`text-[13.5px] leading-relaxed mt-3 ${isLight ? 'text-neutral-600' : 'text-neutral-300'}`}>
                {t.setupPrivacyBody}
              </p>
              <div className={`mt-5 text-[12px] ${isLight ? 'text-neutral-500' : 'text-neutral-400'}`}>
                {t.setupPrivacyHint}
              </div>
            </div>
          )}

          {step === 'account' && (
            <div className="flex-1 flex flex-col items-center justify-center">
              <div className="w-12 h-12 rounded-2xl bg-[#007aff]/15 text-[#007aff] flex items-center justify-center mb-3">
                <UserRound className="w-7 h-7" strokeWidth={1.6} />
              </div>
              <h1 className="text-[24px] font-semibold tracking-tight text-center">{t.setupAccountTitle}</h1>
              <p className={`text-[13px] mt-1 mb-5 text-center max-w-[460px] ${isLight ? 'text-neutral-600' : 'text-neutral-400'}`}>
                {t.setupAccountSub}
              </p>

              <div className="w-full max-w-[430px] space-y-3 text-[13px]">
                <label className="grid grid-cols-[130px_1fr] items-center gap-3">
                  <span className="text-right font-medium">{t.setupFullName}</span>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFullName(val);
                      setAccountName(val.toLowerCase().replace(/\s+/g, '').replace(/[^a-z0-9._-]/g, ''));
                    }}
                    className={`h-8 px-2.5 rounded-[5px] border outline-none focus:border-[#007aff] ${
                      isLight
                        ? 'bg-white border-black/20 text-neutral-900'
                        : 'bg-[#1c1c1e] border-white/15 text-white'
                    }`}
                  />
                </label>

                <label className="grid grid-cols-[130px_1fr] items-center gap-3">
                  <span className="text-right font-medium">{t.setupAccountName}</span>
                  <input
                    type="text"
                    value={accountName}
                    onChange={(e) => setAccountName(e.target.value)}
                    placeholder="macworld"
                    className={`h-8 px-2.5 rounded-[5px] border outline-none focus:border-[#007aff] ${
                      isLight
                        ? 'bg-white border-black/20 text-neutral-900'
                        : 'bg-[#1c1c1e] border-white/15 text-white'
                    }`}
                  />
                </label>

                <label className="grid grid-cols-[130px_1fr] items-center gap-3">
                  <span className="text-right font-medium">{t.setupPassword}</span>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setPasswordError('');
                    }}
                    placeholder={t.setupOptional}
                    className={`h-8 px-2.5 rounded-[5px] border outline-none focus:border-[#007aff] ${
                      isLight
                        ? 'bg-white border-black/20 text-neutral-900'
                        : 'bg-[#1c1c1e] border-white/15 text-white'
                    }`}
                  />
                </label>

                <label className="grid grid-cols-[130px_1fr] items-center gap-3">
                  <span className="text-right font-medium">{t.setupVerify}</span>
                  <input
                    type="password"
                    value={verifyPassword}
                    onChange={(e) => {
                      setVerifyPassword(e.target.value);
                      setPasswordError('');
                    }}
                    placeholder={t.setupRepeatPw}
                    className={`h-8 px-2.5 rounded-[5px] border outline-none focus:border-[#007aff] ${
                      isLight
                        ? 'bg-white border-black/20 text-neutral-900'
                        : 'bg-[#1c1c1e] border-white/15 text-white'
                    }`}
                  />
                </label>

                {passwordError && (
                  <div className="grid grid-cols-[130px_1fr] gap-3">
                    <div />
                    <div className="text-[12px] text-rose-500">{passwordError}</div>
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 'look' && (
            <div className="flex-1 flex flex-col items-center justify-center">
              <h1 className="text-[24px] font-semibold tracking-tight">{t.setupLookTitle}</h1>
              <p className={`text-[13px] mt-1 mb-7 text-center ${isLight ? 'text-neutral-600' : 'text-neutral-400'}`}>
                {t.setupLookSub}
              </p>

              <div className="flex items-center gap-8">
                {(['dark', 'light'] as const).map((mode) => {
                  const active = look === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        setLook(mode);
                        onUpdateSettings({ theme: mode });
                      }}
                      className="flex flex-col items-center gap-2.5 focus:outline-none"
                    >
                      <div
                        className={`w-[168px] h-[108px] rounded-[9px] p-2.5 border-2 transition-all flex flex-col justify-between bg-black ${
                          active ? 'border-[#007aff] scale-[1.03]' : 'border-white/15 hover:border-white/35'
                        }`}
                      >
                        <div
                          className={`w-[78%] h-[58%] rounded-[5px] border overflow-hidden shadow-md ${
                            mode === 'light'
                              ? 'bg-[#f4f4f6] border-black/15'
                              : 'bg-[#2c2c2f] border-white/15'
                          }`}
                        >
                          <div
                            className={`h-3 px-1.5 flex items-center gap-1 ${
                              mode === 'light' ? 'bg-[#e3e3e6]' : 'bg-[#3a3a3d]'
                            }`}
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-[#ff5f57]" />
                            <span className="w-1.5 h-1.5 rounded-full bg-[#febc2e]" />
                            <span className="w-1.5 h-1.5 rounded-full bg-[#28c840]" />
                          </div>
                        </div>
                        <div className="self-center w-16 h-2 rounded-full bg-white/25" />
                      </div>
                      <span className={`text-[13px] font-medium ${active ? 'text-[#007aff]' : ''}`}>
                        {mode === 'dark' ? t.dark : t.light}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 'finishing' && (
            <div className="flex-1 flex flex-col items-center justify-center text-center">
              <Loader2 className="w-10 h-10 text-[#007aff] animate-spin mb-5" strokeWidth={1.8} />
              <h1 className="text-[22px] font-semibold tracking-tight">{t.setupFinishingTitle}</h1>
              <p className={`text-[13px] mt-1.5 ${isLight ? 'text-neutral-600' : 'text-neutral-400'}`}>
                {t.setupFinishingSub(accountName.trim() || fullName.trim() || 'macworld')}
              </p>
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div
          className={`h-[54px] shrink-0 px-6 border-t flex items-center justify-between ${
            isLight ? 'border-black/10 bg-[#ececef]' : 'border-white/10 bg-[#202023]'
          }`}
        >
          <button
            type="button"
            disabled={currentIdx === 0 || step === 'finishing'}
            onClick={handleBack}
            className={`px-4 py-1.5 rounded-[6px] text-[13px] font-medium border transition-colors ${
              currentIdx === 0 || step === 'finishing'
                ? 'opacity-35 cursor-default'
                : isLight
                ? 'bg-white border-black/15 hover:bg-neutral-50'
                : 'bg-white/10 border-white/15 hover:bg-white/15'
            }`}
          >
            {t.back}
          </button>

          <div className="flex items-center gap-1.5">
            {STEP_ORDER.slice(0, -1).map((id) => (
              <span
                key={id}
                className={`w-1.5 h-1.5 rounded-full transition-colors ${
                  step === id ? 'bg-[#007aff]' : isLight ? 'bg-black/15' : 'bg-white/20'
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            disabled={step === 'finishing'}
            onClick={handleNext}
            className={`px-5 py-1.5 rounded-[6px] text-[13px] font-medium text-white bg-[#007aff] transition-colors ${
              step === 'finishing' ? 'opacity-40 cursor-default' : 'hover:bg-[#0066d6]'
            }`}
          >
            {step === 'finishing' ? t.pleaseWait : t.continueBtn}
          </button>
        </div>
      </div>
    </div>
  );
};
