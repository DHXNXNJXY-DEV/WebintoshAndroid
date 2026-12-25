import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  Download,
  File as FileIcon,
  FileCode,
  FileText,
  Film,
  HardDrive,
  Image as ImageIcon,
  Monitor,
  Music,
  Search,
  X,
} from 'lucide-react';
import { FileItem, FinderOpenRequest } from '../../types/os';
import { FolderIcon } from '../icons/CatalinaIcons';
import {
  isAudioFile,
  isPdfFile,
  isVideoFile,
  isVSCodeFile,
} from '../../utils/fileAssociations';
import { getFolderLabel, I18N, LangCode } from '../../utils/i18n';

interface FinderOpenDialogProps {
  request: FinderOpenRequest | null;
  files: FileItem[];
  lang: LangCode;
  onClose: () => void;
}

const SIDEBAR_ITEMS = [
  { id: 'recents', icon: Clock },
  { id: 'desktop', icon: Monitor },
  { id: 'documents', icon: FileText },
  { id: 'downloads', icon: Download },
  { id: 'pictures', icon: ImageIcon },
  { id: 'music', icon: Music },
  { id: 'icloud', icon: Cloud },
  { id: 'macintosh', icon: HardDrive },
] as const;

const ROOT_BUCKETS = new Set([
  'desktop',
  'documents',
  'downloads',
  'pictures',
  'music',
  'icloud',
]);

