import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { AppId } from '../../types/os';
import { AppIcon } from '../icons/CatalinaIcons';
import { getAppName, I18N, LangCode } from '../../utils/i18n';

export interface UnsavedClosePromptState {
  winId: string;
  appId: AppId;
  docName?: string;
}

interface UnsavedCloseDialogProps {
  prompt: UnsavedClosePromptState | null;
  lang: LangCode;
  onCancel: () => void;
  onCloseWithoutSaving: (winId: string) => void;
  onSaveAndClose: (winId: string) => Promise<void> | void;
}

export const UnsavedCloseDialog: React.FC<UnsavedCloseDialogProps> = ({
  prompt,
  lang,
  onCancel,
  onCloseWithoutSaving,
  onSaveAndClose,
}) => {
  const t = I18N[lang];
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setSaving(false);
  }, [prompt?.winId]);

  useEffect(() => {
    if (!prompt) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [prompt, saving, onCancel]);

  if (!prompt) return null;

  const appName = getAppName(prompt.appId, lang);

  return (
    <div
      className="fixed inset-0 z-[1025] bg-black/15 flex items-center justify-center p-4 select-none"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="unsaved-close-title"
        onMouseDown={(e) => e.stopPropagation()}
        className="w-[440px] max-w-full mac-popover rounded-[12px] p-5 border border-black/15 dark:border-white/15 shadow-[0_24px_60px_rgba(0,0,0,0.45)] animate-mac-spotlight-in text-neutral-900 dark:text-neutral-100"
      >
        <div className="flex items-start gap-4">
          <div className="relative shrink-0 pt-0.5">
            <AppIcon appId={prompt.appId} size={54} />
            <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-amber-400 border-2 border-white dark:border-neutral-800 shadow flex items-center justify-center">
              <AlertTriangle className="w-3.5 h-3.5 text-neutral-900" strokeWidth={2.4} />
            </span>
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <h3 id="unsaved-close-title" className="text-[13.5px] font-semibold leading-snug">
              {t.unsavedCloseTitle(appName, prompt.docName)}
            </h3>
            <p className="text-[12px] text-neutral-600 dark:text-neutral-300 leading-relaxed">
              {t.unsavedCloseBody}
            </p>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-black/10 dark:border-white/10">
          <button
            type="button"
            disabled={saving}
            onClick={() => onCloseWithoutSaving(prompt.winId)}
            className="px-3.5 py-1.5 rounded-[6px] text-[12.5px] font-medium bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 border border-red-500/25 disabled:opacity-50 transition-colors cursor-default"
          >
            {t.closeWithoutSaving}
          </button>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={saving}
              onClick={onCancel}
              className="px-4 py-1.5 rounded-[6px] text-[12.5px] font-medium bg-black/[0.06] dark:bg-white/[0.1] hover:bg-black/[0.12] dark:hover:bg-white/[0.18] disabled:opacity-50 transition-colors cursor-default"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await onSaveAndClose(prompt.winId);
                } finally {
                  setSaving(false);
                }
              }}
              className="px-4 py-1.5 rounded-[6px] text-[12.5px] font-medium bg-[var(--mac-accent)] hover:bg-[var(--mac-accent-hover)] text-white shadow-sm disabled:opacity-60 transition-colors cursor-default"
            >
              {t.save}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
