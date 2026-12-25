import React, { useEffect, useState } from 'react';
import { LangCode } from '../../utils/i18n';

interface DisclaimerSheetProps {
  open: boolean;
  lang: LangCode;
  onDismiss: () => void;
}

const MacCautionIcon: React.FC = () => (
  <svg
    width="48"
    height="48"
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="shrink-0 drop-shadow-[0_3px_6px_rgba(0,0,0,0.16)]"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="macCautionGrad" x1="32" y1="7" x2="32" y2="57" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#ffe35e" />
        <stop offset="55%" stopColor="#ffc81f" />
        <stop offset="100%" stopColor="#efa000" />
      </linearGradient>
    </defs>
    <path
      d="M27.8 9.8c1.8-3.2 6.6-3.2 8.4 0l21.6 38.4c1.8 3.2-.5 7.2-4.2 7.2H10.4c-3.7 0-6-4-4.2-7.2L27.8 9.8Z"
      fill="url(#macCautionGrad)"
      stroke="#c78500"
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <path
      d="M32 13.5L53 50.6H11L32 13.5Z"
      stroke="rgba(255,255,255,0.5)"
      strokeWidth="1.2"
      strokeLinejoin="round"
    />
    <rect x="29.6" y="23.5" width="4.8" height="16.5" rx="2.4" fill="#332600" />
    <circle cx="32" cy="45.8" r="2.7" fill="#332600" />
  </svg>
);

// Matches menu bar (480ms) + Dock (680ms) entrance transitions + brief settling pause
const SHOW_AFTER_ENTRANCE_MS = 850;
const EXIT_ANIM_MS = 290;

export const DisclaimerSheet: React.FC<DisclaimerSheetProps> = ({ open, lang, onDismiss }) => {
  const [phase, setPhase] = useState<'hidden' | 'entering' | 'exiting'>('hidden');

  useEffect(() => {
    if (open) {
      const delayTimer = window.setTimeout(() => {
        setPhase('entering');
      }, SHOW_AFTER_ENTRANCE_MS);
      return () => window.clearTimeout(delayTimer);
    }
    if (phase === 'entering') {
      setPhase('exiting');
      const exitTimer = window.setTimeout(() => {
        setPhase('hidden');
      }, EXIT_ANIM_MS);
      return () => window.clearTimeout(exitTimer);
    }
  }, [open, phase]);

  useEffect(() => {
    if (phase !== 'entering') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onDismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [phase, onDismiss]);

  if (phase === 'hidden') return null;

  const ja = lang === 'ja';
  const isEntering = phase === 'entering';

  return (
    <div
      className="fixed inset-x-0 top-[23px] z-[890] flex justify-center overflow-hidden pointer-events-none select-none"
    >
      {/* Non-blocking authentic macOS sheet attached directly under the menu bar */}
      <div
        role="alertdialog"
        aria-modal="false"
        aria-labelledby="webintosh-warning-title"
        aria-describedby="webintosh-warning-desc"
        className={`relative w-[442px] max-w-[92%] rounded-b-[12px] border border-t-0 border-black/15 dark:border-white/15 bg-[#f7f7fa]/92 dark:bg-[#2a2b30]/92 backdrop-blur-[32px] backdrop-saturate-[180%] shadow-[0_18px_42px_rgba(0,0,0,0.28),0_2px_8px_rgba(0,0,0,0.12),inset_0_-0.5px_0_rgba(255,255,255,0.45)] dark:shadow-[0_22px_48px_rgba(0,0,0,0.55),0_2px_8px_rgba(0,0,0,0.3),inset_0_0.5px_0_rgba(255,255,255,0.08)] px-5 pt-4 pb-3.5 text-neutral-900 dark:text-neutral-100 pointer-events-auto ${
          isEntering ? 'animate-mac-sheet-down' : 'animate-mac-sheet-up'
        }`}
      >
        <div className="flex items-start gap-3.5">
          <div className="pt-0.5">
            <MacCautionIcon />
          </div>
          <div className="flex-1 min-w-0">
            <h2
              id="webintosh-warning-title"
              className="text-[13.5px] font-semibold tracking-[-0.015em] text-neutral-950 dark:text-white leading-tight"
            >
              {ja ? 'これは macOS ではありません' : 'This is NOT macOS'}
            </h2>
            <p
              id="webintosh-warning-desc"
              className="mt-1.5 text-[12px] leading-[1.48] text-neutral-700 dark:text-neutral-200"
            >
              {ja
                ? 'これは Webintosh です。Web ブラウザ上で macOS を体験できるプロジェクトです。'
                : 'This is Webintosh, where macOS can be experienced through a web browser.'}
            </p>
            <p className="mt-1 text-[11.2px] leading-[1.4] text-neutral-500 dark:text-neutral-400">
              {ja
                ? 'Apple Inc. は本プロジェクトと提携していません。'
                : "Apple Inc. isn't affiliated with this project."}
            </p>
          </div>
        </div>

        <div className="mt-3.5 pt-2.5 border-t border-black/[0.08] dark:border-white/[0.09] flex items-center justify-end">
          <button
            type="button"
            onClick={onDismiss}
            className="min-w-[80px] h-[25px] px-4 rounded-[5px] text-[12px] font-medium text-white bg-[var(--mac-accent)] hover:bg-[var(--mac-accent-hover)] border border-black/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.32),0_1px_2px_rgba(0,0,0,0.16)] active:brightness-95 transition-all cursor-default focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mac-accent)]/45"
          >
            OK
          </button>
        </div>
      </div>
    </div>
  );
};