export const FinderOpenDialog: React.FC<FinderOpenDialogProps> = ({
  request,
  files,
  lang,
  onClose,
}) => {
  const t = I18N[lang];
  const computerInputRef = useRef<HTMLInputElement>(null);

  const [history, setHistory] = useState<string[]>(['documents']);
  const [histIdx, setHistIdx] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterScope, setFilterScope] = useState<'compatible' | 'all'>('compatible');

  const currentFolder = history[histIdx] || 'documents';

  useEffect(() => {
    if (!request) return;
    const startFolder = request.initialFolder || 'documents';
    setHistory([startFolder]);
    setHistIdx(0);
    setSelectedId(null);
    setSearchQuery('');
    setFilterScope(request.allowAllFilesDefault || !request.fileFilter ? 'all' : 'compatible');
  }, [request]);

  const navigateTo = (folderId: string) => {
    setHistory((prev) => {
      const next = [...prev.slice(0, histIdx + 1), folderId];
      setHistIdx(next.length - 1);
      return next;
    });
    setSelectedId(null);
  };

  const canBack = histIdx > 0;
  const canForward = histIdx < history.length - 1;

  const isCompatibleFile = (file: FileItem): boolean => {
    if (file.kind === 'folder') return true;
    if (!request?.fileFilter) return true;
    return request.fileFilter(file);
  };

  const folderEntries = useMemo(() => {
    if (!request) return [];
    const q = searchQuery.trim().toLowerCase();

    let rawItems: FileItem[] = [];
    if (q) {
      rawItems = files.filter(
        (f) => f.parentId !== 'trash' && f.name.toLowerCase().includes(q)
      );
    } else if (currentFolder === 'recents') {
      rawItems = files.filter((f) => f.parentId !== 'trash' && f.kind !== 'folder');
    } else if (currentFolder === 'macintosh') {
      // Top-level user folders synthesized visually + any files at macintosh root
      const rootFolders: FileItem[] = ['desktop', 'documents', 'downloads', 'pictures', 'music'].map(
        (fid) => ({
          id: fid,
          name: getFolderLabel(fid, lang),
          parentId: 'macintosh',
          kind: 'folder',
          size: '--',
          modified: 'Today',
        })
      );
      const extra = files.filter((f) => f.parentId === 'macintosh');
      rawItems = [...rootFolders, ...extra];
    } else {
      rawItems = files.filter((f) => f.parentId === currentFolder && f.parentId !== 'trash');
    }

    const filtered = rawItems.filter((f) => {
      if (f.kind === 'folder') return true;
      if (filterScope === 'all' || !request.fileFilter) return true;
      return request.fileFilter(f);
    });

    return filtered.sort((a, b) => {
      if (a.kind === 'folder' && b.kind !== 'folder') return -1;
      if (a.kind !== 'folder' && b.kind === 'folder') return 1;
      const ac = isCompatibleFile(a);
      const bc = isCompatibleFile(b);
      if (ac !== bc) return ac ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [request, files, searchQuery, currentFolder, filterScope, lang]);

  const selectedItem = useMemo(
    () => folderEntries.find((f) => f.id === selectedId) || null,
    [folderEntries, selectedId]
  );

  // Auto-select first compatible file when opening or switching folder
  useEffect(() => {
    if (!request) return;
    if (selectedId && folderEntries.some((f) => f.id === selectedId)) return;
    const firstFile = folderEntries.find((f) => f.kind !== 'folder' && isCompatibleFile(f));
    setSelectedId(firstFile?.id || null);
  }, [request, folderEntries, selectedId]);

  const confirmOpenItem = (item: FileItem) => {
    if (!request) return;
    if (item.kind === 'folder') {
      navigateTo(item.id);
      return;
    }
    if (!isCompatibleFile(item)) return;
    const cb = request.onSelectFinderFile;
    onClose();
    cb(item);
  };

  useEffect(() => {
    if (!request) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const ae = document.activeElement as HTMLElement | null;
      const inSearch = ae?.dataset?.finderOpenSearch === 'true';
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (!inSearch && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        const selectable = folderEntries.filter((f) => isCompatibleFile(f));
        if (selectable.length === 0) return;
        const curIdx = selectable.findIndex((f) => f.id === selectedId);
        const nextIdx =
          e.key === 'ArrowDown'
            ? (curIdx + 1) % selectable.length
            : (curIdx - 1 + selectable.length) % selectable.length;
        setSelectedId(selectable[nextIdx].id);
      } else if (e.key === 'Enter' && selectedItem) {
        e.preventDefault();
        confirmOpenItem(selectedItem);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [request, folderEntries, selectedId, selectedItem, onClose]);

  if (!request) return null;

  const customFolder = files.find((f) => f.id === currentFolder);
  const currentTitle = customFolder?.name || getFolderLabel(currentFolder, lang);
  const parentOfCustom = customFolder?.parentId;

  const getFileParentLabel = (file: FileItem): string => {
    if (ROOT_BUCKETS.has(file.parentId)) return getFolderLabel(file.parentId, lang);
    return files.find((f) => f.id === file.parentId)?.name || getFolderLabel(file.parentId, lang);
  };

  const renderItemIcon = (item: FileItem) => {
    if (item.kind === 'folder') {
      return <FolderIcon size={20} />;
    }
    if (item.kind === 'image' && item.imageSrc) {
      return (
        <img
          src={item.imageSrc}
          alt={item.name}
          className="w-5 h-5 rounded-[3px] object-cover border border-black/15 dark:border-white/15 shrink-0"
        />
      );
    }
    if (isPdfFile(item)) {
      return <FileText className="w-4 h-4 text-rose-500 shrink-0" />;
    }
    if (isVideoFile(item)) {
      return <Film className="w-4 h-4 text-amber-500 shrink-0" />;
    }
    if (isAudioFile(item)) {
      return <Music className="w-4 h-4 text-pink-500 shrink-0" />;
    }
    if (isVSCodeFile(item)) {
      return <FileCode className="w-4 h-4 text-sky-500 shrink-0" />;
    }
    return <FileIcon className="w-4 h-4 text-neutral-500 shrink-0" />;
  };

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label={request.title || t.openFileTitle}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={onClose}
      className="fixed inset-0 z-[1015] bg-transparent flex items-center justify-center p-4 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-[660px] max-w-[96vw] h-[440px] max-h-[85vh] rounded-[11px] overflow-hidden mac-popover mac-window-shadow border border-black/20 dark:border-white/18 text-neutral-900 dark:text-neutral-100 flex flex-col animate-mac-window-open"
      >
        <input
          ref={computerInputRef}
          type="file"
          accept={request.accept}
          multiple={request.multiple}
          className="hidden"
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            const picked = Array.from(e.target.files || []);
            e.target.value = '';
            if (picked.length > 0) {
              const cb = request.onSelectComputerFiles;
              onClose();
              cb(picked);
            }
          }}
        />
        {/* macOS Open Sheet Title & Toolbar */}
        <div className="h-[42px] shrink-0 px-3 bg-black/[0.04] dark:bg-white/[0.05] border-b border-black/10 dark:border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <div className="flex items-center gap-0.5 mr-1">
              <button
                type="button"
                disabled={!canBack}
                onClick={() => canBack && setHistIdx((i) => i - 1)}
                className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-30"
                title={t.back}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={!canForward}
                onClick={() => canForward && setHistIdx((i) => i + 1)}
                className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-30"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {parentOfCustom && (
              <button
                type="button"
                onClick={() => navigateTo(parentOfCustom)}
                className="px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10 hover:bg-black/10 text-[11px] text-neutral-600 dark:text-neutral-300 shrink-0"
              >
                ↑ {getFolderLabel(parentOfCustom, lang)}
              </button>
            )}

            <div className="text-[12.5px] font-semibold truncate">
              {request.title || t.openFileTitle}
              <span className="font-normal opacity-60"> — {currentTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {request.fileFilter && (
              <div className="flex rounded-[6px] bg-black/[0.06] dark:bg-white/10 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setFilterScope('compatible')}
                  className={`px-2 py-0.5 rounded-[4px] font-medium transition-colors ${
                    filterScope === 'compatible'
                      ? 'bg-white dark:bg-neutral-700 shadow-xs'
                      : 'opacity-70 hover:opacity-100'
                  }`}
                >
                  {request.filterLabel || t.showCompatibleOnly}
                </button>
                <button
                  type="button"
                  onClick={() => setFilterScope('all')}
                  className={`px-2 py-0.5 rounded-[4px] font-medium transition-colors ${
                    filterScope === 'all'
                      ? 'bg-white dark:bg-neutral-700 shadow-xs'
                      : 'opacity-70 hover:opacity-100'
                  }`}
                >
                  {t.showAllFiles}
                </button>
              </div>
            )}

            <div className="flex items-center gap-1.5 h-[26px] w-[155px] px-2 rounded-[6px] bg-white/80 dark:bg-black/30 border border-black/15 dark:border-white/15">
              <Search className="w-3.5 h-3.5 opacity-50 shrink-0" />
              <input
                type="text"
                data-finder-open-search="true"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.search}
                className="flex-1 min-w-0 bg-transparent text-[11.5px] outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="opacity-55 hover:opacity-100"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Body: Sidebar + Finder File Browser */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Sidebar */}
          <aside className="w-[152px] shrink-0 bg-black/[0.03] dark:bg-white/[0.03] border-r border-black/10 dark:border-white/10 p-2 overflow-y-auto mac-scrollbar space-y-0.5">
            {SIDEBAR_ITEMS.map(({ id, icon: Icon }) => {
              const active = !searchQuery && currentFolder === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    navigateTo(id);
                  }}
                  className={`w-full px-2 py-1.5 rounded-[6px] flex items-center gap-2 text-[12px] text-left transition-colors ${
                    active
                      ? 'bg-[#007aff] text-white font-medium'
                      : 'hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-neutral-800 dark:text-neutral-200'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-white' : 'text-[#007aff]'}`} />
                  <span className="truncate">{getFolderLabel(id, lang)}</span>
                </button>
              );
            })}
          </aside>

          {/* File List */}
          <div className="flex-1 min-w-0 flex flex-col bg-white/65 dark:bg-black/20">
            <div className="h-[24px] shrink-0 px-3 border-b border-black/10 dark:border-white/10 flex items-center text-[10.5px] font-medium text-neutral-500 dark:text-neutral-400">
              <span className="flex-1">{t.colName}</span>
              <span className="w-[78px] text-right">{t.colSize}</span>
              <span className="w-[96px] text-right">{t.colModified}</span>
            </div>

            <div className="flex-1 overflow-y-auto mac-scrollbar p-1.5 space-y-0.5">
              {folderEntries.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-6 py-8 gap-2">
                  <div className="text-[12.5px] font-medium text-neutral-700 dark:text-neutral-300">
                    {t.noMatchingFiles}
                  </div>
                  <div className="text-[11px] text-neutral-500 dark:text-neutral-400 max-w-xs">
                    {t.openFromComputerHint}
                  </div>
                  <button
                    type="button"
                    onClick={() => computerInputRef.current?.click()}
                    className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-black/[0.06] dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15 border border-black/15 dark:border-white/15 text-[11.5px] font-medium"
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    {t.openFromComputer}
                  </button>
                </div>
              ) : (
                folderEntries.map((item) => {
                  const selected = item.id === selectedId;
                  const compatible = isCompatibleFile(item);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (compatible) setSelectedId(item.id);
                      }}
                      onDoubleClick={() => confirmOpenItem(item)}
                      className={`w-full px-2.5 py-1.5 rounded-[6px] flex items-center gap-2.5 text-left transition-colors ${
                        !compatible
                          ? 'opacity-40 cursor-not-allowed'
                          : selected
                          ? 'bg-[#007aff] text-white'
                          : 'hover:bg-black/[0.05] dark:hover:bg-white/[0.07]'
                      }`}
                    >
                      {renderItemIcon(item)}
                      <div className="flex-1 min-w-0">
                        <div className="text-[12px] font-medium truncate">{item.name}</div>
                        {(currentFolder === 'recents' || searchQuery) && item.kind !== 'folder' && (
                          <div
                            className={`text-[10px] truncate ${
                              selected ? 'text-white/80' : 'text-neutral-500 dark:text-neutral-400'
                            }`}
                          >
                            {getFileParentLabel(item)}
                          </div>
                        )}
                      </div>
                      <span
                        className={`w-[78px] text-right text-[11px] tabular-nums shrink-0 ${
                          selected ? 'text-white/85' : 'text-neutral-500 dark:text-neutral-400'
                        }`}
                      >
                        {item.kind === 'folder' ? '—' : item.size}
                      </span>
                      <span
                        className={`w-[96px] text-right text-[11px] truncate shrink-0 ${
                          selected ? 'text-white/85' : 'text-neutral-500 dark:text-neutral-400'
                        }`}
                      >
                        {item.modified}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Footer: Open from Computer… on left, Cancel + Open on right */}
        <div className="px-3.5 py-2.5 bg-black/[0.04] dark:bg-white/[0.05] border-t border-black/10 dark:border-white/10 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              computerInputRef.current?.click();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[6px] bg-white/90 dark:bg-white/10 hover:bg-white dark:hover:bg-white/15 border border-black/15 dark:border-white/15 text-[12px] font-medium shadow-xs"
          >
            <Monitor className="w-3.5 h-3.5 text-[#007aff]" />
            {t.openFromComputer}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1 rounded-[6px] bg-black/[0.06] dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15 border border-black/15 dark:border-white/15 text-[12px] font-medium"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              disabled={!selectedItem || !isCompatibleFile(selectedItem)}
              onClick={() => selectedItem && confirmOpenItem(selectedItem)}
              className="px-4 py-1 rounded-[6px] bg-[#007aff] hover:bg-[#006be0] disabled:opacity-40 text-white text-[12px] font-medium shadow-xs"
            >
              {selectedItem?.kind === 'folder' ? t.openFolder : t.openAction}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
