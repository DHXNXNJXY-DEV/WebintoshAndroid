import React, { useMemo, useRef, useState } from 'react';
import {
  getDefaultAppForFile,
  getOpenWithApps,
  isAudioFile,
  isImageFile,
  isPdfFile,
  isUnsuitableFileType,
  isVideoFile,
  isVSCodeFile,
} from '../../utils/fileAssociations';
import {
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Clock,
  Cloud,
  Columns,
  Copy,
  Download,
  FileCode,
  FilePlus,
  FileText,
  Film,
  FolderInput,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  Info,
  LayoutGrid,
  List,
  Monitor,
  Music,
  Pencil,
  RotateCcw,
  Save,
  Scissors,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AppId, FileItem } from '../../types/os';
import { APPS } from '../../data/initialData';
import { AppIcon, FolderIcon } from '../icons/CatalinaIcons';
import { getAppName, getFolderLabel, I18N, LangCode } from '../../utils/i18n';
import { clientToStage, getViewportScale } from '../../utils/viewport';
import { ContextMenuItem } from '../os/DesktopContextMenu';
import { captureExternalDrop, ExternalDropSnapshot } from '../../utils/externalDrop';

interface FinderAppProps {
  initialFolder?: string;
  lang: LangCode;
  files: FileItem[];
  onCreateFolder: (parentId: string, name: string) => void;
  onCreateFile: (parentId: string, name: string, content?: string) => void;
  onUpdateFile: (fileId: string, patch: Partial<FileItem>) => void;
  onDuplicateFile: (fileId: string) => void;
  onCopyFile?: (fileId: string, targetFolderId: string) => void;
  fileClipboard?: { mode: 'copy' | 'cut'; ids: string[] } | null;
  onSetFileClipboard?: (clip: { mode: 'copy' | 'cut'; ids: string[] } | null) => void;
  onUploadFile: (parentId: string, file: File) => void;
  onUploadFiles?: (parentId: string, payload: ExternalDropSnapshot | File[]) => void;
  onMoveFile?: (fileId: string, targetFolderId: string) => void;
  onMoveToTrash: (fileId: string) => void;
  onRestoreFromTrash: (fileId: string) => void;
  onEmptyTrash: () => void;
  onOpenApp: (appId: AppId, payload?: Record<string, unknown>) => void;
  onOpenFile?: (file: FileItem) => void;
  onRequestOpenWith?: (file: FileItem, reason?: 'unsuitable' | 'choose') => void;
  onShowContextMenu?: (x: number, y: number, items: ContextMenuItem[]) => void;
}

const SIDEBAR_SECTIONS = [
  {
    title: 'Favorites',
    items: [
      { id: 'recents', label: 'Recents', icon: Clock },
      { id: 'applications', label: 'Applications', icon: LayoutGrid },
      { id: 'desktop', label: 'Desktop', icon: Monitor },
      { id: 'documents', label: 'Documents', icon: FileText },
      { id: 'downloads', label: 'Downloads', icon: Download },
      { id: 'pictures', label: 'Pictures', icon: ImageIcon },
      { id: 'music', label: 'Music', icon: Music },
    ],
  },
  {
    title: 'Locations',
    items: [
      { id: 'icloud', label: 'iCloud Drive', icon: Cloud },
      { id: 'macintosh', label: 'Macintosh HD', icon: HardDrive },
      { id: 'trash', label: 'Trash', icon: Trash2 },
    ],
  },
];

