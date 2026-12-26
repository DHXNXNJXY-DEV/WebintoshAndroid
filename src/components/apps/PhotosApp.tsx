import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Film,
  FlipHorizontal,
  FlipVertical,
  FolderPlus,
  Heart,
  Image as ImageIcon,
  Images,
  Info,
  MapPin,
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { AppId, FileItem } from '../../types/os';
import { isImageFile, isVideoFile } from '../../utils/fileAssociations';
import { AndroidFsEntry, AndroidFsRoots, getAndroidFileBridge } from '../../utils/androidBridge';

interface PhotosAppProps {
  files: FileItem[];
  openFileId?: string;
  openFileSeq?: number;
  onUploadFile?: (parentId: string, file: File) => void;
  onMoveToTrash?: (fileId: string) => void;
  onRestoreFromTrash?: (fileId: string) => void;
  onOpenApp?: (appId: AppId, payload?: Record<string, unknown>) => void;
  onShowToast?: (message: string) => void;
}

type GroupingMode = 'years' | 'months' | 'days' | 'all';
type SidebarSection =
  | 'library'
  | 'recents'
  | 'favorites'
  | 'deleted'
  | 'videos'
  | 'portraits'
  | 'landscapes'
  | `album:${string}`;

type FilterPresetId =
  | 'original'
  | 'vivid'
  | 'dramatic'
  | 'mono'
  | 'silvertone'
  | 'noir'
  | 'warm'
  | 'cool';

interface PhotoEditState {
  exposure: number; // -100..100
  brightness: number; // -100..100
  contrast: number; // -100..100
  saturation: number; // -100..100
  warmth: number; // -100..100
  hue: number; // -180..180
  bw: boolean;
  filter: FilterPresetId;
  rotate: number; // 0 | 90 | 180 | 270
  flipH: boolean;
  flipV: boolean;
}

const DEFAULT_EDIT: PhotoEditState = {
  exposure: 0,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  hue: 0,
  bw: false,
  filter: 'original',
  rotate: 0,
  flipH: false,
  flipV: false,
};

const FILTER_PRESETS: { id: FilterPresetId; label: string; css: string }[] = [
  { id: 'original', label: 'Original', css: '' },
  { id: 'vivid', label: 'Vivid', css: 'saturate(1.38) contrast(1.08)' },
  { id: 'dramatic', label: 'Dramatic', css: 'contrast(1.28) brightness(0.92) saturate(0.82)' },
  { id: 'mono', label: 'Mono', css: 'grayscale(1) contrast(1.06)' },
  { id: 'silvertone', label: 'Silvertone', css: 'grayscale(1) contrast(1.25) brightness(1.06)' },
  { id: 'noir', label: 'Noir', css: 'grayscale(1) contrast(1.55) brightness(0.85)' },
  { id: 'warm', label: 'Warm', css: 'sepia(0.28) saturate(1.18) brightness(1.03)' },
  { id: 'cool', label: 'Cool', css: 'hue-rotate(12deg) saturate(0.92) brightness(1.02)' },
];

interface PhotoAlbum {
  id: string;
  name: string;
  itemIds: string[];
  createdAt: string;
}

interface PhotoRecord {
  id: string;
  title: string;
  filename: string;
  src: string;
  kind: 'image' | 'video';
  dateIso: string;
  dateLabel: string;
  location: string;
  camera: string;
  lens: string;
  dimensions: string;
  sizeLabel: string;
  orientation: 'landscape' | 'portrait' | 'square';
  fileId: string;
}

interface PersistedPhotosState {
  favorites: string[];
  albums: PhotoAlbum[];
  edits: Record<string, PhotoEditState>;
}

const STORAGE_KEY = 'webintosh_photos_state_v2';

const DEFAULT_PERSISTED: PersistedPhotosState = {
  favorites: [],
  albums: [],
  edits: {},
};

function loadPersisted(): PersistedPhotosState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PERSISTED;
    const parsed = JSON.parse(raw) as Partial<PersistedPhotosState>;
    return {
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      albums: Array.isArray(parsed.albums) ? parsed.albums : [],
      edits: parsed.edits && typeof parsed.edits === 'object' ? parsed.edits : {},
    };
  } catch {
    return DEFAULT_PERSISTED;
  }
}

function buildFilterCss(edit?: PhotoEditState): string {
  if (!edit) return 'none';
  const preset = FILTER_PRESETS.find((p) => p.id === edit.filter)?.css || '';
  const brightness = Math.max(0.2, 1 + edit.brightness / 120 + edit.exposure / 160);
  const contrast = Math.max(0.2, 1 + edit.contrast / 120);
  const saturate = edit.bw ? 0 : Math.max(0, 1 + edit.saturation / 100);
  const sepia = edit.warmth > 0 ? edit.warmth / 160 : 0;
  const hueRotate = edit.hue + (edit.warmth < 0 ? edit.warmth * 0.28 : 0);

  const parts: string[] = [];
  if (preset) parts.push(preset);
  if (brightness !== 1) parts.push(`brightness(${brightness.toFixed(2)})`);
  if (contrast !== 1) parts.push(`contrast(${contrast.toFixed(2)})`);
  if (saturate !== 1) parts.push(`saturate(${saturate.toFixed(2)})`);
  if (sepia > 0) parts.push(`sepia(${sepia.toFixed(2)})`);
  if (hueRotate !== 0) parts.push(`hue-rotate(${Math.round(hueRotate)}deg)`);
  return parts.length > 0 ? parts.join(' ') : 'none';
}

function buildTransformCss(edit?: PhotoEditState): string {
  if (!edit) return 'none';
  const parts: string[] = [];
  if (edit.rotate) parts.push(`rotate(${edit.rotate}deg)`);
  if (edit.flipH || edit.flipV) {
    parts.push(`scale(${edit.flipH ? -1 : 1}, ${edit.flipV ? -1 : 1})`);
  }
  return parts.length > 0 ? parts.join(' ') : 'none';
}

function formatGroupHeader(dateIso: string, mode: GroupingMode): string {
  const d = new Date(dateIso);
  if (Number.isNaN(d.getTime())) return 'Recent';
  if (mode === 'years') return String(d.getFullYear());
  if (mode === 'months') {
    return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }
  if (mode === 'days') {
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' });
  }
  return 'All Photos';
}

