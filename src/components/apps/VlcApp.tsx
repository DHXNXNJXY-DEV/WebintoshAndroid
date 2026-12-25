import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FastForward,
  FolderOpen,
  ListMusic,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  Rewind,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { FileItem, FinderOpenRequest } from '../../types/os';
import { isAudioFile, isVideoFile } from '../../utils/fileAssociations';
import { VlcIcon } from '../icons/CatalinaIcons';
import { LangCode } from '../../utils/i18n';

interface VlcAppProps {
  files: FileItem[];
  lang: LangCode;
  openFileId?: string;
  openFileSeq?: number;
  onShowToast?: (msg: string) => void;
  onOpenFinderDialog?: (req: FinderOpenRequest) => void;
}

interface MediaTrack {
  id: string;
  name: string;
  src: string;
  kind: 'video' | 'audio';
  mimeType?: string;
  sizeLabel?: string;
  duration?: number;
  source: 'local' | 'finder';
  objectUrl?: string;
}

type RepeatMode = 'off' | 'all' | 'one';

const EQ_BANDS = [60, 230, 910, 3600, 14000];
const EQ_LABELS = ['60Hz', '230Hz', '910Hz', '3.6kHz', '14kHz'];
const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0],
  'Bass Boost': [7, 5, 1, 0, 0],
  Rock: [5, 3, -1, 3, 5],
  Vocal: [-2, 1, 5, 4, 0],
  Classical: [4, 2, 0, 2, 4],
  Electronic: [6, 4, 0, 3, 5],
};

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const VlcApp: React.FC<VlcAppProps> = ({
  files,
  lang,
  openFileId,
  openFileSeq,
  onShowToast,
  onOpenFinderDialog,
}) => {
  const ja = lang === 'ja';
  const mediaRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastOpenedKeyRef = useRef<string | null>(null);
  const objectUrlsRef = useRef<string[]>([]);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const eqNodesRef = useRef<BiquadFilterNode[]>([]);

  const [playlist, setPlaylist] = useState<MediaTrack[]>([]);
  const [durations, setDurations] = useState<Record<string, number>>({});
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const lastLoadedSrcRef = useRef<string | null>(null);
  const [showRemaining, setShowRemaining] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const [showPlaylist, setShowPlaylist] = useState(false);
  const [showEq, setShowEq] = useState(false);
  const [eqEnabled, setEqEnabled] = useState(false);
  const [eqPreset, setEqPreset] = useState('Flat');
  const [eqGains, setEqGains] = useState<number[]>([0, 0, 0, 0, 0]);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isExpandedView, setIsExpandedView] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const finderMediaFiles = useMemo(
    () => files.filter((f) => f.parentId !== 'trash' && (isVideoFile(f) || isAudioFile(f)) && Boolean(f.mediaUrl)),
    [files]
  );

  const currentTrack = useMemo(
    () => playlist.find((t) => t.id === currentTrackId) || null,
    [playlist, currentTrackId]
  );
  const currentTrackSrc = currentTrack?.src || null;

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      urls.forEach((u) => {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // ignore
        }
      });
    };
  }, []);

  // Ensure Web Audio EQ graph only initializes when user turns EQ on
  const ensureEqGraph = useCallback(() => {
    const el = mediaRef.current;
    if (!el || audioCtxRef.current) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(el);
      const filters = EQ_BANDS.map((freq, idx) => {
        const f = ctx.createBiquadFilter();
        f.type = idx === 0 ? 'lowshelf' : idx === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking';
        f.frequency.value = freq;
        f.Q.value = 1.1;
        f.gain.value = 0;
        return f;
      });
      source.connect(filters[0]);
      for (let i = 0; i < filters.length - 1; i++) {
        filters[i].connect(filters[i + 1]);
      }
      filters[filters.length - 1].connect(ctx.destination);
      audioCtxRef.current = ctx;
      sourceNodeRef.current = source;
      eqNodesRef.current = filters;
    } catch {
      // gracefully ignore if browser restricts media element source
    }
  }, []);

  useEffect(() => {
    if (!eqNodesRef.current.length) return;
    eqNodesRef.current.forEach((node, idx) => {
      node.gain.value = eqEnabled ? eqGains[idx] || 0 : 0;
    });
  }, [eqEnabled, eqGains]);

  const addLocalFiles = useCallback(
    (fileList: FileList | File[]) => {
      const incoming = Array.from(fileList).filter((f) => {
        if (f.type.startsWith('video/') || f.type.startsWith('audio/')) return true;
        return /\.(mp4|m4v|webm|mov|mkv|avi|ogv|wmv|flv|3gp|mpeg|mpg|ts|m2ts|mp3|wav|m4a|ogg|oga|opus|flac|aac|wma|aiff?)$/i.test(
          f.name
        );
      });
      if (incoming.length === 0) {
        onShowToast?.(ja ? '対応しているメディアファイルを選択してください' : 'Please select audio or video files');
        return;
      }
      const created: MediaTrack[] = incoming.map((f) => {
        const url = URL.createObjectURL(f);
        objectUrlsRef.current.push(url);
        const isVid =
          f.type.startsWith('video/') || /\.(mp4|m4v|webm|mov|mkv|avi|ogv|wmv|flv|3gp|mpeg|mpg|ts|m2ts)$/i.test(f.name);
        return {
          id: `vlc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: f.name,
          src: url,
          kind: isVid ? 'video' : 'audio',
          mimeType: f.type,
          sizeLabel: formatBytes(f.size),
          source: 'local',
          objectUrl: url,
        };
      });
      setPlaylist((prev) => [...prev, ...created]);
      setCurrentTrackId(created[0].id);
      setErrorMsg(null);
      setCurrentTime(0);
    },
    [ja, onShowToast]
  );

  const openMediaDialog = useCallback(() => {
    if (onOpenFinderDialog) {
      const hasDownloadsMedia = finderMediaFiles.some((f) => f.parentId === 'downloads');
      onOpenFinderDialog({
        title: ja ? 'メディアを開く' : 'Open Media',
        initialFolder: hasDownloadsMedia ? 'downloads' : 'recents',
        accept: 'video/*,audio/*,.mp4,.m4v,.webm,.mov,.mkv,.avi,.flv,.wmv,.mpeg,.mpg,.flac,.m4a,.mp3,.wav,.ogg',
        multiple: true,
        filterLabel: ja ? 'メディア' : 'Media',
        fileFilter: (f) => isVideoFile(f) || isAudioFile(f),
        onSelectFinderFile: (target) => {
          if (!target.mediaUrl) {
            setErrorMsg(
              ja
                ? `「${target.name}」のメディアデータが見つかりません。「コンピュータから開く…」を使用してください。`
                : `No playable media data attached to "${target.name}". Pick the file from your computer to play.`
            );
            return;
          }
          const trackId = `finder-${target.id}`;
          const track: MediaTrack = {
            id: trackId,
            name: target.name,
            src: target.mediaUrl,
            kind: isVideoFile(target) ? 'video' : 'audio',
            mimeType: target.mimeType,
            sizeLabel: target.size,
            source: 'finder',
          };
          setPlaylist((prev) => (prev.some((t) => t.id === trackId) ? prev : [...prev, track]));
          setCurrentTrackId(trackId);
          setErrorMsg(null);
          setCurrentTime(0);
        },
        onSelectComputerFiles: (picked) => {
          if (picked.length > 0) addLocalFiles(picked);
        },
      });
    } else {
      fileInputRef.current?.click();
    }
  }, [addLocalFiles, finderMediaFiles, ja, onOpenFinderDialog]);

  // Open file passed from Finder / Desktop / Terminal / Open With
  useEffect(() => {
    if (!openFileId) return;
    const key = `${openFileId}:${openFileSeq ?? 0}`;
    if (lastOpenedKeyRef.current === key) return;
    const target = files.find((f) => f.id === openFileId);
    if (!target) return;
    lastOpenedKeyRef.current = key;
    if (!target.mediaUrl) {
      setErrorMsg(
        ja
          ? `「${target.name}」のメディアデータが見つかりません。ローカルファイルを追加してください。`
          : `No playable media data attached to "${target.name}". Use Open File to load it directly.`
      );
      return;
    }
    const trackId = `finder-${target.id}`;
    const track: MediaTrack = {
      id: trackId,
      name: target.name,
      src: target.mediaUrl,
      kind: isVideoFile(target) ? 'video' : 'audio',
      mimeType: target.mimeType,
      sizeLabel: target.size,
      source: 'finder',
    };
    setPlaylist((prev) => (prev.some((t) => t.id === trackId) ? prev : [...prev, track]));
    setCurrentTrackId(trackId);
    setErrorMsg(null);
    setCurrentTime(0);
  }, [openFileId, openFileSeq, files, ja]);

  // Apply volume/mute/speed to media element
  useEffect(() => {
    const el = mediaRef.current;
    if (!el) return;
    el.volume = muted ? 0 : volume;
  }, [volume, muted, currentTrackId]);

  useEffect(() => {
    const el = mediaRef.current;
    if (!el) return;
    el.playbackRate = playbackRate;
  }, [playbackRate, currentTrackId]);

  // Auto-play ONLY when the actual media src changes (never on metadata updates!)
  useEffect(() => {
    const el = mediaRef.current;
    if (!el || !currentTrackSrc) return;
    if (lastLoadedSrcRef.current === currentTrackSrc) return;
    lastLoadedSrcRef.current = currentTrackSrc;
    el.src = currentTrackSrc;
    el.volume = muted ? 0 : volume;
    el.playbackRate = playbackRate;
    el.load();
    el.play()
      .then(() => {
        setIsPlaying(true);
        setErrorMsg(null);
      })
      .catch(() => {
        setIsPlaying(false);
      });
  }, [currentTrackSrc, muted, volume, playbackRate]);

  const playTrackById = (id: string) => {
    if (id === currentTrackId && mediaRef.current) {
      mediaRef.current.currentTime = 0;
      mediaRef.current.play().catch(() => {});
      return;
    }
    setCurrentTrackId(id);
    setErrorMsg(null);
  };

  const togglePlay = () => {
    const el = mediaRef.current;
    if (!currentTrack) {
      if (playlist.length > 0) {
        setCurrentTrackId(playlist[0].id);
      } else {
        openMediaDialog();
      }
      return;
    }
    if (!el) return;
    if (audioCtxRef.current?.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
    if (el.paused) {
      el.play().catch(() => setIsPlaying(false));
    } else {
      el.pause();
    }
  };

  const stopPlayback = () => {
    const el = mediaRef.current;
    if (el) {
      el.pause();
      el.currentTime = 0;
    }
    setIsPlaying(false);
    setCurrentTime(0);
  };

  const skipBy = (delta: number) => {
    const el = mediaRef.current;
    if (!el || !currentTrack) return;
    const next = Math.max(0, Math.min(el.duration || 0, el.currentTime + delta));
    el.currentTime = next;
    setCurrentTime(next);
  };

  const playNext = useCallback(
    (autoEnd = false) => {
      if (playlist.length === 0) return;
      if (autoEnd && repeat === 'one' && mediaRef.current) {
        mediaRef.current.currentTime = 0;
        mediaRef.current.play().catch(() => {});
        return;
      }
      const idx = playlist.findIndex((t) => t.id === currentTrackId);
      if (shuffle && playlist.length > 1) {
        let nextIdx = idx;
        while (nextIdx === idx) {
          nextIdx = Math.floor(Math.random() * playlist.length);
        }
        setCurrentTrackId(playlist[nextIdx].id);
        return;
      }
      if (idx + 1 < playlist.length) {
        setCurrentTrackId(playlist[idx + 1].id);
      } else if (repeat === 'all' || !autoEnd) {
        setCurrentTrackId(playlist[0].id);
      } else {
        setIsPlaying(false);
      }
    },
    [playlist, currentTrackId, repeat, shuffle]
  );

  const playPrev = () => {
    if (playlist.length === 0) return;
    if (currentTime > 3 && mediaRef.current) {
      mediaRef.current.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    const idx = playlist.findIndex((t) => t.id === currentTrackId);
    const prevIdx = idx <= 0 ? playlist.length - 1 : idx - 1;
    setCurrentTrackId(playlist[prevIdx].id);
  };

  const removeTrack = (id: string) => {
    setPlaylist((prev) => {
      const target = prev.find((t) => t.id === id);
      if (target?.objectUrl) {
        try {
          URL.revokeObjectURL(target.objectUrl);
        } catch {
          // ignore
        }
      }
      const remaining = prev.filter((t) => t.id !== id);
      if (currentTrackId === id) {
        if (mediaRef.current) {
          mediaRef.current.pause();
          mediaRef.current.removeAttribute('src');
          mediaRef.current.load();
        }
        lastLoadedSrcRef.current = null;
        setCurrentTrackId(remaining[0]?.id || null);
        setIsPlaying(false);
        setCurrentTime(0);
        setDuration(0);
      }
      return remaining;
    });
  };

  const cycleRepeat = () => {
    setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'));
  };

  const addFinderMedia = (f: FileItem) => {
    if (!f.mediaUrl) return;
    const trackId = `finder-${f.id}`;
    const track: MediaTrack = {
      id: trackId,
      name: f.name,
      src: f.mediaUrl,
      kind: isVideoFile(f) ? 'video' : 'audio',
      mimeType: f.mimeType,
      sizeLabel: f.size,
      source: 'finder',
    };
    setPlaylist((prev) => (prev.some((t) => t.id === trackId) ? prev : [...prev, track]));
    setCurrentTrackId(trackId);
    setErrorMsg(null);
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const volPct = muted ? 0 : Math.round(volume * 100);
  const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2];

  return (
    <div
      className="flex flex-col flex-1 min-h-0 bg-[#1a1a1c] text-neutral-100 select-none relative"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        if (e.dataTransfer.files?.length) addLocalFiles(e.dataTransfer.files);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="video/*,audio/*,.mkv,.avi,.mov,.flv,.wmv,.flac,.m4a,.mp4,.mp3,.wav,.ogg,.webm"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) addLocalFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Main viewport + optional Playlist / Equalizer */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {/* Video / Cone Stage */}
        <div
          className="flex-1 min-w-0 bg-black flex flex-col items-center justify-center relative overflow-hidden"
          onDoubleClick={() => setIsExpandedView((v) => !v)}
        >
          {/* Real HTML5 media element */}
          <video
            ref={mediaRef}
            playsInline
            preload="auto"
            onClick={togglePlay}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              const valid = Number.isFinite(d) ? d : 0;
              setDuration(valid);
              if (currentTrackId && valid > 0) {
                setDurations((prev) => (prev[currentTrackId] === valid ? prev : { ...prev, [currentTrackId]: valid }));
              }
            }}
            onEnded={() => playNext(true)}
            onError={() => {
              if (!currentTrack) return;
              setErrorMsg(
                ja
                  ? `「${currentTrack.name}」を再生できませんでした。このブラウザが対応していない形式の可能性があります。`
                  : `Could not play "${currentTrack.name}". Your browser may not support this codec.`
              );
              setIsPlaying(false);
            }}
            className={`${
              currentTrack && currentTrack.kind === 'video' ? 'w-full h-full object-contain' : 'hidden'
            }`}
          />

          {/* Iconic VLC cone idle or audio-only center display */}
          {(!currentTrack || currentTrack.kind === 'audio') && (
            <div className="flex flex-col items-center justify-center gap-4 px-6 text-center">
              <div
                className={`drop-shadow-[0_14px_30px_rgba(255,122,0,0.22)] transition-transform duration-300 ${
                  isPlaying ? 'scale-105' : ''
                }`}
              >
                <VlcIcon size={currentTrack ? 86 : 112} />
              </div>

              {currentTrack ? (
                <div className="space-y-1 max-w-md">
                  <div className="text-[15px] font-semibold text-white truncate">{currentTrack.name}</div>
                  <div className="text-[11.5px] text-neutral-400">
                    {isPlaying
                      ? ja
                        ? 'オーディオを再生中'
                        : 'Playing Audio'
                      : ja
                      ? '一時停止中'
                      : 'Paused'}
                    {currentTrack.sizeLabel ? ` · ${currentTrack.sizeLabel}` : ''}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="text-[14px] font-medium text-neutral-200">
                    {ja ? 'VLC メディアプレイヤー' : 'VLC media player'}
                  </div>
                  <div className="text-[11.5px] text-neutral-400 max-w-xs leading-relaxed">
                    {ja
                      ? 'MP4・WebM・MOV・MP3・WAV・FLACなどのファイルをドロップするか、下のボタンから開いてください。'
                      : 'Drop MP4, WebM, MOV, MP3, WAV, M4A, OGG, or FLAC files here to start playing.'}
                  </div>
                  <button
                    type="button"
                    onClick={openMediaDialog}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[5px] bg-[#ff7a00] hover:bg-[#ff8c1f] active:bg-[#e06a00] text-white text-[12px] font-medium shadow-md transition-colors"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    {ja ? 'メディアを開く…' : 'Open Media…'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Top subtle filename overlay while video is loaded */}
          {currentTrack && (
            <div className="absolute top-2.5 left-3 right-3 flex items-center justify-between pointer-events-none opacity-80">
              <span className="px-2 py-0.5 rounded bg-black/55 backdrop-blur-sm text-[11px] text-white/90 truncate max-w-[75%]">
                {currentTrack.name}
              </span>
              <span className="px-2 py-0.5 rounded bg-black/55 backdrop-blur-sm text-[10.5px] text-white/75 uppercase">
                {currentTrack.kind}
              </span>
            </div>
          )}

          {/* Error banner */}
          {errorMsg && (
            <div className="absolute bottom-3 left-3 right-3 px-3 py-2 rounded-md bg-red-950/90 border border-red-500/40 text-red-100 text-[11.5px] flex items-center justify-between gap-2 z-20">
              <span className="truncate">{errorMsg}</span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2 py-0.5 rounded bg-white/15 hover:bg-white/25 text-white text-[11px] font-medium"
                >
                  {ja ? 'ファイルを選択…' : 'Browse File…'}
                </button>
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  className="opacity-70 hover:opacity-100"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Drag-and-drop overlay */}
          {isDraggingOver && (
            <div className="absolute inset-0 bg-[#ff7a00]/20 border-2 border-dashed border-[#ff7a00] flex items-center justify-center z-20 pointer-events-none">
              <div className="px-5 py-3 rounded-lg bg-black/80 text-white text-[13px] font-medium">
                {ja ? 'ドロップしてVLCで再生' : 'Drop media files to play in VLC'}
              </div>
            </div>
          )}
        </div>

        {/* Classic VLC Playlist Drawer */}
        {showPlaylist && (
          <aside className="w-[248px] shrink-0 bg-[#232326] border-l border-black/50 flex flex-col">
            <div className="h-[34px] shrink-0 px-2.5 flex items-center justify-between border-b border-white/10 bg-[#2c2c30]">
              <span className="text-[11.5px] font-semibold text-neutral-200">
                {ja ? 'プレイリスト' : 'Playlist'} ({playlist.length})
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title={ja ? 'ファイルを追加' : 'Add media files'}
                  onClick={openMediaDialog}
                  className="p-1 rounded hover:bg-white/10 text-neutral-200"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
                {playlist.length > 0 && (
                  <button
                    type="button"
                    title={ja ? 'プレイリストを消去' : 'Clear playlist'}
                    onClick={() => {
                      stopPlayback();
                      if (mediaRef.current) {
                        mediaRef.current.removeAttribute('src');
                        mediaRef.current.load();
                      }
                      lastLoadedSrcRef.current = null;
                      playlist.forEach((t) => t.objectUrl && URL.revokeObjectURL(t.objectUrl));
                      setPlaylist([]);
                      setCurrentTrackId(null);
                    }}
                    className="p-1 rounded hover:bg-white/10 text-neutral-300"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto mac-scrollbar divide-y divide-white/5 text-[11.5px]">
              {playlist.length === 0 ? (
                <div className="p-4 text-center text-neutral-400 space-y-2">
                  <div>{ja ? 'プレイリストは空です' : 'Playlist is empty'}</div>
                  <button
                    type="button"
                    onClick={openMediaDialog}
                    className="text-[#ff9b26] hover:underline text-[11px]"
                  >
                    {ja ? 'ファイルを追加…' : 'Add files…'}
                  </button>
                </div>
              ) : (
                playlist.map((track) => {
                  const active = track.id === currentTrackId;
                  return (
                    <div
                      key={track.id}
                      onDoubleClick={() => playTrackById(track.id)}
                      onClick={() => playTrackById(track.id)}
                      className={`group px-2.5 py-2 flex items-center justify-between gap-2 cursor-default ${
                        active ? 'bg-[#ff7a00]/25 text-white' : 'hover:bg-white/5 text-neutral-200'
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            active ? 'bg-[#ff9b26]' : 'bg-transparent'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="truncate font-medium leading-tight">{track.name}</div>
                          <div className="text-[10px] text-neutral-400 uppercase mt-0.5">
                            {track.kind}
                            {durations[track.id] ? ` · ${formatTime(durations[track.id])}` : ''}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeTrack(track.id);
                        }}
                        className="opacity-0 group-hover:opacity-75 hover:!opacity-100 p-0.5 rounded hover:bg-white/10"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })
              )}

              {finderMediaFiles.length > 0 && (
                <div className="pt-2">
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                    {ja ? 'Finder内のメディア' : 'Finder Media'}
                  </div>
                  {finderMediaFiles.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => addFinderMedia(f)}
                      className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-white/5 text-neutral-300"
                    >
                      <span className="truncate">{f.name}</span>
                      <Plus className="w-3 h-3 shrink-0 opacity-60" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}

        {/* Authentic Equalizer Popover */}
        {showEq && (
          <div className="absolute bottom-2.5 right-3 z-30 w-[300px] rounded-lg bg-[#2a2a2e]/95 backdrop-blur-md border border-white/15 shadow-2xl p-3 text-[11px] space-y-3">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 font-semibold text-neutral-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={eqEnabled}
                  onChange={(e) => {
                    ensureEqGraph();
                    setEqEnabled(e.target.checked);
                  }}
                  className="accent-[#ff7a00]"
                />
                {ja ? 'イコライザ' : 'Equalizer'}
              </label>
              <div className="flex items-center gap-1.5">
                <select
                  value={eqPreset}
                  onChange={(e) => {
                    const name = e.target.value;
                    setEqPreset(name);
                    setEqGains([...(EQ_PRESETS[name] || EQ_PRESETS.Flat)]);
                    if (!eqEnabled) {
                      ensureEqGraph();
                      setEqEnabled(true);
                    }
                  }}
                  className="bg-[#1a1a1d] border border-white/15 rounded px-1.5 py-0.5 text-[10.5px] outline-none"
                >
                  {Object.keys(EQ_PRESETS).map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setShowEq(false)}
                  className="p-0.5 rounded hover:bg-white/10"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-5 gap-2 pt-1">
              {EQ_LABELS.map((lbl, idx) => (
                <div key={lbl} className="flex flex-col items-center gap-1.5">
                  <span className="text-[9.5px] text-neutral-400 tabular-nums">
                    {eqGains[idx] > 0 ? `+${eqGains[idx]}` : eqGains[idx]}dB
                  </span>
                  <div className="h-[74px] flex items-center justify-center">
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={1}
                      value={eqGains[idx]}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setEqGains((prev) => prev.map((g, i) => (i === idx ? val : g)));
                        if (!eqEnabled) {
                          ensureEqGraph();
                          setEqEnabled(true);
                        }
                      }}
                      className="w-[70px] -rotate-90 accent-[#ff7a00] cursor-pointer"
                    />
                  </div>
                  <span className="text-[9.5px] text-neutral-400">{lbl}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Authentic macOS VLC Bottom Control Bar */}
      <div className="shrink-0 bg-gradient-to-b from-[#333336] to-[#232325] border-t border-white/10 px-3 py-2 flex flex-col gap-1.5">
        {/* Progress bar row */}
        <div className="flex items-center gap-2.5">
          <span className="text-[10.5px] font-mono tabular-nums text-neutral-300 w-[40px] text-right">
            {formatTime(currentTime)}
          </span>
          <div className="flex-1 relative h-3 flex items-center group">
            <div className="w-full h-[5px] rounded-full bg-[#151517] border border-white/10 overflow-hidden shadow-inner">
              <div
                className="h-full bg-gradient-to-r from-[#ff7a00] to-[#ffaa3b]"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <input
              type="range"
              aria-label="Seek position"
              min={0}
              max={duration || 0}
              step={0.1}
              value={Math.min(currentTime, duration || 0)}
              disabled={!currentTrack || duration <= 0}
              onChange={(e) => {
                const next = Number(e.target.value);
                setCurrentTime(next);
                if (mediaRef.current) mediaRef.current.currentTime = next;
              }}
              className="absolute inset-0 w-full opacity-0 cursor-pointer disabled:cursor-default"
            />
            <div
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[11px] h-[11px] rounded-full bg-gradient-to-b from-white to-neutral-300 border border-black/50 shadow"
              style={{ left: `${progressPct}%` }}
            />
          </div>
          <button
            type="button"
            onClick={() => setShowRemaining((v) => !v)}
            className="text-[10.5px] font-mono tabular-nums text-neutral-300 w-[46px] text-left hover:text-white"
            title={ja ? '残り時間/総時間を切り替え' : 'Toggle remaining / total time'}
          >
            {showRemaining && duration > 0 ? `-${formatTime(duration - currentTime)}` : formatTime(duration)}
          </button>
        </div>

        {/* Transport & VLC tools row */}
        <div className="flex items-center justify-between gap-2">
          {/* Left: classic VLC segmented transport cluster */}
          <div className="flex items-center gap-1">
            <div className="flex items-center rounded-[5px] bg-[#1e1e20] border border-white/15 overflow-hidden shadow-inner">
              <button
                type="button"
                title={ja ? '前のトラック' : 'Previous'}
                onClick={playPrev}
                className="px-2 py-1 hover:bg-white/10 active:bg-white/15 text-neutral-200"
              >
                <SkipBack className="w-3.5 h-3.5" fill="currentColor" />
              </button>
              <div className="w-[1px] h-4 bg-white/10" />
              <button
                type="button"
                title={isPlaying ? (ja ? '一時停止' : 'Pause') : ja ? '再生' : 'Play'}
                onClick={togglePlay}
                className="px-2.5 py-1 hover:bg-white/10 active:bg-white/15 text-white"
              >
                {isPlaying ? (
                  <Pause className="w-3.5 h-3.5" fill="currentColor" />
                ) : (
                  <Play className="w-3.5 h-3.5" fill="currentColor" />
                )}
              </button>
              <div className="w-[1px] h-4 bg-white/10" />
              <button
                type="button"
                title={ja ? '次のトラック' : 'Next'}
                onClick={() => playNext(false)}
                className="px-2 py-1 hover:bg-white/10 active:bg-white/15 text-neutral-200"
              >
                <SkipForward className="w-3.5 h-3.5" fill="currentColor" />
              </button>
            </div>

            <button
              type="button"
              title={ja ? '停止' : 'Stop'}
              onClick={stopPlayback}
              className="p-1.5 rounded-[5px] bg-[#1e1e20] border border-white/15 hover:bg-white/10 text-neutral-200"
            >
              <Square className="w-3 h-3" fill="currentColor" />
            </button>

            <button
              type="button"
              title={ja ? '10秒戻る' : 'Back 10s'}
              onClick={() => skipBy(-10)}
              className="p-1.5 rounded-[5px] hover:bg-white/10 text-neutral-300"
            >
              <Rewind className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title={ja ? '10秒進む' : 'Forward 10s'}
              onClick={() => skipBy(10)}
              className="p-1.5 rounded-[5px] hover:bg-white/10 text-neutral-300"
            >
              <FastForward className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              title={ja ? 'ファイルを開く' : 'Open Media…'}
              onClick={openMediaDialog}
              className="p-1.5 rounded-[5px] hover:bg-white/10 text-neutral-300 ml-0.5"
            >
              <FolderOpen className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Center: Shuffle / Repeat / Playlist / EQ / Speed */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              title={ja ? 'シャッフル' : 'Shuffle'}
              onClick={() => setShuffle((v) => !v)}
              className={`p-1.5 rounded-[5px] transition-colors ${
                shuffle ? 'bg-[#ff7a00]/25 text-[#ff9b26]' : 'hover:bg-white/10 text-neutral-300'
              }`}
            >
              <Shuffle className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title={`${ja ? 'リピート' : 'Repeat'}: ${repeat}`}
              onClick={cycleRepeat}
              className={`p-1.5 rounded-[5px] transition-colors ${
                repeat !== 'off' ? 'bg-[#ff7a00]/25 text-[#ff9b26]' : 'hover:bg-white/10 text-neutral-300'
              }`}
            >
              {repeat === 'one' ? <Repeat1 className="w-3.5 h-3.5" /> : <Repeat className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              title={ja ? 'プレイリスト' : 'Playlist'}
              onClick={() => setShowPlaylist((v) => !v)}
              className={`p-1.5 rounded-[5px] transition-colors ${
                showPlaylist ? 'bg-[#ff7a00]/25 text-[#ff9b26]' : 'hover:bg-white/10 text-neutral-300'
              }`}
            >
              <ListMusic className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title={ja ? 'イコライザ' : 'Equalizer'}
              onClick={() => setShowEq((v) => !v)}
              className={`p-1.5 rounded-[5px] transition-colors ${
                showEq || eqEnabled ? 'bg-[#ff7a00]/25 text-[#ff9b26]' : 'hover:bg-white/10 text-neutral-300'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
            <select
              aria-label="Playback speed"
              value={playbackRate}
              onChange={(e) => setPlaybackRate(Number(e.target.value))}
              className="bg-[#1e1e20] border border-white/15 rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-mono text-neutral-200 outline-none cursor-pointer"
            >
              {speeds.map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </select>
          </div>

          {/* Right: iconic VLC wedge volume bar + expand */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              title={muted ? (ja ? 'ミュート解除' : 'Unmute') : ja ? 'ミュート' : 'Mute'}
              onClick={() => setMuted((m) => !m)}
              className="p-1 rounded hover:bg-white/10 text-neutral-200"
            >
              {muted || volume === 0 ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>

            <div className="relative w-[78px] h-[18px] flex items-center">
              <svg width="78" height="18" viewBox="0 0 78 18" className="w-full h-full">
                <defs>
                  <linearGradient id="vlcVolGrad" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#22c55e" />
                    <stop offset="68%" stopColor="#f59e0b" />
                    <stop offset="100%" stopColor="#ef4444" />
                  </linearGradient>
                  <clipPath id="vlcVolTriangle">
                    <polygon points="0,16 78,2 78,16" />
                  </clipPath>
                </defs>
                <polygon points="0,16 78,2 78,16" fill="rgba(255,255,255,0.14)" />
                <rect
                  x="0"
                  y="0"
                  width={Math.round((volPct / 100) * 78)}
                  height="18"
                  fill="url(#vlcVolGrad)"
                  clipPath="url(#vlcVolTriangle)"
                />
              </svg>
              <input
                type="range"
                aria-label="Volume"
                min={0}
                max={1}
                step={0.02}
                value={muted ? 0 : volume}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setVolume(v);
                  if (v > 0 && muted) setMuted(false);
                }}
                className="absolute inset-0 w-full opacity-0 cursor-pointer"
              />
            </div>

            <button
              type="button"
              title={isExpandedView ? (ja ? '通常表示' : 'Normal View') : ja ? '表示を拡大' : 'Expand View'}
              onClick={() => setIsExpandedView((v) => !v)}
              className="p-1 rounded hover:bg-white/10 text-neutral-300"
            >
              {isExpandedView ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Expanded overlay mode inside VLC window */}
      {isExpandedView && (
        <button
          type="button"
          onClick={() => setIsExpandedView(false)}
          className="absolute top-2.5 right-3 z-40 px-2 py-0.5 rounded bg-black/70 text-[10.5px] text-white/90 hover:bg-black/90"
        >
          {ja ? '縮小' : 'Exit Expand'}
        </button>
      )}
    </div>
  );
};