function triggerDownload(item: FileItem) {
  if (item.mediaUrl) {
    const a = document.createElement('a');
    a.href = item.mediaUrl;
    a.download = item.name;
    a.click();
    return;
  }
  if (item.kind === 'image' && item.imageSrc) {
    const a = document.createElement('a');
    a.href = item.imageSrc;
    a.download = item.name;
    a.click();
    return;
  }
  if (item.kind === 'pdf' && item.pdfDataUrl) {
    const a = document.createElement('a');
    a.href = item.pdfDataUrl;
    a.download = item.name;
    a.click();
    return;
  }
  const blob = new Blob([item.content || ''], { type: item.mimeType || 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = item.name;
  a.click();
  URL.revokeObjectURL(url);
}

export const FinderApp: React.FC<FinderAppProps> = ({
  initialFolder = 'recents',
  lang,
  files,
  onCreateFolder,
  onCreateFile,
  onUpdateFile,
  onDuplicateFile,
  onCopyFile,
  fileClipboard: sharedClipboard,
  onSetFileClipboard,
  onUploadFile,
  onUploadFiles,
  onMoveFile,
  onMoveToTrash,
  onRestoreFromTrash,
  onEmptyTrash,
  onOpenApp,
  onOpenFile,
  onRequestOpenWith,
  onShowContextMenu,
}) => {
  const t = I18N[lang];
  const [history, setHistory] = useState<string[]>([initialFolder]);
  const [histIdx, setHistIdx] = useState(0);
  const [viewMode, setViewMode] = useState<'icons' | 'list' | 'columns'>('icons');
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [quickLookId, setQuickLookId] = useState<string | null>(null);
  const [editorDraft, setEditorDraft] = useState('');
  const [infoItem, setInfoItem] = useState<FileItem | null>(null);
  const [localClipboard, setLocalClipboard] = useState<{ mode: 'copy' | 'cut'; ids: string[] } | null>(null);
  const [folderPicker, setFolderPicker] = useState<{ mode: 'move' | 'copy'; ids: string[] } | null>(null);
  const [pickerDestId, setPickerDestId] = useState<string>('documents');
  const [dragItemIds, setDragItemIds] = useState<string[]>([]);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [externalDragOverArea, setExternalDragOverArea] = useState(false);
  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const folderUploadRef = useRef<HTMLInputElement>(null);
  const fileAreaRef = useRef<HTMLDivElement>(null);
  const suppressClearClickRef = useRef(false);

  const fileClipboard = onSetFileClipboard ? sharedClipboard ?? null : localClipboard;
  const setFileClipboard = (clip: { mode: 'copy' | 'cut'; ids: string[] } | null) => {
    if (onSetFileClipboard) onSetFileClipboard(clip);
    else setLocalClipboard(clip);
  };

  const selectedId = selectedIds.length > 0 ? selectedIds[selectedIds.length - 1] : null;
  const setSelectedId = (id: string | null) => {
    setSelectedIds(id ? [id] : []);
    setSelectionAnchorId(id);
  };

  const hasExternalFiles = (dt: DataTransfer) => Array.from(dt.types || []).includes('Files');

  const uploadBatch = (targetFolderId: string, payload: ExternalDropSnapshot | File[]) => {
    if (Array.isArray(payload)) {
      if (!payload.length) return;
      if (onUploadFiles) {
        onUploadFiles(targetFolderId, payload);
      } else {
        payload.forEach((f) => onUploadFile(targetFolderId, f));
      }
      return;
    }
    if (!payload.entries.length && !payload.files.length) return;
    if (onUploadFiles) {
      onUploadFiles(targetFolderId, payload);
    } else {
      payload.files.forEach((f) => onUploadFile(targetFolderId, f));
    }
  };

  const handleDragStart = (e: React.DragEvent, item: FileItem) => {
    if (currentFolder === 'macintosh') return;
    const ids = selectedIds.includes(item.id) && selectedIds.length > 0 ? selectedIds : [item.id];
    if (!selectedIds.includes(item.id)) {
      setSelectedIds([item.id]);
      setSelectionAnchorId(item.id);
    }
    setDragItemIds(ids);
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('application/x-webintosh-files', JSON.stringify(ids));
    e.dataTransfer.setData('application/x-webintosh-file', item.id);
    e.dataTransfer.setData('text/plain', item.id);
  };

  const handleDragEnd = () => {
    setDragItemIds([]);
    setDropTargetId(null);
    setExternalDragOverArea(false);
  };

  const canDropInto = (targetId: string, sourceId: string | null) => {
    if (!sourceId || sourceId === targetId) return false;
    if (['recents', 'applications', 'macintosh'].includes(targetId)) return false;
    return true;
  };

  const handleDropOnTarget = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDropTargetId(null);
    setExternalDragOverArea(false);
    const mappedTarget = targetId === 'icloud' ? 'documents' : targetId;
    if (hasExternalFiles(e.dataTransfer) && (e.dataTransfer.files?.length || e.dataTransfer.items?.length)) {
      if (['recents', 'applications', 'macintosh', 'trash'].includes(mappedTarget)) return;
      const snap = captureExternalDrop(e.dataTransfer);
      uploadBatch(mappedTarget, snap);
      return;
    }
    let sourceIds: string[] = [];
    const batchRaw = e.dataTransfer.getData('application/x-webintosh-files');
    if (batchRaw) {
      try {
        const parsed = JSON.parse(batchRaw);
        if (Array.isArray(parsed)) sourceIds = parsed.filter((x): x is string => typeof x === 'string');
      } catch {
        // ignore invalid json
      }
    }
    if (sourceIds.length === 0) {
      const single =
        e.dataTransfer.getData('application/x-webintosh-file') ||
        e.dataTransfer.getData('text/plain') ||
        dragItemIds[0];
      if (single) sourceIds = [single];
    }
    setDragItemIds([]);
    sourceIds = sourceIds.filter((id) => id && id !== targetId);
    if (sourceIds.length === 0) return;

    if (mappedTarget === 'trash') {
      sourceIds.forEach((id) => onMoveToTrash(id));
      setSelectedIds((cur) => cur.filter((id) => !sourceIds.includes(id)));
    } else if (onMoveFile) {
      sourceIds.forEach((id) => {
        if (canDropInto(mappedTarget, id)) onMoveFile(id, mappedTarget);
      });
      setSelectedIds([]);
    }
  };

  const currentFolder = history[histIdx];
  const quickLook = useMemo(
    () => files.find((f) => f.id === quickLookId) || null,
    [files, quickLookId]
  );

  const navigate = (folderId: string) => {
    const next = history.slice(0, histIdx + 1);
    next.push(folderId);
    setHistory(next);
    setHistIdx(next.length - 1);
    setSelectedId(null);
    setRenamingId(null);
  };

  const folderLabel = useMemo(() => {
    const customName = files.find((f) => f.id === currentFolder)?.name;
    return getFolderLabel(currentFolder, lang, customName || (lang === 'ja' ? 'フォルダ' : 'Folder'));
  }, [currentFolder, files, lang]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (currentFolder === 'applications') return [];
    let list: FileItem[] = [];
    if (currentFolder === 'recents') {
      list = files.filter((f) => f.parentId !== 'trash' && f.kind !== 'folder');
    } else if (currentFolder === 'macintosh') {
      list = ['Applications', 'Desktop', 'Documents', 'Downloads', 'Pictures'].map((name) => ({
        id: name.toLowerCase(),
        name,
        parentId: 'macintosh',
        kind: 'folder',
        size: '--',
        modified: 'Today',
      }));
    } else if (currentFolder === 'icloud') {
      list = files.filter((f) => f.parentId === 'documents' || f.parentId === 'pictures');
    } else {
      list = files.filter((f) => f.parentId === currentFolder);
    }
    if (q) list = list.filter((f) => f.name.toLowerCase().includes(q));
    return list;
  }, [currentFolder, files, query]);

  const visibleApps = useMemo(() => {
    if (currentFolder !== 'applications') return [];
    const q = query.trim().toLowerCase();
    return APPS.filter((a) => a.id !== 'launchpad' && (!q || a.name.toLowerCase().includes(q)));
  }, [currentFolder, query]);

  const selectedItem = items.find((i) => i.id === selectedId) || null;
  const selectedItems = items.filter((i) => selectedIds.includes(i.id));
  const canCreate = !['recents', 'applications', 'trash', 'macintosh'].includes(currentFolder);
  const destFolderId = currentFolder === 'icloud' ? 'documents' : currentFolder;

  const getMoveTargetsFor = (excludeIds: string[]) => {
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
      isRoot: true,
    }));
    const custom = files
      .filter((f) => f.kind === 'folder' && f.parentId !== 'trash' && !blocked.has(f.id))
      .map((f) => ({ id: f.id, label: f.name, isRoot: false }));
    return [...roots, ...custom];
  };

  const openFolderPicker = (mode: 'move' | 'copy', ids: string[]) => {
    const targets = getMoveTargetsFor(ids);
    const defaultDest =
      targets.find((d) => d.id !== destFolderId)?.id || targets[0]?.id || 'documents';
    setPickerDestId(defaultDest);
    setFolderPicker({ mode, ids });
  };

  const handlePasteHere = (modeOverride?: 'copy' | 'cut') => {
    if (!canCreate || !fileClipboard || fileClipboard.ids.length === 0) return;
    const mode = modeOverride || fileClipboard.mode;
    if (mode === 'cut') {
      if (onMoveFile) {
        fileClipboard.ids.forEach((id) => onMoveFile(id, destFolderId));
      }
      setFileClipboard(null);
    } else if (onCopyFile) {
      fileClipboard.ids.forEach((id) => onCopyFile(id, destFolderId));
    } else {
      fileClipboard.ids.forEach((id) => onDuplicateFile(id));
    }
  };

  const openEmptyAreaContextMenu = (e: React.MouseEvent) => {
    if (!onShowContextMenu || !canCreate) return;
    const target = e.target as HTMLElement;
    if (target.closest('[data-finder-item-id], button, input, textarea')) return;
    e.preventDefault();
    e.stopPropagation();
    const clipCount = fileClipboard?.ids.length || 0;
    const pt = clientToStage(e.clientX, e.clientY);
    onShowContextMenu(pt.x, pt.y, [
      {
        label: t.newFolder,
        action: () => {
          const count = files.filter(
            (f) => f.parentId === destFolderId && f.name.startsWith('Untitled Folder')
          ).length;
          onCreateFolder(destFolderId, count === 0 ? 'Untitled Folder' : `Untitled Folder ${count + 1}`);
        },
      },
      {
        label: t.newTextFile,
        action: () => {
          const count = files.filter(
            (f) => f.parentId === destFolderId && f.name.startsWith('untitled')
          ).length;
          onCreateFile(destFolderId, count === 0 ? 'untitled.txt' : `untitled-${count + 1}.txt`, '');
        },
      },
      ...(clipCount > 0 && fileClipboard
        ? [
            { divider: true },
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
              action: () => handlePasteHere(),
            },
            ...(fileClipboard.mode === 'copy' && onMoveFile
              ? [
                  {
                    label:
                      clipCount === 1
                        ? lang === 'ja'
                          ? '項目をここに移動'
                          : 'Move Item Here'
                        : lang === 'ja'
                        ? `${clipCount}個の項目をここに移動`
                        : `Move ${clipCount} Items Here`,
                    action: () => handlePasteHere('cut'),
                  },
                ]
              : []),
          ]
        : []),
    ]);
  };

  const handleItemClick = (e: React.MouseEvent, item: FileItem) => {
    e.stopPropagation();
    const toggleKey = e.metaKey || e.ctrlKey;
    if (e.shiftKey) {
      const anchor = selectionAnchorId || selectedId || items[0]?.id;
      const i1 = items.findIndex((i) => i.id === anchor);
      const i2 = items.findIndex((i) => i.id === item.id);
      if (i1 >= 0 && i2 >= 0) {
        const [lo, hi] = i1 <= i2 ? [i1, i2] : [i2, i1];
        const rangeIds = items.slice(lo, hi + 1).map((i) => i.id);
        setSelectedIds(toggleKey ? Array.from(new Set([...selectedIds, ...rangeIds])) : rangeIds);
        return;
      }
    }
    if (toggleKey) {
      setSelectedIds((cur) =>
        cur.includes(item.id) ? cur.filter((id) => id !== item.id) : [...cur, item.id]
      );
      setSelectionAnchorId(item.id);
      return;
    }
    setSelectedIds([item.id]);
    setSelectionAnchorId(item.id);
  };

  const openQuickLook = (item: FileItem) => {
    setQuickLookId(item.id);
    setEditorDraft(item.content || '');
  };

  const handleOpenItem = (item: FileItem) => {
    if (item.kind === 'folder') {
      navigate(item.id);
      return;
    }
    if (onOpenFile) {
      onOpenFile(item);
      return;
    }
    const target = getDefaultAppForFile(item);
    if (target) {
      onOpenApp(target, { fileId: item.id, seq: Date.now() });
    } else if (onRequestOpenWith) {
      onRequestOpenWith(item, 'unsuitable');
    } else {
      openQuickLook(item);
    }
  };

  const openItemContextMenu = (e: React.MouseEvent, item: FileItem) => {
    if (!onShowContextMenu) return;
    e.preventDefault();
    e.stopPropagation();
    const activeIds =
      selectedIds.includes(item.id) && selectedIds.length > 1 ? selectedIds : [item.id];
    if (!selectedIds.includes(item.id)) {
      setSelectedIds([item.id]);
      setSelectionAnchorId(item.id);
    }
    if (activeIds.length > 1) {
      const batch = items.filter((i) => activeIds.includes(i.id));
      const moveTargets = getMoveTargetsFor(activeIds);
      const pt = clientToStage(e.clientX, e.clientY);
      const batchMenu: ContextMenuItem[] = [
        {
          label: lang === 'ja' ? `${batch.length}個の項目を開く` : `Open ${batch.length} Items`,
          action: () => batch.forEach((b) => handleOpenItem(b)),
        },
        ...(currentFolder !== 'macintosh'
          ? [
              { divider: true },
              {
                label:
                  lang === 'ja' ? `${batch.length}個の項目をコピー` : `Copy ${batch.length} Items`,
                action: () => setFileClipboard({ mode: 'copy', ids: activeIds }),
              },
              {
                label:
                  lang === 'ja' ? `${batch.length}個の項目をカット` : `Cut ${batch.length} Items`,
                action: () => setFileClipboard({ mode: 'cut', ids: activeIds }),
              },
              {
                label:
                  lang === 'ja'
                    ? `${batch.length}個の項目を複製`
                    : `Duplicate ${batch.length} Items`,
                action: () => batch.forEach((b) => onDuplicateFile(b.id)),
              },
              ...(onMoveFile && currentFolder !== 'trash'
                ? [
                    {
                      label: lang === 'ja' ? '移動先…' : 'Move to…',
                      action: () => openFolderPicker('move', activeIds),
                    },
                    ...(moveTargets.length > 0
                      ? [
                          {
                            label:
                              lang === 'ja'
                                ? `${batch.length}個の項目を移動`
                                : `Move ${batch.length} Items to`,
                            submenu: moveTargets.map((dst) => ({
                              label: dst.label,
                              action: () => {
                                activeIds.forEach((id) => onMoveFile(id, dst.id));
                                setSelectedIds([]);
                              },
                            })),
                          },
                        ]
                      : []),
                  ]
                : []),
              ...(onCopyFile && currentFolder !== 'trash'
                ? [
                    {
                      label: lang === 'ja' ? 'コピー先…' : 'Copy to…',
                      action: () => openFolderPicker('copy', activeIds),
                    },
                    ...(moveTargets.length > 0
                      ? [
                          {
                            label:
                              lang === 'ja'
                                ? `${batch.length}個の項目を別フォルダにコピー`
                                : `Copy ${batch.length} Items to`,
                            submenu: moveTargets.map((dst) => ({
                              label: dst.label,
                              action: () => activeIds.forEach((id) => onCopyFile(id, dst.id)),
                            })),
                          },
                        ]
                      : []),
                  ]
                : []),
              { divider: true },
              currentFolder === 'trash'
                ? {
                    label: t.putBack,
                    action: () => {
                      batch.forEach((b) => onRestoreFromTrash(b.id));
                      setSelectedIds([]);
                    },
                  }
                : {
                    label:
                      lang === 'ja'
                        ? `${batch.length}個の項目をゴミ箱に入れる`
                        : `Move ${batch.length} Items to Trash`,
                    action: () => {
                      batch.forEach((b) => onMoveToTrash(b.id));
                      setSelectedIds([]);
                    },
                  },
            ]
          : []),
      ];
      onShowContextMenu(pt.x, pt.y, batchMenu);
      return;
    }
    const isCode = isVSCodeFile(item);
    const isImg = isImageFile(item);
    const isPdf = isPdfFile(item);
    const isVid = isVideoFile(item);
    const isAud = isAudioFile(item);
    const unsuitable = isUnsuitableFileType(item);
    const openWithOptions = getOpenWithApps(item);
    const moveTargets = getMoveTargetsFor([item.id]);
    const menuItems: ContextMenuItem[] = [
      {
        label:
          item.kind === 'folder'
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
        action: () => handleOpenItem(item),
      },
      ...(item.kind !== 'folder'
        ? [
            {
              label: t.openWith,
              submenu: [
                ...openWithOptions.map((opt) => ({
                  label: opt.isDefault
                    ? `${getAppName(opt.appId, lang)} ${t.defaultAppTag}`
                    : getAppName(opt.appId, lang),
                  icon: <AppIcon appId={opt.appId} size={15} />,
                  action: () => onOpenApp(opt.appId, { fileId: item.id, seq: Date.now() }),
                })),
                ...(openWithOptions.length > 0 ? [{ divider: true }] : []),
                {
                  label: t.chooseAppOption,
                  action: () => onRequestOpenWith?.(item, unsuitable ? 'unsuitable' : 'choose'),
                },
              ],
            },
          ]
        : []),
      { divider: true },
      ...(currentFolder !== 'macintosh'
        ? [
            { label: t.getInfo, action: () => setInfoItem(item) },
            {
              label: t.rename,
              action: () => {
                setRenamingId(item.id);
                setRenameVal(item.name);
              },
            },
            {
              label: lang === 'ja' ? 'コピー' : 'Copy',
              action: () => setFileClipboard({ mode: 'copy', ids: [item.id] }),
            },
            {
              label: lang === 'ja' ? 'カット' : 'Cut',
              action: () => setFileClipboard({ mode: 'cut', ids: [item.id] }),
            },
            { label: t.duplicate, action: () => onDuplicateFile(item.id) },
            ...(onMoveFile && currentFolder !== 'trash'
              ? [
                  {
                    label: lang === 'ja' ? '移動先…' : 'Move to…',
                    action: () => openFolderPicker('move', [item.id]),
                  },
                  ...(moveTargets.length > 0
                    ? [
                        {
                          label: lang === 'ja' ? '移動先' : 'Move to',
                          submenu: moveTargets.map((dst) => ({
                            label: dst.label,
                            action: () => {
                              onMoveFile(item.id, dst.id);
                              setSelectedIds((cur) => cur.filter((id) => id !== item.id));
                            },
                          })),
                        },
                      ]
                    : []),
                ]
              : []),
            ...(onCopyFile && currentFolder !== 'trash'
              ? [
                  {
                    label: lang === 'ja' ? 'コピー先…' : 'Copy to…',
                    action: () => openFolderPicker('copy', [item.id]),
                  },
                  ...(moveTargets.length > 0
                    ? [
                        {
                          label: lang === 'ja' ? 'コピー先' : 'Copy to',
                          submenu: moveTargets.map((dst) => ({
                            label: dst.label,
                            action: () => onCopyFile(item.id, dst.id),
                          })),
                        },
                      ]
                    : []),
                ]
              : []),
            ...(item.kind !== 'folder'
              ? [{ label: t.downloadShort, action: () => triggerDownload(item) }]
              : []),
            { divider: true },
            currentFolder === 'trash'
              ? { label: t.putBack, action: () => onRestoreFromTrash(item.id) }
              : {
                  label: t.moveToTrash,
                  action: () => {
                    onMoveToTrash(item.id);
                    setSelectedId(null);
                  },
                },
          ]
        : []),
    ];
    const pt = clientToStage(e.clientX, e.clientY);
    onShowContextMenu(pt.x, pt.y, menuItems);
  };

  const commitRename = () => {
    if (renamingId && renameVal.trim()) {
      onUpdateFile(renamingId, { name: renameVal.trim(), modified: 'Just now' });
    }
    setRenamingId(null);
  };

  const renderFileGlyph = (item: FileItem, sz = 48) => {
    if (item.kind === 'folder') return <FolderIcon size={sz} />;
    if (item.kind === 'image' && item.imageSrc) {
      return (
        <img
          src={item.imageSrc}
          alt={item.name}
          referrerPolicy="no-referrer"
          className="rounded object-cover shadow border border-black/10"
          style={{ width: sz, height: sz }}
        />
      );
    }
    const isCode = item.kind === 'code';
    const isPdf = item.kind === 'pdf' || /\.pdf$/i.test(item.name);
    const isVid = isVideoFile(item);
    const isAud = isAudioFile(item);
    return (
      <div
        className={`rounded-[4px] border shadow-sm flex flex-col items-center justify-center text-[8px] font-semibold ${
          isPdf
            ? 'bg-gradient-to-b from-white to-[#fee2e2] border-[#dc2626]/45 text-[#b91c1c]'
            : isVid
            ? 'bg-gradient-to-b from-[#2b2b30] to-[#141416] border-[#ff7a00]/50 text-[#ff9b26]'
            : isAud
            ? 'bg-gradient-to-b from-[#fc5c7d] to-[#d10f28] border-white/20 text-white'
            : 'bg-white dark:bg-neutral-700 border-black/15 dark:border-white/15 text-neutral-500 dark:text-neutral-300'
        }`}
        style={{ width: Math.round(sz * 0.85), height: sz }}
      >
        {isPdf ? (
          <div className="w-[72%] h-[52%] rounded-[2px] bg-[#dc2626] text-white flex items-center justify-center text-[8px] font-bold tracking-wider mb-0.5">
            PDF
          </div>
        ) : isVid ? (
          <Film className="w-5 h-5 mb-0.5 text-[#ff8c1f]" />
        ) : isAud ? (
          <Music className="w-5 h-5 mb-0.5 text-white" />
        ) : isCode ? (
          <FileCode className="w-5 h-5 mb-0.5 text-emerald-500" />
        ) : (
          <FileText className="w-5 h-5 mb-0.5 text-[var(--mac-accent)]" />
        )}
        {item.name.split('.').pop()?.slice(0, 4).toUpperCase() || item.kind.toUpperCase()}
      </div>
    );
  };

  return (
    <div
      tabIndex={-1}
      onKeyDown={(e) => {
        const ae = document.activeElement as HTMLElement | null;
        if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) {
          return;
        }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a' && currentFolder !== 'applications') {
          e.preventDefault();
          setSelectedIds(items.map((i) => i.id));
          setSelectionAnchorId(items[0]?.id || null);
        } else if (
          (e.metaKey || e.ctrlKey) &&
          e.key.toLowerCase() === 'c' &&
          selectedItems.length > 0 &&
          currentFolder !== 'macintosh'
        ) {
          e.preventDefault();
          setFileClipboard({ mode: 'copy', ids: selectedItems.map((s) => s.id) });
        } else if (
          (e.metaKey || e.ctrlKey) &&
          e.key.toLowerCase() === 'x' &&
          selectedItems.length > 0 &&
          currentFolder !== 'macintosh'
        ) {
          e.preventDefault();
          setFileClipboard({ mode: 'cut', ids: selectedItems.map((s) => s.id) });
        } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v' && canCreate && fileClipboard?.ids.length) {
          e.preventDefault();
          handlePasteHere(e.altKey ? 'cut' : undefined);
        } else if (
          e.key === 'F2' &&
          selectedItems.length === 1 &&
          selectedItem &&
          currentFolder !== 'macintosh'
        ) {
          e.preventDefault();
          setRenamingId(selectedItem.id);
          setRenameVal(selectedItem.name);
        } else if (
          (e.key === 'Backspace' || e.key === 'Delete') &&
          selectedItems.length > 0 &&
          currentFolder !== 'macintosh' &&
          currentFolder !== 'applications' &&
          currentFolder !== 'trash'
        ) {
          e.preventDefault();
          selectedItems.forEach((it) => onMoveToTrash(it.id));
          setSelectedIds([]);
        }
      }}
      className="flex flex-1 min-h-0 text-[13px] text-neutral-900 dark:text-neutral-100 outline-none"
    >
      <input
        ref={uploadRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const target = canCreate ? (currentFolder === 'icloud' ? 'documents' : currentFolder) : 'downloads';
          uploadBatch(target, Array.from(e.target.files || []));
          e.target.value = '';
        }}
      />
      <input
        ref={folderUploadRef}
        type="file"
        webkitdirectory=""
        multiple
        className="hidden"
        onChange={(e) => {
          const target = canCreate ? (currentFolder === 'icloud' ? 'documents' : currentFolder) : 'downloads';
          uploadBatch(target, Array.from(e.target.files || []));
          e.target.value = '';
        }}
      />

      {/* Sidebar */}
      <aside className="mac-sidebar-vibrancy w-[184px] shrink-0 border-r border-black/10 dark:border-white/10 p-2 overflow-y-auto mac-scrollbar">
        {SIDEBAR_SECTIONS.map((sec) => (
          <div key={sec.title} className="mb-3">
            <div className="px-2 py-1 text-[10.5px] font-semibold text-neutral-500 dark:text-neutral-400">
              {sec.title === 'Favorites' ? t.favorites : t.locations}
            </div>
            {sec.items.map((item) => {
              const Icon = item.icon;
              const active = currentFolder === item.id;
              const droppable = !['recents', 'applications', 'macintosh'].includes(item.id);
              const isOver = dropTargetId === `sb-${item.id}`;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  onDragOver={(e) => {
                    if (!droppable) return;
                    const extFiles = hasExternalFiles(e.dataTransfer);
                    if (extFiles && item.id === 'trash') return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = extFiles ? 'copy' : 'move';
                    if (dropTargetId !== `sb-${item.id}`) setDropTargetId(`sb-${item.id}`);
                  }}
                  onDragLeave={() => {
                    if (dropTargetId === `sb-${item.id}`) setDropTargetId(null);
                  }}
                  onDrop={(e) => droppable && handleDropOnTarget(e, item.id)}
                  className={`w-full flex items-center gap-2 px-2 py-[5px] rounded-[5px] text-left text-[12.5px] transition-all ${
                    isOver
                      ? item.id === 'trash'
                        ? 'bg-red-500/20 ring-2 ring-red-500 text-red-600 dark:text-red-300'
                        : 'bg-[var(--mac-accent-soft)] ring-2 ring-[var(--mac-accent)] text-[var(--mac-accent)] font-medium'
                      : active
                      ? 'bg-black/10 dark:bg-white/15 font-medium'
                      : 'hover:bg-black/5 dark:hover:bg-white/10 text-neutral-700 dark:text-neutral-300'
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isOver && item.id === 'trash' ? 'text-red-500' : 'text-[var(--mac-accent)]'
                    }`}
                  />
                  <span className="truncate">{getFolderLabel(item.id, lang, item.label)}</span>
                </button>
              );
            })}
          </div>
        ))}
      </aside>

      {/* Main pane */}
      <div className="flex-1 min-w-0 flex flex-col bg-white dark:bg-[#1e1e20]">
        {/* Toolbar */}
        <div className="h-[42px] shrink-0 border-b border-black/10 dark:border-white/10 bg-[#f6f6f7] dark:bg-[#2a2a2d] px-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex items-center border border-black/15 dark:border-white/15 rounded-[5px] bg-white dark:bg-neutral-700 overflow-hidden shrink-0">
              <button
                type="button"
                aria-label="Back"
                disabled={histIdx === 0}
                onClick={() => setHistIdx((i) => Math.max(0, i - 1))}
                className="px-1.5 py-1 disabled:opacity-35 hover:bg-black/5 dark:hover:bg-white/10"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <div className="w-[1px] h-4 bg-black/10 dark:bg-white/15" />
              <button
                type="button"
                aria-label="Forward"
                disabled={histIdx === history.length - 1}
                onClick={() => setHistIdx((i) => Math.min(history.length - 1, i + 1))}
                className="px-1.5 py-1 disabled:opacity-35 hover:bg-black/5 dark:hover:bg-white/10"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <span className="font-semibold text-[13px] truncate">{folderLabel}</span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {currentFolder === 'trash' && items.length > 0 && (
              <button
                type="button"
                onClick={onEmptyTrash}
                className="px-2.5 py-1 rounded-[5px] text-[11.5px] font-medium border border-black/15 dark:border-white/15 bg-white dark:bg-neutral-700 hover:bg-neutral-100"
              >
                {t.emptyTrash}
              </button>
            )}
            {canCreate && (
              <>
                <button
                  type="button"
                  title={t.newFolder}
                  onClick={() => {
                    const count = files.filter((f) => f.parentId === currentFolder && f.name.startsWith('Untitled Folder')).length;
                    onCreateFolder(currentFolder, count === 0 ? 'Untitled Folder' : `Untitled Folder ${count + 1}`);
                  }}
                  className="p-1.5 rounded-[5px] hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title={t.newTextFile}
                  onClick={() => {
                    const count = files.filter((f) => f.parentId === currentFolder && f.name.startsWith('untitled')).length;
                    onCreateFile(
                      currentFolder,
                      count === 0 ? 'untitled.txt' : `untitled-${count + 1}.txt`,
                      ''
                    );
                  }}
                  className="p-1.5 rounded-[5px] hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <FilePlus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title={t.uploadFile}
                  onClick={() => uploadRef.current?.click()}
                  className="p-1.5 rounded-[5px] hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <Upload className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title={lang === 'ja' ? 'PCからフォルダをコピー' : 'Copy Folder from PC'}
                  onClick={() => folderUploadRef.current?.click()}
                  className="px-1.5 py-1 rounded-[5px] hover:bg-black/10 dark:hover:bg-white/10 text-[11px] font-medium flex items-center gap-1"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span className="hidden lg:inline">{lang === 'ja' ? 'フォルダ追加' : 'Folder'}</span>
                </button>
              </>
            )}

            {canCreate && fileClipboard && fileClipboard.ids.length > 0 && (
              <button
                type="button"
                title={
                  fileClipboard.mode === 'cut'
                    ? lang === 'ja'
                      ? '項目をここに移動'
                      : 'Move Item(s) Here'
                    : lang === 'ja'
                    ? '項目をペースト'
                    : 'Paste Item(s)'
                }
                onClick={() => handlePasteHere()}
                className="px-2 py-1 rounded-[5px] text-[11.5px] font-medium bg-[var(--mac-accent)] text-white hover:opacity-90 flex items-center gap-1"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>
                  {fileClipboard.mode === 'cut'
                    ? lang === 'ja'
                      ? `ここに移動 (${fileClipboard.ids.length})`
                      : `Move Here (${fileClipboard.ids.length})`
                    : lang === 'ja'
                    ? `ペースト (${fileClipboard.ids.length})`
                    : `Paste (${fileClipboard.ids.length})`}
                </span>
              </button>
            )}

            {selectedItems.length > 0 && currentFolder !== 'macintosh' && (
              <>
                <div className="w-[1px] h-4 bg-black/15 dark:bg-white/15 mx-0.5" />
                {selectedItems.length === 1 && selectedItem && (
                  <>
                    <button
                      type="button"
                      title={t.getInfo}
                      onClick={() => setInfoItem(selectedItem)}
                      className="p-1.5 rounded-[5px] hover:bg-black/10 dark:hover:bg-white/10"
                    >
                      <Info className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title={t.rename}
                      onClick={() => {
                        setRenamingId(selectedItem.id);
                        setRenameVal(selectedItem.name);
                      }}
                      className="p-1.5 rounded-[5px] hover:bg-black/10 dark:hover:bg-white/10"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  title={lang === 'ja' ? 'コピー' : 'Copy'}
                  onClick={() =>
                    setFileClipboard({ mode: 'copy', ids: selectedItems.map((s) => s.id) })
                  }
                  className="p-1.5 rounded-[5px] hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title={lang === 'ja' ? 'カット' : 'Cut'}
                  onClick={() =>
                    setFileClipboard({ mode: 'cut', ids: selectedItems.map((s) => s.id) })
                  }
                  className="p-1.5 rounded-[5px] hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <Scissors className="w-3.5 h-3.5" />
                </button>
                {onMoveFile && currentFolder !== 'trash' && (
                  <button
                    type="button"
                    title={lang === 'ja' ? '移動先を選択…' : 'Move to…'}
                    onClick={() =>
                      openFolderPicker(
                        'move',
                        selectedItems.map((s) => s.id)
                      )
                    }
                    className="p-1.5 rounded-[5px] hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <FolderInput className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  title={t.duplicate}
                  onClick={() => selectedItems.forEach((s) => onDuplicateFile(s.id))}
                  className="p-1.5 rounded-[5px] hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <FilePlus className="w-3.5 h-3.5" />
                </button>
                {selectedItems.length === 1 && selectedItem && selectedItem.kind !== 'folder' && (
                  <button
                    type="button"
                    title={t.download}
                    onClick={() => triggerDownload(selectedItem)}
                    className="p-1.5 rounded-[5px] hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                )}
                {currentFolder === 'trash' ? (
                  <button
                    type="button"
                    title={t.putBack}
                    onClick={() => {
                      selectedItems.forEach((s) => onRestoreFromTrash(s.id));
                      setSelectedIds([]);
                    }}
                    className="p-1.5 rounded-[5px] hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    title={t.moveToTrash}
                    onClick={() => {
                      selectedItems.forEach((s) => onMoveToTrash(s.id));
                      setSelectedIds([]);
                    }}
                    className="p-1.5 rounded-[5px] hover:bg-red-500/15 hover:text-red-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </>
            )}

            <div className="flex items-center border border-black/15 dark:border-white/15 rounded-[5px] overflow-hidden bg-white dark:bg-neutral-700 ml-1">
              <button
                type="button"
                aria-label="Icon view"
                onClick={() => setViewMode('icons')}
                className={`p-1 ${viewMode === 'icons' ? 'bg-black/10 dark:bg-white/20' : ''}`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="List view"
                onClick={() => setViewMode('list')}
                className={`p-1 ${viewMode === 'list' ? 'bg-black/10 dark:bg-white/20' : ''}`}
              >
                <List className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Column view"
                onClick={() => setViewMode('columns')}
                className={`p-1 ${viewMode === 'columns' ? 'bg-black/10 dark:bg-white/20' : ''}`}
              >
                <Columns className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1.5 bg-white dark:bg-neutral-700 border border-black/15 dark:border-white/15 rounded-[5px] px-2 h-6 w-32">
              <Search className="w-3 h-3 text-neutral-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.search}
                className="flex-1 min-w-0 bg-transparent text-[11.5px] outline-none"
              />
            </div>
          </div>
        </div>

        {/* File area (also accepts drag-and-drop files from your computer + rubber-band marquee select) */}
        <div
          ref={fileAreaRef}
          className={`relative flex-1 overflow-auto mac-scrollbar transition-colors ${
            externalDragOverArea ? 'bg-[var(--mac-accent-soft)]/50 ring-2 ring-inset ring-[var(--mac-accent)]' : ''
          }`}
          onContextMenu={openEmptyAreaContextMenu}
          onClick={() => {
            if (suppressClearClickRef.current) {
              suppressClearClickRef.current = false;
              return;
            }
            setSelectedId(null);
          }}
          onMouseDown={(e) => {
            if (e.button !== 0) return;
            if (currentFolder === 'applications' || viewMode === 'columns') return;
            const target = e.target as HTMLElement;
            if (target.closest('[data-finder-item-id], button, input, a')) return;
            const container = fileAreaRef.current;
            if (!container) return;

            const addMode = e.shiftKey || e.metaKey || e.ctrlKey;
            const baseSelection = addMode ? [...selectedIds] : [];
            if (!addMode) setSelectedIds([]);

            const getLocalPt = (cx: number, cy: number) => {
              const s = getViewportScale();
              const cr = container.getBoundingClientRect();
              return {
                x: (cx - cr.left) / s + container.scrollLeft,
                y: (cy - cr.top) / s + container.scrollTop,
              };
            };

            const startPt = getLocalPt(e.clientX, e.clientY);
            setMarquee({ x1: startPt.x, y1: startPt.y, x2: startPt.x, y2: startPt.y });

            const computeHits = (x1: number, y1: number, x2: number, y2: number) => {
              const mLeft = Math.min(x1, x2);
              const mRight = Math.max(x1, x2);
              const mTop = Math.min(y1, y2);
              const mBottom = Math.max(y1, y2);
              if (mRight - mLeft < 3 && mBottom - mTop < 3) {
                return addMode ? baseSelection : [];
              }
              suppressClearClickRef.current = true;
              const s = getViewportScale();
              const cr = container.getBoundingClientRect();
              const hits = new Set<string>();
              container.querySelectorAll<HTMLElement>('[data-finder-item-id]').forEach((node) => {
                const id = node.dataset.finderItemId;
                if (!id) return;
                const r = node.getBoundingClientRect();
                const iLeft = (r.left - cr.left) / s + container.scrollLeft;
                const iRight = (r.right - cr.left) / s + container.scrollLeft;
                const iTop = (r.top - cr.top) / s + container.scrollTop;
                const iBottom = (r.bottom - cr.top) / s + container.scrollTop;
                if (iLeft < mRight && iRight > mLeft && iTop < mBottom && iBottom > mTop) {
                  hits.add(id);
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

            const onMove = (ev: MouseEvent) => {
              const pt = getLocalPt(ev.clientX, ev.clientY);
              const maxW = Math.max(container.clientWidth, container.scrollWidth);
              const maxH = Math.max(container.clientHeight, container.scrollHeight);
              const cx = Math.max(0, Math.min(maxW, pt.x));
              const cy = Math.max(0, Math.min(maxH, pt.y));
              setMarquee({ x1: startPt.x, y1: startPt.y, x2: cx, y2: cy });
              setSelectedIds(computeHits(startPt.x, startPt.y, cx, cy));
            };
            const onUp = (ev: MouseEvent) => {
              const pt = getLocalPt(ev.clientX, ev.clientY);
              const maxW = Math.max(container.clientWidth, container.scrollWidth);
              const maxH = Math.max(container.clientHeight, container.scrollHeight);
              const cx = Math.max(0, Math.min(maxW, pt.x));
              const cy = Math.max(0, Math.min(maxH, pt.y));
              setSelectedIds(computeHits(startPt.x, startPt.y, cx, cy));
              setMarquee(null);
              window.removeEventListener('mousemove', onMove);
              window.removeEventListener('mouseup', onUp);
            };
            window.addEventListener('mousemove', onMove);
            window.addEventListener('mouseup', onUp);
          }}
          onTouchStart={(e) => {
            if (e.touches.length !== 1) return;
            if (currentFolder === 'applications' || viewMode === 'columns') return;
            const target = e.target as HTMLElement;
            if (target.closest('[data-finder-item-id], button, input, a')) return;
            const container = fileAreaRef.current;
            if (!container) return;

            const t0 = e.touches[0];
            const touchId = t0.identifier;
            const startClientX = t0.clientX;
            const startClientY = t0.clientY;
            let activeMarquee = false;

            const getLocalPt = (cx: number, cy: number) => {
              const s = getViewportScale();
              const cr = container.getBoundingClientRect();
              return {
                x: (cx - cr.left) / s + container.scrollLeft,
                y: (cy - cr.top) / s + container.scrollTop,
              };
            };

            const startPt = getLocalPt(startClientX, startClientY);
            let lastClientX = startClientX;
            let lastClientY = startClientY;

            const computeHits = (x1: number, y1: number, x2: number, y2: number) => {
              const mLeft = Math.min(x1, x2);
              const mRight = Math.max(x1, x2);
              const mTop = Math.min(y1, y2);
              const mBottom = Math.max(y1, y2);
              if (mRight - mLeft < 3 && mBottom - mTop < 3) return [];
              suppressClearClickRef.current = true;
              const s = getViewportScale();
              const cr = container.getBoundingClientRect();
              const hits = new Set<string>();
              container.querySelectorAll<HTMLElement>('[data-finder-item-id]').forEach((node) => {
                const id = node.dataset.finderItemId;
                if (!id) return;
                const r = node.getBoundingClientRect();
                const iLeft = (r.left - cr.left) / s + container.scrollLeft;
                const iRight = (r.right - cr.left) / s + container.scrollLeft;
                const iTop = (r.top - cr.top) / s + container.scrollTop;
                const iBottom = (r.bottom - cr.top) / s + container.scrollTop;
                if (iLeft < mRight && iRight > mLeft && iTop < mBottom && iBottom > mTop) {
                  hits.add(id);
                }
              });
              return Array.from(hits);
            };

            const onTouchMove = (ev: TouchEvent) => {
              const t = Array.from(ev.touches).find((item) => item.identifier === touchId);
              if (!t) return;
              const dx = t.clientX - startClientX;
              const dy = t.clientY - startClientY;
              if (!activeMarquee) {
                if (Math.hypot(dx, dy) < 5) return;
                const canScroll = container.scrollHeight > container.clientHeight + 6;
                if (canScroll && Math.abs(dy) > Math.abs(dx) * 1.4) {
                  window.removeEventListener('touchmove', onTouchMove);
                  window.removeEventListener('touchend', onTouchEnd);
                  window.removeEventListener('touchcancel', onTouchEnd);
                  return;
                }
                activeMarquee = true;
                setSelectedIds([]);
              }
              ev.preventDefault();
              lastClientX = t.clientX;
              lastClientY = t.clientY;
              const pt = getLocalPt(lastClientX, lastClientY);
              const maxW = Math.max(container.clientWidth, container.scrollWidth);
              const maxH = Math.max(container.clientHeight, container.scrollHeight);
              const cx = Math.max(0, Math.min(maxW, pt.x));
              const cy = Math.max(0, Math.min(maxH, pt.y));
              setMarquee({ x1: startPt.x, y1: startPt.y, x2: cx, y2: cy });
              setSelectedIds(computeHits(startPt.x, startPt.y, cx, cy));
            };

            const onTouchEnd = () => {
              if (activeMarquee) {
                const pt = getLocalPt(lastClientX, lastClientY);
                const maxW = Math.max(container.clientWidth, container.scrollWidth);
                const maxH = Math.max(container.clientHeight, container.scrollHeight);
                const cx = Math.max(0, Math.min(maxW, pt.x));
                const cy = Math.max(0, Math.min(maxH, pt.y));
                setSelectedIds(computeHits(startPt.x, startPt.y, cx, cy));
                setMarquee(null);
              }
              window.removeEventListener('touchmove', onTouchMove);
              window.removeEventListener('touchend', onTouchEnd);
              window.removeEventListener('touchcancel', onTouchEnd);
            };

            window.addEventListener('touchmove', onTouchMove, { passive: false });
            window.addEventListener('touchend', onTouchEnd);
            window.addEventListener('touchcancel', onTouchEnd);
          }}
          onDragOver={(e) => {
            if (!hasExternalFiles(e.dataTransfer)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            if (!externalDragOverArea) setExternalDragOverArea(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setExternalDragOverArea(false);
            }
          }}
          onDrop={(e) => {
            if (!hasExternalFiles(e.dataTransfer)) return;
            e.preventDefault();
            e.stopPropagation();
            setExternalDragOverArea(false);
            setDropTargetId(null);
            const snap = captureExternalDrop(e.dataTransfer);
            const target = canCreate ? (currentFolder === 'icloud' ? 'documents' : currentFolder) : 'downloads';
            uploadBatch(target, snap);
          }}
        >
          {marquee && (
            <div
              className="pointer-events-none absolute border border-[var(--mac-accent)] bg-[var(--mac-accent)]/20 rounded-[2px] z-20"
              style={{
                left: Math.min(marquee.x1, marquee.x2),
                top: Math.min(marquee.y1, marquee.y2),
                width: Math.abs(marquee.x2 - marquee.x1),
                height: Math.abs(marquee.y2 - marquee.y1),
              }}
            />
          )}
          {externalDragOverArea && (
            <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-full mac-popover shadow-lg text-[12px] font-medium text-neutral-900 dark:text-neutral-100 border border-black/10 dark:border-white/15">
              {t.dropToCopyTo(
                canCreate
                  ? folderLabel
                  : getFolderLabel('downloads', lang, 'Downloads')
              )}
            </div>
          )}
          {currentFolder === 'applications' ? (
            <div className="p-4 grid grid-cols-[repeat(auto-fill,minmax(98px,1fr))] gap-4">
              {visibleApps.map((app) => (
                <button
                  key={app.id}
                  type="button"
                  onDoubleClick={() => onOpenApp(app.id)}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedId(app.id);
                  }}
                  className={`flex flex-col items-center gap-1.5 p-2 rounded-lg text-center ${
                    selectedIds.includes(app.id) ? 'bg-[var(--mac-accent-soft)]' : 'hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  <AppIcon appId={app.id} size={50} />
                  <span className="text-[11.5px] leading-tight">{getAppName(app.id, lang)}</span>
                </button>
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-neutral-400 text-[13px] gap-2 p-6">
              <div>{currentFolder === 'trash' ? t.trashEmpty : t.folderEmpty}</div>
              {canCreate && (
                <button
                  type="button"
                  onClick={() => uploadRef.current?.click()}
                  className="text-[12px] text-[var(--mac-accent)] hover:underline"
                >
                  {t.uploadPrompt}
                </button>
              )}
            </div>
          ) : viewMode === 'icons' ? (
            <div className="p-4 grid grid-cols-[repeat(auto-fill,minmax(108px,1fr))] gap-4">
              {items.map((item) => {
                const selected = selectedIds.includes(item.id);
                const isRenaming = renamingId === item.id;
                const isDragging = dragItemIds.includes(item.id);
                const isDropOver =
                  item.kind === 'folder' && dropTargetId === item.id && !dragItemIds.includes(item.id);
                return (
                  <div
                    key={item.id}
                    data-finder-item-id={item.id}
                    draggable={currentFolder !== 'macintosh' && !isRenaming}
                    onDragStart={(e) => handleDragStart(e, item)}
                    onDragEnd={handleDragEnd}
                    onDragOver={(e) => {
                      if (item.kind !== 'folder' || dragItemIds.includes(item.id)) return;
                      e.preventDefault();
                      const ext = hasExternalFiles(e.dataTransfer);
                      e.dataTransfer.dropEffect = ext ? 'copy' : 'move';
                      if (dropTargetId !== item.id) setDropTargetId(item.id);
                    }}
                    onDragLeave={() => {
                      if (dropTargetId === item.id) setDropTargetId(null);
                    }}
                    onDrop={(e) => item.kind === 'folder' && handleDropOnTarget(e, item.id)}
                    onClick={(e) => handleItemClick(e, item)}
                    onDoubleClick={() => handleOpenItem(item)}
                    onContextMenu={(e) => openItemContextMenu(e, item)}
                    className={`flex flex-col items-center gap-1.5 p-2 rounded-lg text-center cursor-default transition-all ${
                      isDragging ? 'opacity-45 scale-95' : ''
                    } ${
                      isDropOver
                        ? 'bg-[var(--mac-accent-soft)] ring-2 ring-[var(--mac-accent)] scale-[1.04]'
                        : selected
                        ? 'bg-[var(--mac-accent-soft)]'
                        : 'hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                  >
                    {renderFileGlyph(item, 48)}
                    {isRenaming ? (
                      <input
                        autoFocus
                        value={renameVal}
                        onChange={(e) => setRenameVal(e.target.value)}
                        onBlur={commitRename}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitRename();
                          if (e.key === 'Escape') setRenamingId(null);
                        }}
                        onClick={(e) => e.stopPropagation()}
                        className="w-full text-[11.5px] text-center bg-white dark:bg-neutral-800 border border-[var(--mac-accent)] rounded px-1 outline-none"
                      />
                    ) : (
                      <span
                        className={`text-[11.5px] leading-tight line-clamp-2 break-all px-1 rounded ${
                          selected ? 'bg-[var(--mac-accent)] text-white' : ''
                        }`}
                      >
                        {item.name}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ) : viewMode === 'columns' ? (
            <div className="h-full flex divide-x divide-black/10 dark:divide-white/10">
              <div className="w-[240px] shrink-0 overflow-y-auto mac-scrollbar py-1">
                {items.map((item) => {
                  const isRenaming = renamingId === item.id;
                  const isDropOver =
                    item.kind === 'folder' && dropTargetId === item.id && !dragItemIds.includes(item.id);
                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      data-finder-item-id={item.id}
                      draggable={currentFolder !== 'macintosh' && !isRenaming}
                      onDragStart={(e) => handleDragStart(e, item)}
                      onDragEnd={handleDragEnd}
                      onDragOver={(e) => {
                        if (item.kind !== 'folder' || dragItemIds.includes(item.id)) return;
                        e.preventDefault();
                        const ext = hasExternalFiles(e.dataTransfer);
                        e.dataTransfer.dropEffect = ext ? 'copy' : 'move';
                        if (dropTargetId !== item.id) setDropTargetId(item.id);
                      }}
                      onDragLeave={() => {
                        if (dropTargetId === item.id) setDropTargetId(null);
                      }}
                      onDrop={(e) => item.kind === 'folder' && handleDropOnTarget(e, item.id)}
                      onClick={(e) => handleItemClick(e, item)}
                      onDoubleClick={() => handleOpenItem(item)}
                      onContextMenu={(e) => openItemContextMenu(e, item)}
                      className={`w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left text-[12.5px] cursor-default transition-all ${
                        dragItemIds.includes(item.id) ? 'opacity-45' : ''
                      } ${
                        isDropOver
                          ? 'bg-[var(--mac-accent-soft)] ring-2 ring-inset ring-[var(--mac-accent)]'
                          : selectedIds.includes(item.id)
                          ? 'bg-[var(--mac-accent)] text-white'
                          : 'hover:bg-black/5 dark:hover:bg-white/5'
                      }`}
                    >
                      {isRenaming ? (
                        <input
                          autoFocus
                          value={renameVal}
                          onChange={(e) => setRenameVal(e.target.value)}
                          onBlur={commitRename}
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') commitRename();
                            if (e.key === 'Escape') setRenamingId(null);
                          }}
                          className="flex-1 min-w-0 text-[12px] bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 border border-[var(--mac-accent)] rounded px-1.5 py-0.5 outline-none"
                        />
                      ) : (
                        <span className="truncate">{item.name}</span>
                      )}
                      {item.kind === 'folder' && <ChevronRight className="w-3.5 h-3.5 opacity-60 shrink-0" />}
                    </div>
                  );
                })}
              </div>
              <div className="flex-1 p-6 flex flex-col items-center justify-center text-center">
                {selectedItem ? (
                  <div className="max-w-sm space-y-3">
                    <div className="flex justify-center">{renderFileGlyph(selectedItem, 76)}</div>
                    <div className="text-[15px] font-semibold break-all">{selectedItem.name}</div>
                    <div className="text-[12px] text-neutral-500">
                      {selectedItem.kind.toUpperCase()} · {selectedItem.size} · {selectedItem.modified}
                    </div>
                    <div className="flex justify-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => handleOpenItem(selectedItem)}
                        className="px-3 py-1 rounded-md bg-[var(--mac-accent)] text-white text-[12px] font-medium"
                      >
                        {selectedItem.kind === 'folder'
                          ? t.openFolder
                          : isPdfFile(selectedItem)
                          ? t.openInReader
                          : isVideoFile(selectedItem)
                          ? t.openInVlc
                          : isAudioFile(selectedItem)
                          ? t.openInMusic
                          : isImageFile(selectedItem)
                          ? t.openInGimp
                          : isVSCodeFile(selectedItem)
                          ? t.openInVSCode
                          : isUnsuitableFileType(selectedItem)
                          ? t.openWithEllipsis
                          : t.openEdit}
                      </button>
                      {selectedItem.kind !== 'folder' && (
                        <button
                          type="button"
                          onClick={() => triggerDownload(selectedItem)}
                          className="px-3 py-1 rounded-md border border-black/15 dark:border-white/15 text-[12px]"
                        >
                          {t.downloadShort}
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-[12.5px] text-neutral-400">{t.selectPreview}</div>
                )}
              </div>
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-[12px]">
              <thead>
                <tr className="border-b border-black/10 dark:border-white/10 text-neutral-500 font-medium bg-[#fafafa] dark:bg-[#252528]">
                  <th className="py-1.5 px-3">{t.colName}</th>
                  <th className="py-1.5 px-3">{t.colModified}</th>
                  <th className="py-1.5 px-3">{t.colSize}</th>
                  <th className="py-1.5 px-3">{t.colKind}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const isRenaming = renamingId === item.id;
                  const isDropOver =
                    item.kind === 'folder' && dropTargetId === item.id && !dragItemIds.includes(item.id);
                  return (
                    <tr
                      key={item.id}
                      data-finder-item-id={item.id}
                      draggable={currentFolder !== 'macintosh' && !isRenaming}
                      onDragStart={(e) => handleDragStart(e, item)}
                      onDragEnd={handleDragEnd}
                      onDragOver={(e) => {
                        if (item.kind !== 'folder' || dragItemIds.includes(item.id)) return;
                        e.preventDefault();
                        const ext = hasExternalFiles(e.dataTransfer);
                        e.dataTransfer.dropEffect = ext ? 'copy' : 'move';
                        if (dropTargetId !== item.id) setDropTargetId(item.id);
                      }}
                      onDragLeave={() => {
                        if (dropTargetId === item.id) setDropTargetId(null);
                      }}
                      onDrop={(e) => item.kind === 'folder' && handleDropOnTarget(e, item.id)}
                      onClick={(e) => handleItemClick(e, item)}
                      onDoubleClick={() => handleOpenItem(item)}
                      onContextMenu={(e) => openItemContextMenu(e, item)}
                      className={`border-b border-black/5 dark:border-white/5 transition-all ${
                        dragItemIds.includes(item.id) ? 'opacity-45' : ''
                      } ${
                        isDropOver
                          ? 'bg-[var(--mac-accent-soft)] ring-2 ring-inset ring-[var(--mac-accent)]'
                          : selectedIds.includes(item.id)
                          ? 'bg-[var(--mac-accent)] text-white'
                          : 'hover:bg-black/5 dark:hover:bg-white/5'
                      }`}
                    >
                      <td className="py-1.5 px-3 font-medium">
                        {isRenaming ? (
                          <input
                            autoFocus
                            value={renameVal}
                            onChange={(e) => setRenameVal(e.target.value)}
                            onBlur={commitRename}
                            onClick={(e) => e.stopPropagation()}
                            onDoubleClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === 'Enter') commitRename();
                              if (e.key === 'Escape') setRenamingId(null);
                            }}
                            className="w-full max-w-[260px] text-[12px] bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 border border-[var(--mac-accent)] rounded px-1.5 py-0.5 outline-none"
                          />
                        ) : (
                          item.name
                        )}
                      </td>
                      <td className="py-1.5 px-3 opacity-80">{item.modified}</td>
                      <td className="py-1.5 px-3 opacity-80 tabular-nums">{item.size}</td>
                      <td className="py-1.5 px-3 opacity-80 capitalize">{item.kind}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Path & Status bar */}
        <div className="h-[24px] shrink-0 border-t border-black/10 dark:border-white/10 bg-[#f6f6f7] dark:bg-[#2a2a2d] px-3 flex items-center justify-between text-[11px] text-neutral-500">
          <span>Macintosh HD &gt; {folderLabel}</span>
          <span>
            {currentFolder === 'applications'
              ? t.appsCount(visibleApps.length)
              : selectedItems.length > 0
              ? `${selectedItems.length} of ${items.length} selected`
              : t.itemsCount(items.length)}
          </span>
        </div>
      </div>

      {/* Editable Quick Look Modal */}
      {quickLook && (
        <div
          onClick={() => setQuickLookId(null)}
          className="fixed inset-0 z-[995] bg-black/40 backdrop-blur-sm flex items-center justify-center p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-[640px] max-w-full max-h-[82%] rounded-xl overflow-hidden bg-white dark:bg-[#232325] mac-window-shadow flex flex-col"
          >
            <div className="h-10 px-3.5 flex items-center justify-between border-b border-black/10 dark:border-white/10 bg-[#f4f4f6] dark:bg-[#2c2c2f]">
              <span className="text-[12.5px] font-semibold truncate">{quickLook.name}</span>
              <div className="flex items-center gap-1.5">
                {quickLook.kind !== 'image' && (
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateFile(quickLook.id, {
                        content: editorDraft,
                        sizeBytes: new Blob([editorDraft]).size,
                        size: `${Math.max(1, Math.round(new Blob([editorDraft]).size / 1024))} KB`,
                        modified: 'Just now',
                      });
                      setQuickLookId(null);
                    }}
                    className="px-2.5 py-1 rounded bg-[var(--mac-accent)] text-white text-[11.5px] font-medium flex items-center gap-1"
                  >
                    <Save className="w-3 h-3" /> {t.save}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => triggerDownload(quickLook)}
                  className="p-1.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  title={t.downloadShort}
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Close preview"
                  onClick={() => setQuickLookId(null)}
                  className="p-1.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="p-5 overflow-auto mac-scrollbar flex-1 flex flex-col">
              {quickLook.kind === 'image' && quickLook.imageSrc ? (
                <img
                  src={quickLook.imageSrc}
                  alt={quickLook.name}
                  referrerPolicy="no-referrer"
                  className="w-full rounded-lg object-contain max-h-[430px]"
                />
              ) : (
                <textarea
                  value={editorDraft}
                  onChange={(e) => setEditorDraft(e.target.value)}
                  className="w-full flex-1 min-h-[300px] bg-transparent outline-none resize-none font-mono text-[13px] leading-relaxed selectable"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Get Info Modal */}
      {infoItem && (
        <div
          onClick={() => setInfoItem(null)}
          className="fixed inset-0 z-[995] bg-black/25 flex items-center justify-center p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-[320px] rounded-xl bg-[#f5f5f7] dark:bg-[#2a2a2d] mac-window-shadow p-4 space-y-3 text-[12px]"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[13px]">{infoItem.name} {t.infoSuffix}</span>
              <button type="button" onClick={() => setInfoItem(null)}>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex items-center gap-3 pb-3 border-b border-black/10 dark:border-white/10">
              {renderFileGlyph(infoItem, 44)}
              <div className="min-w-0">
                <div className="font-semibold truncate">{infoItem.name}</div>
                <div className="text-neutral-500">{infoItem.size}</div>
              </div>
            </div>
            <div className="grid grid-cols-[76px_1fr] gap-y-1.5">
              <span className="text-neutral-500">{t.kind}</span>
              <span className="capitalize">{infoItem.kind}</span>
              <span className="text-neutral-500">{t.size}</span>
              <span className="tabular-nums">{infoItem.sizeBytes ? `${infoItem.sizeBytes.toLocaleString()} bytes` : infoItem.size}</span>
              <span className="text-neutral-500">{t.where}</span>
              <span className="capitalize">Macintosh HD / {getFolderLabel(infoItem.parentId, lang, infoItem.parentId)}</span>
              <span className="text-neutral-500">{t.modified}</span>
              <span>{infoItem.modified}</span>
            </div>
          </div>
        </div>
      )}
      {/* Move / Copy To Folder Modal */}
      {folderPicker && (
        <div
          onClick={() => setFolderPicker(null)}
          className="fixed inset-0 z-[996] bg-black/30 backdrop-blur-[2px] flex items-center justify-center p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-[340px] max-w-full rounded-xl bg-[#f5f5f7] dark:bg-[#2a2a2d] mac-window-shadow p-4 space-y-3 text-[12.5px]"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[13.5px]">
                {folderPicker.mode === 'move'
                  ? lang === 'ja'
                    ? `${folderPicker.ids.length}個の項目を移動`
                    : `Move ${folderPicker.ids.length === 1 ? 'Item' : `${folderPicker.ids.length} Items`} to…`
                  : lang === 'ja'
                  ? `${folderPicker.ids.length}個の項目をコピー`
                  : `Copy ${folderPicker.ids.length === 1 ? 'Item' : `${folderPicker.ids.length} Items`} to…`}
              </span>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setFolderPicker(null)}
                className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="max-h-[240px] overflow-y-auto mac-scrollbar rounded-lg border border-black/10 dark:border-white/10 bg-white dark:bg-[#1e1e20] divide-y divide-black/5 dark:divide-white/5">
              {getMoveTargetsFor(folderPicker.ids).map((dst) => {
                const active = pickerDestId === dst.id;
                return (
                  <button
                    key={dst.id}
                    type="button"
                    onClick={() => setPickerDestId(dst.id)}
                    className={`w-full px-3 py-2 flex items-center gap-2 text-left transition-colors ${
                      active
                        ? 'bg-[var(--mac-accent)] text-white font-medium'
                        : 'hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                  >
                    <FolderIcon size={18} />
                    <span className="truncate">{dst.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setFolderPicker(null)}
                className="px-3 py-1 rounded-[6px] border border-black/15 dark:border-white/15 bg-white dark:bg-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-600 text-[12px]"
              >
                {lang === 'ja' ? 'キャンセル' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (folderPicker.mode === 'move') {
                    folderPicker.ids.forEach((id) => onMoveFile?.(id, pickerDestId));
                    setSelectedIds([]);
                  } else if (onCopyFile) {
                    folderPicker.ids.forEach((id) => onCopyFile(id, pickerDestId));
                  } else {
                    folderPicker.ids.forEach((id) => onDuplicateFile(id));
                  }
                  setFolderPicker(null);
                }}
                className="px-3.5 py-1 rounded-[6px] bg-[var(--mac-accent)] text-white font-medium text-[12px] hover:opacity-90"
              >
                {folderPicker.mode === 'move'
                  ? lang === 'ja'
                    ? 'ここに移動'
                    : 'Move Here'
                  : lang === 'ja'
                  ? 'ここにコピー'
                  : 'Copy Here'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