function isEdited(edit?: PhotoEditState): boolean {
  if (!edit) return false;
  return (
    edit.exposure !== 0 ||
    edit.brightness !== 0 ||
    edit.contrast !== 0 ||
    edit.saturation !== 0 ||
    edit.warmth !== 0 ||
    edit.hue !== 0 ||
    edit.bw ||
    edit.filter !== 'original' ||
    edit.rotate !== 0 ||
    edit.flipH ||
    edit.flipV
  );
}

const PhotoThumbImage: React.FC<{
  photo: PhotoRecord;
  edit?: PhotoEditState;
  className?: string;
}> = ({ photo, edit, className = '' }) => {
  const [failed, setFailed] = useState(false);

  if (photo.kind === 'video') {
    return (
      <div className={`relative w-full h-full bg-neutral-900 flex items-center justify-center ${className}`}>
        <video
          src={photo.src}
          muted
          playsInline
          preload="metadata"
          className="w-full h-full object-cover"
        />
        <span className="absolute bottom-1.5 right-1.5 flex items-center gap-1 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">
          <Film className="w-2.5 h-2.5" />
          Video
        </span>
      </div>
    );
  }

  if (failed || !photo.src) {
    return (
      <div
        className={`w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-neutral-200 to-neutral-300 dark:from-neutral-800 dark:to-neutral-900 text-neutral-500 p-3 text-center ${className}`}
      >
        <ImageIcon className="w-6 h-6 opacity-60 mb-1" />
        <span className="text-[10.5px] font-medium truncate max-w-full">{photo.title}</span>
      </div>
    );
  }

  return (
    <img
      src={photo.src}
      alt={photo.title}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`w-full h-full object-cover transition-transform duration-300 select-none ${className}`}
      style={{
        filter: buildFilterCss(edit),
        transform: buildTransformCss(edit),
      }}
      draggable={false}
    />
  );
};

