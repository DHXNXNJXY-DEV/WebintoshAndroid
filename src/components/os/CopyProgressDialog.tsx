import React from 'react';
import { X } from 'lucide-react';
import { DownloadsFolderIcon, FolderIcon } from '../icons/CatalinaIcons';
import { getFolderLabel, I18N, LangCode } from '../../utils/i18n';

export interface CopyProgressState {
  id: string;
  targetFolderId: string;
  fileNames: string[];
  copiedBytes: number;
  totalBytes: number;
  progress: number; // 0..100
  preparing: boolean;
}

interface CopyProgressDialogProps {
  job: CopyProgressState | null;
  lang: LangCode;
  customFolderName?: string;
  onCancel: () => void;
}

function formatByteCount(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const CopyProgressDialog: React.FC<CopyProgressDialogProps> = ({
  job,
  lang,
  customFolderName,
  onCancel,
}) => {
  if (!job) return null;
  const t = I18N[lang];
  const destLabel = getFolderLabel(job.targetFolderId, lang, customFolderName || job.targetFolderId);
  const count = job.fileNames.length;
  const headline =
    count === 1
      ? t.copyingOne(job.fileNames[0], destLabel)
      : t.copyingMany(count, destLabel);
  const pct = Math.max(0, Math.min(100, job.progress));
  const detailLine = job.preparing
    ? t.preparingToCopy
    : `${formatByteCount(job.copiedBytes)} of ${formatByteCount(Math.max(1, job.totalBytes))} — ${
        pct >= 75 ? t.zeroItems : t.aboutASecondRemaining
      }`;

  return (
    <div
      role="dialog"
      aria-label={t.copyWindowTitle}
      className="fixed top-[42px] right-[24px] z-[985] w-[424px] rounded-[10px] overflow-hidden bg-[#f2f2f5]/95 dark:bg-[#2b2b2f]/95 backdrop-blur-xl border border-black/20 dark:border-white/15 mac-window-shadow select-none animate-mac-fade-in"
    >
      {/* Classic macOS Finder Copy Titlebar */}
      <div className="h-[24px] px-2.5 flex items-center justify-between border-b border-black/10 dark:border-white/10 bg-gradient-to-b from-white/75 to-black/[0.04] dark:from-white/[0.08] dark:to-transparent">
        <div className="flex items-center gap-[7px]">
          <button
            type="button"
            onClick={onCancel}
            title={t.stopCopy}
            aria-label={t.stopCopy}
            className="w-[11px] h-[11px] rounded-full bg-[#ff5f57] border border-[#e0443e] hover:brightness-95 active:brightness-85"
          />
          <span className="w-[11px] h-[11px] rounded-full bg-black/12 dark:bg-white/15" />
          <span className="w-[11px] h-[11px] rounded-full bg-black/12 dark:bg-white/15" />
        </div>
        <span className="text-[12px] font-medium text-neutral-700 dark:text-neutral-200 tracking-[-0.01em]">
          {t.copyWindowTitle}
        </span>
        <div className="w-[46px]" />
      </div>

      {/* Body */}
      <div className="px-3.5 py-3 flex items-center gap-3 text-neutral-900 dark:text-neutral-100">
        <div className="shrink-0 drop-shadow-sm">
          {job.targetFolderId === 'downloads' ? (
            <DownloadsFolderIcon size={40} />
          ) : (
            <FolderIcon size={40} />
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="text-[12px] font-medium truncate leading-snug mb-1.5">
            {headline}
          </div>
          <div className="w-full h-[6px] rounded-full bg-black/12 dark:bg-white/15 overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--mac-accent)] transition-[width] duration-75 ease-linear"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="mt-1.5 text-[10.5px] text-neutral-500 dark:text-neutral-400 tabular-nums truncate">
            {detailLine}
          </div>
        </div>

        <button
          type="button"
          onClick={onCancel}
          title={t.stopCopy}
          aria-label={t.stopCopy}
          className="shrink-0 w-5 h-5 rounded-full bg-black/15 dark:bg-white/20 hover:bg-black/25 dark:hover:bg-white/30 text-white dark:text-neutral-900 flex items-center justify-center transition-colors"
        >
          <X className="w-3 h-3 stroke-[2.6]" />
        </button>
      </div>
    </div>
  );
};