export const PhotosApp: React.FC<PhotosAppProps> = ({
  files,
  openFileId,
  openFileSeq,
  onUploadFile,
  onMoveToTrash,
  onRestoreFromTrash,
  onOpenApp,
  onShowToast,
}) => {
  const [persisted, setPersisted] = useState<PersistedPhotosState>(loadPersisted);
  const [section, setSection] = useState<SidebarSection>('library');
  const [grouping, setGrouping] = useState<GroupingMode>('all');
  const [zoomLevel, setZoomLevel] = useState<number>(3); // 1 (small) .. 5 (large)
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [showInfo, setShowInfo] = useState(false);
  const [showEditPanel, setShowEditPanel] = useState(false);
  const [showAlbumPopover, setShowAlbumPopover] = useState(false);
  const [creatingAlbum, setCreatingAlbum] = useState(false);
  const [newAlbumName, setNewAlbumName] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
    } catch {
      // ignore storage quota errors
    }
  }, [persisted]);

  const androidFb = useMemo(() => getAndroidFileBridge(), []);
  const [androidRefreshTick, setAndroidRefreshTick] = useState(0);

  useEffect(() => {
    if (!androidFb) return;
    const prev = window.__onAndroidStoragePermissionChanged;
    window.__onAndroidStoragePermissionChanged = () => {
      prev?.();
      setAndroidRefreshTick((v) => v + 1);
    };
    return () => {
      window.__onAndroidStoragePermissionChanged = prev;
    };
  }, [androidFb]);

  // Library strictly reflects real files in OS (plus Android Pictures/DCIM/Downloads on APK)
  const allPhotos = useMemo<PhotoRecord[]>(() => {
    const virtual = files
      .filter((f) => f.parentId !== 'trash' && f.kind !== 'folder' && (isImageFile(f) || isVideoFile(f)))
      .map((f): PhotoRecord => {
        const isVid = isVideoFile(f);
        const src = isVid ? f.mediaUrl || '' : f.imageSrc || '';
        const dateFallback = new Date().toISOString();
        return {
          id: `file:${f.id}`,
          title: f.name.replace(/\.[^.]+$/, ''),
          filename: f.name,
          src,
          kind: isVid ? 'video' : 'image',
          dateIso: dateFallback,
          dateLabel: f.modified || 'Recently Added',
          location: `Finder · ${f.parentId}`,
          camera: isVid ? 'Imported Video' : 'Imported Photo',
          lens: f.mimeType || (isVid ? 'video/mp4' : 'image/*'),
          dimensions: 'Original Resolution',
          sizeLabel: f.size || '--',
          orientation: 'landscape',
          fileId: f.id,
        };
      })
      .filter((p) => Boolean(p.src));

    if (!androidFb) return virtual;

    const seen = new Set(virtual.map((p) => p.src));
    const androidRecords: PhotoRecord[] = [];
    const addDirEntries = (json: string, locLabel: string) => {
      try {
        const entries = JSON.parse(json) as AndroidFsEntry[];
        for (const e of entries) {
          if (e.isDir || (e.kind !== 'image' && e.kind !== 'video')) continue;
          if (!e.contentUrl || seen.has(e.contentUrl)) continue;
          seen.add(e.contentUrl);
          androidRecords.push({
            id: `file:android:${e.path}`,
            title: e.name.replace(/\.[^.]+$/, ''),
            filename: e.name,
            src: e.contentUrl,
            kind: e.kind === 'video' ? 'video' : 'image',
            dateIso: new Date(e.modifiedMs || Date.now()).toISOString(),
            dateLabel: e.modified || 'Recently Added',
            location: locLabel,
            camera: e.kind === 'video' ? 'Device Video' : 'Device Photo',
            lens: e.mimeType || (e.kind === 'video' ? 'video/mp4' : 'image/*'),
            dimensions: 'Original Resolution',
            sizeLabel: e.size || '--',
            orientation: 'landscape',
            fileId: `android:${e.path}`,
          });
        }
      } catch {
        // ignore invalid json
      }
    };

    try {
      const roots = JSON.parse(androidFb.getRootsJson()) as AndroidFsRoots;
      addDirEntries(androidFb.listRecentsJson(), 'Android · Recents');
      if (roots.pictures) addDirEntries(androidFb.listDirectoryJson(roots.pictures), 'Android · Pictures');
      if (roots.downloads) addDirEntries(androidFb.listDirectoryJson(roots.downloads), 'Android · Downloads');
      if (roots.storageRoot) {
        addDirEntries(androidFb.listDirectoryJson(`${roots.storageRoot}/DCIM/Camera`), 'Android · Camera');
        addDirEntries(androidFb.listDirectoryJson(`${roots.storageRoot}/DCIM`), 'Android · DCIM');
      }
    } catch {
      // ignore
    }

    return [...androidRecords, ...virtual];
  }, [files, androidFb, androidRefreshTick]);

  const deletedPhotos = useMemo<PhotoRecord[]>(() => {
    return files
      .filter((f) => f.parentId === 'trash' && f.kind !== 'folder' && (isImageFile(f) || isVideoFile(f)))
      .map((f): PhotoRecord => {
        const isVid = isVideoFile(f);
        const src = isVid ? f.mediaUrl || '' : f.imageSrc || '';
        return {
          id: `file:${f.id}`,
          title: f.name.replace(/\.[^.]+$/, ''),
          filename: f.name,
          src,
          kind: isVid ? 'video' : 'image',
          dateIso: new Date().toISOString(),
          dateLabel: f.modified || 'Trash',
          location: 'Trash',
          camera: isVid ? 'Video' : 'Photo',
          lens: f.mimeType || '',
          dimensions: 'Original Resolution',
          sizeLabel: f.size || '--',
          orientation: 'landscape',
          fileId: f.id,
        };
      })
      .filter((p) => Boolean(p.src));
  }, [files]);

  // Support opening an image directly from Finder
  const lastOpenReqRef = useRef<string | null>(null);
  useEffect(() => {
    if (!openFileId) return;
    const key = `${openFileId}:${openFileSeq ?? 0}`;
    if (lastOpenReqRef.current === key) return;
    lastOpenReqRef.current = key;
    const targetId = `file:${openFileId}`;
    if (allPhotos.some((p) => p.id === targetId)) {
      setViewerId(targetId);
      setSelectedId(targetId);
      setSection('library');
    }
  }, [openFileId, openFileSeq, allPhotos]);

  const activePhotos = useMemo(() => {
    let base: PhotoRecord[];
    if (section === 'deleted') {
      base = deletedPhotos;
    } else {
      base = allPhotos;
      if (section === 'favorites') {
        base = base.filter((p) => persisted.favorites.includes(p.id));
      } else if (section === 'recents') {
        base = base.slice(0, 12);
      } else if (section === 'videos') {
        base = base.filter((p) => p.kind === 'video');
      } else if (section === 'portraits') {
        base = base.filter((p) => p.orientation === 'portrait');
      } else if (section === 'landscapes') {
        base = base.filter((p) => p.orientation === 'landscape');
      } else if (section.startsWith('album:')) {
        const albumId = section.slice('album:'.length);
        const album = persisted.albums.find((a) => a.id === albumId);
        const idSet = new Set(album?.itemIds || []);
        base = base.filter((p) => idSet.has(p.id));
      }
    }

    if (favoritesOnly && section !== 'favorites') {
      base = base.filter((p) => persisted.favorites.includes(p.id));
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      base = base.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.filename.toLowerCase().includes(q) ||
          p.location.toLowerCase().includes(q) ||
          p.camera.toLowerCase().includes(q)
      );
    }

    return [...base].sort((a, b) => new Date(b.dateIso).getTime() - new Date(a.dateIso).getTime());
  }, [allPhotos, deletedPhotos, section, persisted.favorites, persisted.albums, favoritesOnly, searchQuery]);

  const groupedSections = useMemo(() => {
    if (grouping === 'all' || section === 'deleted') {
      return [{ label: '', items: activePhotos }];
    }
    const map = new Map<string, PhotoRecord[]>();
    for (const p of activePhotos) {
      const label = formatGroupHeader(p.dateIso, grouping);
      const list = map.get(label) || [];
      list.push(p);
      map.set(label, list);
    }
    return Array.from(map.entries()).map(([label, items]) => ({ label, items }));
  }, [activePhotos, grouping, section]);

  const viewerPhoto = viewerId ? [...allPhotos, ...deletedPhotos].find((p) => p.id === viewerId) || null : null;
  const viewerIndex = viewerPhoto ? activePhotos.findIndex((p) => p.id === viewerPhoto.id) : -1;
  const viewerEdit: PhotoEditState = (viewerPhoto && persisted.edits[viewerPhoto.id]) || DEFAULT_EDIT;

  const toggleFavorite = (photoId: string) => {
    setPersisted((prev) => {
      const exists = prev.favorites.includes(photoId);
      return {
        ...prev,
        favorites: exists ? prev.favorites.filter((id) => id !== photoId) : [...prev.favorites, photoId],
      };
    });
  };

  const updateEdit = (photoId: string, patch: Partial<PhotoEditState>) => {
    setPersisted((prev) => ({
      ...prev,
      edits: {
        ...prev.edits,
        [photoId]: {
          ...(prev.edits[photoId] || DEFAULT_EDIT),
          ...patch,
        },
      },
    }));
  };

  const resetEdit = (photoId: string) => {
    setPersisted((prev) => {
      const next = { ...prev.edits };
      delete next[photoId];
      return { ...prev, edits: next };
    });
    onShowToast?.('Reverted to original');
  };

  const handleDeletePhoto = (photo: PhotoRecord) => {
    if (photo.fileId) {
      onMoveToTrash?.(photo.fileId);
      onShowToast?.(`Moved “${photo.title}” to Trash`);
    }
    if (viewerId === photo.id) {
      const next = activePhotos[viewerIndex + 1] || activePhotos[viewerIndex - 1] || null;
      setViewerId(next ? next.id : null);
    }
  };

  const handleRestorePhoto = (photo: PhotoRecord) => {
    if (photo.fileId) {
      onRestoreFromTrash?.(photo.fileId);
      onShowToast?.(`Restored “${photo.title}”`);
    }
  };

  const handleToggleAlbumMembership = (albumId: string, photoId: string) => {
    setPersisted((prev) => ({
      ...prev,
      albums: prev.albums.map((album) => {
        if (album.id !== albumId) return album;
        const has = album.itemIds.includes(photoId);
        return {
          ...album,
          itemIds: has ? album.itemIds.filter((id) => id !== photoId) : [...album.itemIds, photoId],
        };
      }),
    }));
  };

  const handleCreateAlbum = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newAlbumName.trim();
    if (!clean) return;
    const id = `alb-${Date.now()}`;
    setPersisted((prev) => ({
      ...prev,
      albums: [
        ...prev.albums,
        {
          id,
          name: clean,
          itemIds: selectedId ? [selectedId] : [],
          createdAt: new Date().toISOString().slice(0, 10),
        },
      ],
    }));
    setNewAlbumName('');
    setCreatingAlbum(false);
    setSection(`album:${id}`);
    onShowToast?.(`Created album “${clean}”`);
  };

  const handleDeleteAlbum = (albumId: string) => {
    const target = persisted.albums.find((a) => a.id === albumId);
    setPersisted((prev) => ({
      ...prev,
      albums: prev.albums.filter((a) => a.id !== albumId),
    }));
    if (section === `album:${albumId}`) setSection('library');
    if (target) onShowToast?.(`Deleted album “${target.name}”`);
  };

  const handleImportFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    if (!onUploadFile) {
      onShowToast?.('Import is unavailable in this session');
      return;
    }
    Array.from(fileList).forEach((file) => {
      onUploadFile('pictures', file);
    });
    onShowToast?.(
      fileList.length === 1
        ? `Imported “${fileList[0].name}” to Photos`
        : `Imported ${fileList.length} items to Photos`
    );
  };

  const handleDownloadPhoto = (photo: PhotoRecord) => {
    const a = document.createElement('a');
    a.href = photo.src;
    a.download = photo.filename;
    a.click();
  };

  // Keyboard navigation in lightbox
  useEffect(() => {
    if (!viewerPhoto) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'Escape') {
        if (showEditPanel) setShowEditPanel(false);
        else setViewerId(null);
      } else if (e.key === 'ArrowRight' && viewerIndex >= 0 && viewerIndex < activePhotos.length - 1) {
        setViewerId(activePhotos[viewerIndex + 1].id);
      } else if (e.key === 'ArrowLeft' && viewerIndex > 0) {
        setViewerId(activePhotos[viewerIndex - 1].id);
      } else if (e.key.toLowerCase() === 'f') {
        toggleFavorite(viewerPhoto.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewerPhoto, viewerIndex, activePhotos, showEditPanel]);

  const gridColsClass =
    grouping === 'years'
      ? 'grid-cols-2 sm:grid-cols-3'
      : zoomLevel <= 1
        ? 'grid-cols-6'
        : zoomLevel === 2
          ? 'grid-cols-5'
          : zoomLevel === 3
            ? 'grid-cols-4'
            : zoomLevel === 4
              ? 'grid-cols-3'
              : 'grid-cols-2';

  const currentSectionTitle = useMemo(() => {
    if (section === 'library') return 'Library';
    if (section === 'recents') return 'Recents';
    if (section === 'favorites') return 'Favorites';
    if (section === 'deleted') return 'Recently Deleted';
    if (section === 'videos') return 'Videos';
    if (section === 'portraits') return 'Portraits';
    if (section === 'landscapes') return 'Landscapes';
    if (section.startsWith('album:')) {
      const a = persisted.albums.find((item) => item.id === section.slice(6));
      return a?.name || 'Album';
    }
    return 'Photos';
  }, [section, persisted.albums]);

  const counts = useMemo(() => {
    return {
      library: allPhotos.length,
      favorites: allPhotos.filter((p) => persisted.favorites.includes(p.id)).length,
      deleted: deletedPhotos.length,
      videos: allPhotos.filter((p) => p.kind === 'video').length,
      portraits: allPhotos.filter((p) => p.orientation === 'portrait').length,
      landscapes: allPhotos.filter((p) => p.orientation === 'landscape').length,
    };
  }, [allPhotos, deletedPhotos, persisted.favorites]);

  const sidebarItemClass = (active: boolean) =>
    `w-full flex items-center justify-between gap-2 px-2.5 py-[5px] rounded-[6px] text-[12.5px] transition-colors cursor-default ${
      active
        ? 'bg-black/[0.09] dark:bg-white/[0.14] text-neutral-900 dark:text-white font-medium'
        : 'text-neutral-700 dark:text-neutral-300 hover:bg-black/[0.05] dark:hover:bg-white/[0.07]'
    }`;

  return (
    <div className="flex flex-1 min-h-0 h-full w-full bg-white dark:bg-[#1e1e1e] text-neutral-900 dark:text-neutral-100 select-none overflow-hidden">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={(e) => {
          handleImportFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* macOS Vibrancy Sidebar */}
      <aside className="w-[214px] shrink-0 flex flex-col bg-[#f3f3f5]/95 dark:bg-[#262629]/95 border-r border-black/[0.08] dark:border-white/[0.08] backdrop-blur-2xl">
        {/* Top safe area matching macOS traffic lights */}
        <div className="h-[42px] shrink-0 window-drag-handle" />

        <div className="flex-1 overflow-y-auto mac-scrollbar px-2.5 pb-4 space-y-4">
          {/* Photos group */}
          <div>
            <div className="px-2.5 mb-1 text-[10.5px] font-semibold tracking-wide text-neutral-500 dark:text-neutral-400">
              Photos
            </div>
            <div className="space-y-0.5">
              <button type="button" onClick={() => { setSection('library'); setViewerId(null); }} className={sidebarItemClass(section === 'library')}>
                <span className="flex items-center gap-2 min-w-0">
                  <Images className="w-3.5 h-3.5 text-[#007aff] shrink-0" />
                  <span className="truncate">Library</span>
                </span>
                <span className="text-[11px] text-neutral-400 tabular-nums">{counts.library}</span>
              </button>
              <button type="button" onClick={() => { setSection('recents'); setViewerId(null); }} className={sidebarItemClass(section === 'recents')}>
                <span className="flex items-center gap-2 min-w-0">
                  <Clock className="w-3.5 h-3.5 text-[#007aff] shrink-0" />
                  <span className="truncate">Recents</span>
                </span>
                <span className="text-[11px] text-neutral-400 tabular-nums">{counts.library}</span>
              </button>
              <button type="button" onClick={() => { setSection('favorites'); setViewerId(null); }} className={sidebarItemClass(section === 'favorites')}>
                <span className="flex items-center gap-2 min-w-0">
                  <Heart className="w-3.5 h-3.5 text-[#ff375f] shrink-0" />
                  <span className="truncate">Favorites</span>
                </span>
                <span className="text-[11px] text-neutral-400 tabular-nums">{counts.favorites}</span>
              </button>
              <button type="button" onClick={() => { setSection('deleted'); setViewerId(null); }} className={sidebarItemClass(section === 'deleted')}>
                <span className="flex items-center gap-2 min-w-0">
                  <Trash2 className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                  <span className="truncate">Recently Deleted</span>
                </span>
                {counts.deleted > 0 && (
                  <span className="text-[11px] text-neutral-400 tabular-nums">{counts.deleted}</span>
                )}
              </button>
            </div>
          </div>

          {/* Media Types */}
          <div>
            <div className="px-2.5 mb-1 text-[10.5px] font-semibold tracking-wide text-neutral-500 dark:text-neutral-400">
              Media Types
            </div>
            <div className="space-y-0.5">
              <button type="button" onClick={() => { setSection('landscapes'); setViewerId(null); }} className={sidebarItemClass(section === 'landscapes')}>
                <span className="flex items-center gap-2 min-w-0">
                  <ImageIcon className="w-3.5 h-3.5 text-[#30b0c7] shrink-0" />
                  <span className="truncate">Landscapes</span>
                </span>
                <span className="text-[11px] text-neutral-400 tabular-nums">{counts.landscapes}</span>
              </button>
              <button type="button" onClick={() => { setSection('portraits'); setViewerId(null); }} className={sidebarItemClass(section === 'portraits')}>
                <span className="flex items-center gap-2 min-w-0">
                  <Camera className="w-3.5 h-3.5 text-[#af52de] shrink-0" />
                  <span className="truncate">Portraits</span>
                </span>
                <span className="text-[11px] text-neutral-400 tabular-nums">{counts.portraits}</span>
              </button>
              <button type="button" onClick={() => { setSection('videos'); setViewerId(null); }} className={sidebarItemClass(section === 'videos')}>
                <span className="flex items-center gap-2 min-w-0">
                  <Film className="w-3.5 h-3.5 text-[#5856d6] shrink-0" />
                  <span className="truncate">Videos</span>
                </span>
                <span className="text-[11px] text-neutral-400 tabular-nums">{counts.videos}</span>
              </button>
            </div>
          </div>

          {/* Albums */}
          <div>
            <div className="px-2.5 mb-1 flex items-center justify-between">
              <span className="text-[10.5px] font-semibold tracking-wide text-neutral-500 dark:text-neutral-400">
                My Albums
              </span>
              <button
                type="button"
                title="New Album"
                onClick={() => setCreatingAlbum((v) => !v)}
                className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            {creatingAlbum && (
              <form onSubmit={handleCreateAlbum} className="px-1.5 mb-2 flex items-center gap-1">
                <input
                  type="text"
                  autoFocus
                  value={newAlbumName}
                  onChange={(e) => setNewAlbumName(e.target.value)}
                  placeholder="Album name"
                  className="flex-1 min-w-0 px-2 py-1 rounded-[5px] bg-white dark:bg-[#1a1a1d] border border-black/15 dark:border-white/15 text-[11.5px] outline-none focus:ring-2 focus:ring-[#007aff]/40"
                />
                <button
                  type="submit"
                  className="p-1 rounded bg-[#007aff] text-white hover:bg-[#0066d6]"
                  title="Create"
                >
                  <Check className="w-3 h-3" />
                </button>
              </form>
            )}

            <div className="space-y-0.5">
              {persisted.albums.map((album) => {
                const albumCount = allPhotos.filter(
                  (p) => album.itemIds.includes(p.id)
                ).length;
                const isActive = section === `album:${album.id}`;
                return (
                  <div key={album.id} className="group flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => { setSection(`album:${album.id}`); setViewerId(null); }}
                      className={sidebarItemClass(isActive)}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <FolderPlus className="w-3.5 h-3.5 text-[#007aff] shrink-0" />
                        <span className="truncate">{album.name}</span>
                      </span>
                      <span className="text-[11px] text-neutral-400 tabular-nums group-hover:hidden">
                        {albumCount}
                      </span>
                      <span
                        role="button"
                        tabIndex={0}
                        title={`Delete ${album.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteAlbum(album.id);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.stopPropagation();
                            handleDeleteAlbum(album.id);
                          }
                        }}
                        className="hidden group-hover:inline-flex p-0.5 rounded hover:bg-black/15 dark:hover:bg-white/15 text-neutral-500"
                      >
                        <X className="w-3 h-3" />
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 relative bg-white dark:bg-[#1a1a1c]">
        {/* Unified macOS Toolbar */}
        <header className="h-[52px] shrink-0 px-4 flex items-center justify-between gap-3 border-b border-black/[0.07] dark:border-white/[0.07] bg-white/85 dark:bg-[#1e1e20]/85 backdrop-blur-xl z-20 window-drag-handle">
          <div className="flex items-center gap-3 min-w-0">
            {viewerPhoto ? (
              <button
                type="button"
                onClick={() => { setViewerId(null); setShowEditPanel(false); }}
                className="flex items-center gap-1 px-2 py-1 rounded-[6px] text-[12.5px] font-medium hover:bg-black/[0.06] dark:hover:bg-white/[0.1] shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>{currentSectionTitle}</span>
              </button>
            ) : (
              <div className="min-w-0">
                <h1 className="text-[15px] font-semibold tracking-tight truncate leading-tight">
                  {currentSectionTitle}
                </h1>
                <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400 tabular-nums leading-tight">
                  {activePhotos.length} {activePhotos.length === 1 ? 'Photo' : 'Photos'}
                </div>
              </div>
            )}
          </div>

          {/* Center Controls */}
          {!viewerPhoto ? (
            <div className="hidden md:flex items-center bg-black/[0.06] dark:bg-white/[0.09] p-0.5 rounded-[7px]">
              {([
                ['years', 'Years'],
                ['months', 'Months'],
                ['days', 'Days'],
                ['all', 'All Photos'],
              ] as [GroupingMode, string][]).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setGrouping(mode)}
                  className={`px-2.5 py-1 rounded-[5px] text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                    grouping === mode
                      ? 'bg-white dark:bg-[#3a3a3e] text-neutral-900 dark:text-white shadow-sm'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[12.5px] font-medium truncate max-w-[240px]">
                {viewerPhoto.title}
              </span>
              {isEdited(persisted.edits[viewerPhoto.id]) && (
                <span className="text-[10px] font-medium text-[#007aff]">Edited</span>
              )}
            </div>
          )}

          {/* Right Controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            {!viewerPhoto ? (
              <>
                {/* Zoom slider */}
                <div className="hidden lg:flex items-center gap-1.5 px-1.5">
                  <button
                    type="button"
                    aria-label="Zoom out"
                    onClick={() => setZoomLevel((z) => Math.max(1, z - 1))}
                    className="text-neutral-500 hover:text-neutral-800 dark:hover:text-white"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <input
                    type="range"
                    min={1}
                    max={5}
                    step={1}
                    value={zoomLevel}
                    onChange={(e) => setZoomLevel(Number(e.target.value))}
                    aria-label="Thumbnail size"
                    className="w-16 accent-[#007aff] h-1"
                  />
                  <button
                    type="button"
                    aria-label="Zoom in"
                    onClick={() => setZoomLevel((z) => Math.min(5, z + 1))}
                    className="text-neutral-500 hover:text-neutral-800 dark:hover:text-white"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>

                <button
                  type="button"
                  title="Favorites Only"
                  onClick={() => setFavoritesOnly((v) => !v)}
                  className={`p-1.5 rounded-[6px] transition-colors ${
                    favoritesOnly
                      ? 'bg-[#ff375f]/15 text-[#ff375f]'
                      : 'text-neutral-600 dark:text-neutral-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.1]'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${favoritesOnly ? 'fill-current' : ''}`} />
                </button>

                <button
                  type="button"
                  title="Import Photos or Videos"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-1 px-2 py-1 rounded-[6px] text-[11.5px] font-medium text-neutral-700 dark:text-neutral-200 hover:bg-black/[0.06] dark:hover:bg-white/[0.1]"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Import</span>
                </button>

                <div className="relative flex items-center">
                  <Search className="w-3 h-3 text-neutral-400 absolute left-2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search"
                    className="w-[120px] sm:w-[144px] pl-6 pr-2 py-1 rounded-[6px] bg-black/[0.06] dark:bg-white/[0.09] text-[12px] outline-none focus:ring-2 focus:ring-[#007aff]/40 placeholder:text-neutral-500"
                  />
                </div>
              </>
            ) : (
              <>
                <button
                  type="button"
                  title="Info"
                  onClick={() => setShowInfo((v) => !v)}
                  className={`p-1.5 rounded-[6px] transition-colors ${
                    showInfo
                      ? 'bg-[#007aff]/15 text-[#007aff]'
                      : 'text-neutral-600 dark:text-neutral-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.1]'
                  }`}
                >
                  <Info className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  title="Favorite (F)"
                  onClick={() => toggleFavorite(viewerPhoto.id)}
                  className={`p-1.5 rounded-[6px] transition-colors ${
                    persisted.favorites.includes(viewerPhoto.id)
                      ? 'text-[#ff375f]'
                      : 'text-neutral-600 dark:text-neutral-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.1]'
                  }`}
                >
                  <Heart
                    className={`w-4 h-4 ${
                      persisted.favorites.includes(viewerPhoto.id) ? 'fill-current' : ''
                    }`}
                  />
                </button>

                {viewerPhoto.kind === 'image' && (
                  <button
                    type="button"
                    title="Rotate"
                    onClick={() =>
                      updateEdit(viewerPhoto.id, { rotate: (viewerEdit.rotate + 90) % 360 })
                    }
                    className="p-1.5 rounded-[6px] text-neutral-600 dark:text-neutral-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.1]"
                  >
                    <RotateCw className="w-4 h-4" />
                  </button>
                )}

                <div className="relative">
                  <button
                    type="button"
                    title="Add to Album"
                    onClick={() => setShowAlbumPopover((v) => !v)}
                    className="p-1.5 rounded-[6px] text-neutral-600 dark:text-neutral-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.1]"
                  >
                    <FolderPlus className="w-4 h-4" />
                  </button>
                  {showAlbumPopover && (
                    <div className="absolute right-0 mt-1.5 w-48 rounded-lg bg-white/95 dark:bg-[#2a2a2e]/95 backdrop-blur-xl border border-black/10 dark:border-white/15 shadow-xl py-1.5 z-40">
                      <div className="px-3 py-1 text-[10.5px] font-semibold text-neutral-500">
                        Add to Album
                      </div>
                      {persisted.albums.map((album) => {
                        const included = album.itemIds.includes(viewerPhoto.id);
                        return (
                          <button
                            key={album.id}
                            type="button"
                            onClick={() => handleToggleAlbumMembership(album.id, viewerPhoto.id)}
                            className="w-full flex items-center justify-between px-3 py-1.5 text-[12px] hover:bg-[#007aff] hover:text-white text-left"
                          >
                            <span className="truncate">{album.name}</span>
                            {included && <Check className="w-3.5 h-3.5 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  title="Download"
                  onClick={() => handleDownloadPhoto(viewerPhoto)}
                  className="p-1.5 rounded-[6px] text-neutral-600 dark:text-neutral-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.1]"
                >
                  <Download className="w-4 h-4" />
                </button>

                {section === 'deleted' ? (
                  <button
                    type="button"
                    title="Restore Photo"
                    onClick={() => handleRestorePhoto(viewerPhoto)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-[6px] bg-[#007aff] text-white text-[12px] font-medium hover:bg-[#0066d6]"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    Recover
                  </button>
                ) : (
                  <button
                    type="button"
                    title="Delete"
                    onClick={() => handleDeletePhoto(viewerPhoto)}
                    className="p-1.5 rounded-[6px] text-neutral-600 dark:text-neutral-300 hover:text-red-500 hover:bg-red-500/10"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}

                {viewerPhoto.kind === 'image' && (
                  <button
                    type="button"
                    onClick={() => setShowEditPanel((v) => !v)}
                    className={`px-3 py-1 rounded-[6px] text-[12px] font-medium transition-colors ${
                      showEditPanel
                        ? 'bg-[#ffd60a] text-neutral-950'
                        : 'bg-[#007aff] text-white hover:bg-[#0066d6]'
                    }`}
                  >
                    {showEditPanel ? 'Done' : 'Edit'}
                  </button>
                )}
              </>
            )}
          </div>
        </header>

        {/* Grid View vs Fullscreen Lightbox Viewer */}
        {!viewerPhoto ? (
          <div className="flex-1 overflow-y-auto mac-scrollbar px-5 py-4 space-y-6">
            {activePhotos.length === 0 ? (
              <div className="h-full min-h-[280px] flex flex-col items-center justify-center text-center text-neutral-500 gap-2">
                <Images className="w-10 h-10 opacity-35" />
                <div className="text-[14px] font-semibold text-neutral-700 dark:text-neutral-300">
                  {section === 'deleted' ? 'No Recently Deleted Photos' : 'No Photos'}
                </div>
                <div className="text-[12px] max-w-xs">
                  {section === 'favorites'
                    ? 'Click the heart icon on any photo to add it to Favorites.'
                    : section === 'deleted'
                      ? 'Deleted photos stay here until you recover them.'
                      : 'Import images or videos from your computer, or open picture files in Finder.'}
                </div>
                {section !== 'deleted' && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-2 px-3 py-1.5 rounded-[7px] bg-[#007aff] text-white text-[12px] font-medium hover:bg-[#0066d6]"
                  >
                    Import Media
                  </button>
                )}
              </div>
            ) : (
              groupedSections.map((group, gIdx) => (
                <section key={`${group.label}-${gIdx}`} className="space-y-2.5">
                  {group.label && (
                    <div className="flex items-baseline justify-between border-b border-black/[0.06] dark:border-white/[0.06] pb-1.5">
                      <h2 className="text-[17px] font-semibold tracking-tight">{group.label}</h2>
                      <span className="text-[11.5px] text-neutral-500 tabular-nums">
                        {group.items.length} {group.items.length === 1 ? 'item' : 'items'}
                      </span>
                    </div>
                  )}

                  <div className={`grid ${gridColsClass} gap-1.5`}>
                    {group.items.map((photo) => {
                      const fav = persisted.favorites.includes(photo.id);
                      const isSel = selectedId === photo.id;
                      const edited = isEdited(persisted.edits[photo.id]);
                      return (
                        <button
                          key={photo.id}
                          type="button"
                          onClick={() => setSelectedId(photo.id)}
                          onDoubleClick={() => {
                            setSelectedId(photo.id);
                            setViewerId(photo.id);
                            setShowAlbumPopover(false);
                          }}
                          className={`group relative overflow-hidden bg-neutral-100 dark:bg-neutral-900 text-left focus:outline-none ${
                            grouping === 'years' ? 'aspect-[16/10] rounded-xl' : 'aspect-square rounded-[2px]'
                          } ${isSel ? 'ring-2 ring-[#007aff] ring-offset-1 ring-offset-white dark:ring-offset-[#1a1a1c] z-10' : ''}`}
                        >
                          <PhotoThumbImage
                            photo={photo}
                            edit={persisted.edits[photo.id]}
                            className="group-hover:scale-[1.03]"
                          />

                          {grouping === 'years' && (
                            <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/75 via-black/30 to-transparent text-white">
                              <div className="text-[12.5px] font-semibold truncate">{photo.title}</div>
                              <div className="text-[10.5px] opacity-80 truncate">{photo.location}</div>
                            </div>
                          )}

                          {fav && (
                            <span
                              className="absolute bottom-1.5 left-1.5 text-white drop-shadow"
                              aria-label="Favorite"
                            >
                              <Heart className="w-3.5 h-3.5 fill-white" />
                            </span>
                          )}

                          {edited && (
                            <span
                              className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#ffd60a] shadow"
                              title="Edited"
                            />
                          )}

                          <span
                            role="button"
                            tabIndex={0}
                            aria-label={fav ? 'Remove favorite' : 'Add favorite'}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFavorite(photo.id);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.stopPropagation();
                                toggleFavorite(photo.id);
                              }
                            }}
                            className="absolute top-1.5 left-1.5 p-1 rounded-full bg-black/45 text-white opacity-0 group-hover:opacity-100 transition-opacity hover:bg-black/70"
                          >
                            <Heart className={`w-3 h-3 ${fav ? 'fill-[#ff375f] text-[#ff375f]' : ''}`} />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              ))
            )}
          </div>
        ) : (
          <div className="flex-1 flex min-h-0 relative overflow-hidden">
            {/* Viewer canvas */}
            <div className={`flex-1 relative flex items-center justify-center overflow-hidden p-6 ${showEditPanel ? 'bg-[#121214]' : 'bg-[#f8f8fa] dark:bg-[#111113]'}`}>
              {viewerIndex > 0 && (
                <button
                  type="button"
                  aria-label="Previous photo"
                  onClick={() => setViewerId(activePhotos[viewerIndex - 1].id)}
                  className="absolute left-3 z-20 p-2 rounded-full bg-black/35 hover:bg-black/55 text-white backdrop-blur-md transition-colors"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}

              {viewerPhoto.kind === 'video' ? (
                <video
                  key={viewerPhoto.id}
                  src={viewerPhoto.src}
                  controls
                  autoPlay
                  className="max-w-full max-h-full rounded-lg shadow-2xl bg-black"
                />
              ) : (
                <img
                  key={viewerPhoto.id}
                  src={viewerPhoto.src}
                  alt={viewerPhoto.title}
                  referrerPolicy="no-referrer"
                  className="max-w-full max-h-full object-contain rounded-[4px] shadow-2xl transition-all duration-150"
                  style={{
                    filter: buildFilterCss(viewerEdit),
                    transform: buildTransformCss(viewerEdit),
                  }}
                />
              )}

              {viewerIndex >= 0 && viewerIndex < activePhotos.length - 1 && (
                <button
                  type="button"
                  aria-label="Next photo"
                  onClick={() => setViewerId(activePhotos[viewerIndex + 1].id)}
                  className="absolute right-3 z-20 p-2 rounded-full bg-black/35 hover:bg-black/55 text-white backdrop-blur-md transition-colors"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}

              {/* Info inspector popover */}
              {showInfo && (
                <div className="absolute top-3 left-3 w-[256px] rounded-xl bg-white/95 dark:bg-[#232327]/95 backdrop-blur-2xl border border-black/10 dark:border-white/15 shadow-2xl p-4 space-y-3 z-30 text-[12px]">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-[13px] truncate">{viewerPhoto.title}</div>
                      <div className="text-[11px] text-neutral-500 truncate">{viewerPhoto.filename}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowInfo(false)}
                      className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="space-y-1.5 border-t border-black/10 dark:border-white/10 pt-2.5 text-[11.5px]">
                    <div className="flex items-center gap-2 text-neutral-600 dark:text-neutral-300">
                      <Clock className="w-3.5 h-3.5 shrink-0 text-neutral-400" />
                      <span className="truncate">{viewerPhoto.dateLabel}</span>
                    </div>
                    <div className="flex items-center gap-2 text-neutral-600 dark:text-neutral-300">
                      <MapPin className="w-3.5 h-3.5 shrink-0 text-neutral-400" />
                      <span className="truncate">{viewerPhoto.location}</span>
                    </div>
                    <div className="flex items-center gap-2 text-neutral-600 dark:text-neutral-300">
                      <Camera className="w-3.5 h-3.5 shrink-0 text-neutral-400" />
                      <span className="truncate">{viewerPhoto.camera}</span>
                    </div>
                  </div>
                  <div className="border-t border-black/10 dark:border-white/10 pt-2.5 text-[11px] text-neutral-500 space-y-1">
                    <div>{viewerPhoto.lens}</div>
                    <div className="tabular-nums">
                      {viewerPhoto.dimensions} · {viewerPhoto.sizeLabel}
                    </div>
                  </div>
                  {viewerPhoto.fileId && onOpenApp && (
                    <div className="flex gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenApp('photoshop', { fileId: viewerPhoto.fileId, seq: Date.now() })
                        }
                        className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-[6px] bg-black/[0.06] dark:bg-white/[0.1] hover:bg-black/[0.12] dark:hover:bg-white/[0.16] text-[11px] font-medium"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Photoshop
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenApp('gimp', { fileId: viewerPhoto.fileId, seq: Date.now() })
                        }
                        className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-[6px] bg-black/[0.06] dark:bg-white/[0.1] hover:bg-black/[0.12] dark:hover:bg-white/[0.16] text-[11px] font-medium"
                      >
                        <ExternalLink className="w-3 h-3" />
                        GIMP
                      </button>
                    </div>
                  )}
                </div>
              )}

              {!showEditPanel && activePhotos.length > 1 && (
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1 px-2 py-1.5 rounded-xl bg-black/45 backdrop-blur-xl max-w-[90%] overflow-x-auto mac-scrollbar z-20">
                  {activePhotos.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setViewerId(p.id)}
                      className={`w-9 h-9 rounded-[4px] overflow-hidden shrink-0 transition-all ${
                        p.id === viewerPhoto.id
                          ? 'ring-2 ring-white scale-105'
                          : 'opacity-65 hover:opacity-100'
                      }`}
                    >
                      <PhotoThumbImage photo={p} edit={persisted.edits[p.id]} />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {showEditPanel && viewerPhoto.kind === 'image' && (
              <aside className="w-[268px] shrink-0 bg-[#1e1e21] text-neutral-100 border-l border-white/10 flex flex-col overflow-y-auto mac-scrollbar">
                <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-[12.5px] font-semibold">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#ffd60a]" />
                    <span>Adjust</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => resetEdit(viewerPhoto.id)}
                    className="flex items-center gap-1 text-[11px] text-neutral-400 hover:text-white"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset
                  </button>
                </div>

                <div className="p-4 space-y-5 text-[11.5px]">
                  <div className="space-y-2.5">
                    <div className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider">
                      Light
                    </div>
                    {(
                      [
                        ['exposure', 'Exposure', -100, 100],
                        ['brightness', 'Brightness', -100, 100],
                        ['contrast', 'Contrast', -100, 100],
                      ] as const
                    ).map(([key, label, min, max]) => (
                      <div key={key} className="space-y-1">
                        <div className="flex justify-between">
                          <span className="text-neutral-200">{label}</span>
                          <span className="text-neutral-400 tabular-nums">{viewerEdit[key]}</span>
                        </div>
                        <input
                          type="range"
                          min={min}
                          max={max}
                          value={viewerEdit[key]}
                          onChange={(e) =>
                            updateEdit(viewerPhoto.id, { [key]: Number(e.target.value) })
                          }
                          className="w-full accent-[#ffd60a] h-1"
                        />
                      </div>
                    ))}
                  </div>

                  <div className="space-y-2.5 border-t border-white/10 pt-4">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider">
                        Color
                      </span>
                      <button
                        type="button"
                        onClick={() => updateEdit(viewerPhoto.id, { bw: !viewerEdit.bw })}
                        className={`px-2 py-0.5 rounded text-[10.5px] font-medium ${
                          viewerEdit.bw
                            ? 'bg-white text-black'
                            : 'bg-white/10 text-neutral-300 hover:bg-white/15'
                        }`}
                      >
                        B&amp;W
                      </button>
                    </div>
                    {(
                      [
                        ['saturation', 'Saturation', -100, 100],
                        ['warmth', 'Warmth', -100, 100],
                        ['hue', 'Hue', -180, 180],
                      ] as const
                    ).map(([key, label, min, max]) => (
                      <div key={key} className="space-y-1">
                        <div className="flex justify-between">
                          <span className="text-neutral-200">{label}</span>
                          <span className="text-neutral-400 tabular-nums">{viewerEdit[key]}</span>
                        </div>
                        <input
                          type="range"
                          min={min}
                          max={max}
                          value={viewerEdit[key]}
                          onChange={(e) =>
                            updateEdit(viewerPhoto.id, { [key]: Number(e.target.value) })
                          }
                          className="w-full accent-[#ffd60a] h-1"
                        />
                      </div>
                    ))}
                  </div>

                  <div className="space-y-2.5 border-t border-white/10 pt-4">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-400 uppercase tracking-wider">
                      <Sparkles className="w-3 h-3 text-[#ffd60a]" />
                      <span>Filters</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {FILTER_PRESETS.map((preset) => {
                        const active = viewerEdit.filter === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => updateEdit(viewerPhoto.id, { filter: preset.id })}
                            className={`rounded-md overflow-hidden border transition-colors text-left ${
                              active
                                ? 'border-[#ffd60a]'
                                : 'border-white/10 hover:border-white/25'
                            }`}
                          >
                            <div className="h-11 w-full bg-black overflow-hidden">
                              <img
                                src={viewerPhoto.src}
                                alt={preset.label}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                                style={{ filter: preset.css || 'none' }}
                              />
                            </div>
                            <div className="px-1.5 py-1 text-[10.5px] font-medium bg-[#27272b] truncate">
                              {preset.label}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2.5 border-t border-white/10 pt-4">
                    <div className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider">
                      Rotate &amp; Flip
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateEdit(viewerPhoto.id, { rotate: (viewerEdit.rotate + 90) % 360 })
                        }
                        className="flex flex-col items-center gap-1 py-2 rounded-md bg-white/[0.08] hover:bg-white/[0.15]"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                        <span className="text-[10px]">Rotate</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateEdit(viewerPhoto.id, { flipH: !viewerEdit.flipH })
                        }
                        className={`flex flex-col items-center gap-1 py-2 rounded-md ${
                          viewerEdit.flipH
                            ? 'bg-[#ffd60a] text-black'
                            : 'bg-white/[0.08] hover:bg-white/[0.15]'
                        }`}
                      >
                        <FlipHorizontal className="w-3.5 h-3.5" />
                        <span className="text-[10px]">Flip H</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateEdit(viewerPhoto.id, { flipV: !viewerEdit.flipV })
                        }
                        className={`flex flex-col items-center gap-1 py-2 rounded-md ${
                          viewerEdit.flipV
                            ? 'bg-[#ffd60a] text-black'
                            : 'bg-white/[0.08] hover:bg-white/[0.15]'
                        }`}
                      >
                        <FlipVertical className="w-3.5 h-3.5" />
                        <span className="text-[10px]">Flip V</span>
                      </button>
                    </div>
                  </div>
                </div>
              </aside>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
