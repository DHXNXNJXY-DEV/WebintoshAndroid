import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Compass,
  Disc3,
  Heart,
  ListMusic,
  ListPlus,
  Mic2,
  Music2,
  Pause,
  Play,
  Plus,
  Radio,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { FileItem, FinderOpenRequest } from '../../types/os';
import { isAudioFile, isVideoFile } from '../../utils/fileAssociations';
import { LangCode } from '../../utils/i18n';

interface MusicAppProps {
  files: FileItem[];
  lang: LangCode;
  openFileId?: string;
  openFileSeq?: number;
  onShowToast?: (msg: string) => void;
  onOpenFinderDialog?: (req: FinderOpenRequest) => void;
}

interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  src: string;
  duration?: number;
  addedAt: number;
  source: 'local' | 'finder';
  objectUrl?: string;
}

interface UserPlaylist {
  id: string;
  name: string;
  trackIds: string[];
}

type NavSection =
  | 'for-you'
  | 'browse'
  | 'radio'
  | 'recent'
  | 'songs'
  | 'artists'
  | 'albums'
  | 'favorites'
  | `pl:${string}`;

type RepeatMode = 'off' | 'all' | 'one';

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function parseFilenameMeta(filename: string): { title: string; artist: string } {
  const base = filename.replace(/\.[^.]+$/, '').trim();
  const dashIdx = base.indexOf(' - ');
  if (dashIdx > 0) {
    return {
      artist: base.slice(0, dashIdx).trim(),
      title: base.slice(dashIdx + 3).trim(),
    };
  }
  return { title: base, artist: 'Unknown Artist' };
}

export const MusicApp: React.FC<MusicAppProps> = ({
  files,
  lang,
  openFileId,
  openFileSeq,
  onShowToast,
  onOpenFinderDialog,
}) => {
  const ja = lang === 'ja';
  const audioRef = useRef<HTMLAudioElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastOpenedKeyRef = useRef<string | null>(null);
  const objectUrlsRef = useRef<string[]>([]);

  const [section, setSection] = useState<NavSection>('songs');
  const [search, setSearch] = useState('');
  const [localTracks, setLocalTracks] = useState<MusicTrack[]>([]);
  const [durations, setDurations] = useState<Record<string, number>>({});
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [playlists, setPlaylists] = useState<UserPlaylist[]>([]);
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');

  const [currentTrackId, setCurrentTrackId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.75);
  const [muted, setMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const [showUpNext, setShowUpNext] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [addMenuTrackId, setAddMenuTrackId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const lastLoadedSrcRef = useRef<string | null>(null);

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

  // Merge Finder audio files (that have playable mediaUrl) with session local imports
  const allTracks = useMemo<MusicTrack[]>(() => {
    const finderTracks: MusicTrack[] = files
      .filter((f) => f.parentId !== 'trash' && isAudioFile(f) && Boolean(f.mediaUrl))
      .map((f, idx) => {
        const meta = parseFilenameMeta(f.name);
        return {
          id: `finder-${f.id}`,
          title: meta.title,
          artist: meta.artist,
          album: ja ? 'Finder ライブラリ' : 'Finder Library',
          src: f.mediaUrl!,
          duration: durations[`finder-${f.id}`],
          addedAt: -idx,
          source: 'finder' as const,
        };
      });
    const merged: MusicTrack[] = localTracks.map((t) => ({
      ...t,
      duration: durations[t.id] ?? t.duration,
    }));
    finderTracks.forEach((ft) => {
      if (!merged.some((t) => t.id === ft.id)) merged.push(ft);
    });
    return merged;
  }, [localTracks, files, ja, durations]);

  const currentTrack = useMemo(
    () => allTracks.find((t) => t.id === currentTrackId) || null,
    [allTracks, currentTrackId]
  );
  const currentTrackSrc = currentTrack?.src || null;

  const playTrack = useCallback((track: MusicTrack) => {
    setErrorMsg(null);
    setCurrentTrackId(track.id);
    const el = audioRef.current;
    if (!el) return;
    if (lastLoadedSrcRef.current !== track.src) {
      el.src = track.src;
      lastLoadedSrcRef.current = track.src;
      el.load();
    } else if (el.ended) {
      el.currentTime = 0;
    }
    el.volume = muted ? 0 : volume;
    el.play()
      .then(() => {
        setIsPlaying(true);
        setErrorMsg(null);
      })
      .catch((err) => {
        if (err && err.name === 'NotAllowedError') {
          setIsPlaying(false);
        } else {
          setIsPlaying(false);
        }
      });
  }, [muted, volume]);

  const importFiles = useCallback(
    (fileList: FileList | File[]) => {
      const incoming = Array.from(fileList).filter((f) => {
        if (f.type.startsWith('audio/') || f.type.startsWith('video/')) return true;
        return /\.(mp3|wav|m4a|ogg|oga|opus|flac|aac|wma|aiff?|mp4|webm|m4v)$/i.test(f.name);
      });
      if (incoming.length === 0) {
        onShowToast?.(ja ? '対応している音楽ファイルを選択してください' : 'Please select audio files');
        return;
      }
      const created: MusicTrack[] = incoming.map((f, idx) => {
        const url = URL.createObjectURL(f);
        objectUrlsRef.current.push(url);
        const meta = parseFilenameMeta(f.name);
        return {
          id: `local-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          title: meta.title,
          artist: meta.artist,
          album: ja ? '読み込み済み' : 'Imported',
          src: url,
          addedAt: Date.now() + idx,
          source: 'local',
          objectUrl: url,
        };
      });
      setLocalTracks((prev) => [...created, ...prev]);
      setSection((cur) => (cur === 'for-you' || cur === 'browse' || cur === 'radio' ? 'songs' : cur));
      if (!currentTrackId) {
        playTrack(created[0]);
      }
      onShowToast?.(
        ja
          ? `${created.length} 件のトラックを追加しました`
          : `Added ${created.length} ${created.length === 1 ? 'track' : 'tracks'} to Music`
      );
    },
    [currentTrackId, ja, onShowToast, playTrack]
  );

  const openMusicDialog = useCallback(() => {
    if (onOpenFinderDialog) {
      onOpenFinderDialog({
        title: ja ? 'オーディオを開く' : 'Open Audio',
        initialFolder: 'music',
        accept: 'audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac,.opus,.mp4,.webm,.m4v',
        multiple: true,
        filterLabel: ja ? 'オーディオ' : 'Audio',
        fileFilter: (f) => isAudioFile(f) || isVideoFile(f),
        onSelectFinderFile: (target) => {
          if (!target.mediaUrl) {
            setErrorMsg(
              ja
                ? `「${target.name}」の音声データが見つかりません。`
                : `No playable audio attached to "${target.name}".`
            );
            return;
          }
          const id = `finder-${target.id}`;
          const meta = parseFilenameMeta(target.name);
          const track: MusicTrack = {
            id,
            title: meta.title,
            artist: meta.artist,
            album: ja ? 'Finder ライブラリ' : 'Finder Library',
            src: target.mediaUrl,
            addedAt: Date.now(),
            source: 'finder',
          };
          if (!isAudioFile(target) && isVideoFile(target)) {
            setLocalTracks((prev) => (prev.some((t) => t.id === id) ? prev : [track, ...prev]));
          }
          setSection('songs');
          playTrack(track);
        },
        onSelectComputerFiles: (picked) => {
          if (picked.length > 0) importFiles(picked);
        },
      });
    } else {
      fileInputRef.current?.click();
    }
  }, [importFiles, ja, onOpenFinderDialog, playTrack]);

  // Open audio/media file routed from Finder, Desktop, Terminal, or Open With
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
          ? `「${target.name}」の音声データを読み込めません。ファイルを追加してください。`
          : `No playable audio attached to "${target.name}". Use Import Audio to load it directly.`
      );
      return;
    }
    const id = `finder-${target.id}`;
    if (!isAudioFile(target) && isVideoFile(target)) {
      const meta = parseFilenameMeta(target.name);
      setLocalTracks((prev) =>
        prev.some((t) => t.id === id)
          ? prev
          : [
              {
                id,
                title: meta.title,
                artist: meta.artist,
                album: ja ? 'メディア' : 'Media',
                src: target.mediaUrl!,
                addedAt: Date.now(),
                source: 'finder',
              },
              ...prev,
            ]
      );
    }
    setErrorMsg(null);
    setSection('songs');
    setCurrentTrackId(id);
  }, [openFileId, openFileSeq, files, ja]);

  // Apply volume & mute
  useEffect(() => {
    if (!audioRef.current) return;
    audioRef.current.volume = muted ? 0 : volume;
  }, [volume, muted]);

  // Load and auto-play ONLY when the actual media src changes (never on metadata updates!)
  useEffect(() => {
    const el = audioRef.current;
    if (!el || !currentTrackSrc) return;
    if (lastLoadedSrcRef.current === currentTrackSrc) return;
    lastLoadedSrcRef.current = currentTrackSrc;
    el.src = currentTrackSrc;
    el.volume = muted ? 0 : volume;
    el.load();
    el.play()
      .then(() => {
        setIsPlaying(true);
        setErrorMsg(null);
      })
      .catch(() => setIsPlaying(false));
  }, [currentTrackSrc, muted, volume]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!currentTrack) {
      if (allTracks.length > 0) playTrack(allTracks[0]);
      else openMusicDialog();
      return;
    }
    if (!el) return;
    if (lastLoadedSrcRef.current !== currentTrack.src) {
      playTrack(currentTrack);
      return;
    }
    if (el.paused) {
      el.play()
        .then(() => {
          setIsPlaying(true);
          setErrorMsg(null);
        })
        .catch(() => {
          setIsPlaying(false);
          setErrorMsg(
            ja
              ? `「${currentTrack.title}」を再生できませんでした。`
              : `Could not play "${currentTrack.title}". Your browser may not support this audio format.`
          );
        });
    } else {
      el.pause();
    }
  };

  const playNext = useCallback(
    (autoEnd = false) => {
      if (allTracks.length === 0) return;
      if (autoEnd && repeat === 'one' && audioRef.current) {
        audioRef.current.currentTime = 0;
        audioRef.current.play().catch(() => {});
        return;
      }
      const idx = allTracks.findIndex((t) => t.id === currentTrackId);
      if (shuffle && allTracks.length > 1) {
        let nextIdx = idx;
        while (nextIdx === idx) nextIdx = Math.floor(Math.random() * allTracks.length);
        setCurrentTrackId(allTracks[nextIdx].id);
        return;
      }
      if (idx + 1 < allTracks.length) {
        setCurrentTrackId(allTracks[idx + 1].id);
      } else if (repeat === 'all' || !autoEnd) {
        setCurrentTrackId(allTracks[0].id);
      } else {
        setIsPlaying(false);
      }
    },
    [allTracks, currentTrackId, repeat, shuffle]
  );

  const playPrev = () => {
    if (allTracks.length === 0) return;
    if (currentTime > 3 && audioRef.current) {
      audioRef.current.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    const idx = allTracks.findIndex((t) => t.id === currentTrackId);
    const prevIdx = idx <= 0 ? allTracks.length - 1 : idx - 1;
    setCurrentTrackId(allTracks[prevIdx].id);
  };

  const toggleFavorite = (id: string) => {
    setFavoriteIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const createPlaylist = () => {
    const clean = newPlaylistName.trim();
    if (!clean) {
      setCreatingPlaylist(false);
      return;
    }
    const id = `pl-${Date.now()}`;
    setPlaylists((prev) => [...prev, { id, name: clean, trackIds: [] }]);
    setNewPlaylistName('');
    setCreatingPlaylist(false);
    setSection(`pl:${id}`);
  };

  const addTrackToPlaylist = (playlistId: string, trackId: string) => {
    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId && !pl.trackIds.includes(trackId)
          ? { ...pl, trackIds: [...pl.trackIds, trackId] }
          : pl
      )
    );
    setAddMenuTrackId(null);
    onShowToast?.(ja ? 'プレイリストに追加しました' : 'Added to playlist');
  };

  const removeTrack = (track: MusicTrack) => {
    if (track.source === 'local') {
      if (track.objectUrl) {
        try {
          URL.revokeObjectURL(track.objectUrl);
        } catch {
          // ignore
        }
      }
      setLocalTracks((prev) => prev.filter((t) => t.id !== track.id));
    }
    setPlaylists((prev) =>
      prev.map((pl) => ({ ...pl, trackIds: pl.trackIds.filter((id) => id !== track.id) }))
    );
    if (currentTrackId === track.id) {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute('src');
        audioRef.current.load();
      }
      lastLoadedSrcRef.current = null;
      setCurrentTrackId(null);
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
    }
  };

  const activePlaylist = section.startsWith('pl:')
    ? playlists.find((p) => p.id === section.slice(3)) || null
    : null;

  const visibleTracks = useMemo(() => {
    let base: MusicTrack[] = allTracks;
    if (section === 'recent') {
      base = [...allTracks].sort((a, b) => b.addedAt - a.addedAt);
    } else if (section === 'favorites') {
      base = allTracks.filter((t) => favoriteIds.includes(t.id));
    } else if (activePlaylist) {
      base = activePlaylist.trackIds
        .map((id) => allTracks.find((t) => t.id === id))
        .filter((t): t is MusicTrack => Boolean(t));
    }
    const q = search.trim().toLowerCase();
    if (q) {
      base = base.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          t.album.toLowerCase().includes(q)
      );
    }
    return base;
  }, [allTracks, section, favoriteIds, activePlaylist, search]);

  const groupedByArtist = useMemo(() => {
    const map = new Map<string, MusicTrack[]>();
    visibleTracks.forEach((t) => {
      const list = map.get(t.artist) || [];
      list.push(t);
      map.set(t.artist, list);
    });
    return Array.from(map.entries());
  }, [visibleTracks]);

  const groupedByAlbum = useMemo(() => {
    const map = new Map<string, MusicTrack[]>();
    visibleTracks.forEach((t) => {
      const list = map.get(t.album) || [];
      list.push(t);
      map.set(t.album, list);
    });
    return Array.from(map.entries());
  }, [visibleTracks]);

  const upNextQueue = useMemo(() => {
    if (!currentTrackId) return allTracks;
    const idx = allTracks.findIndex((t) => t.id === currentTrackId);
    if (idx === -1) return allTracks;
    return [...allTracks.slice(idx + 1), ...allTracks.slice(0, idx)];
  }, [allTracks, currentTrackId]);

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const heading = activePlaylist
    ? activePlaylist.name
    : section === 'for-you'
    ? ja
      ? 'For You'
      : 'For You'
    : section === 'browse'
    ? ja
      ? '見つける'
      : 'Browse'
    : section === 'radio'
    ? ja
      ? 'ラジオ'
      : 'Radio'
    : section === 'recent'
    ? ja
      ? '最近追加した項目'
      : 'Recently Added'
    : section === 'artists'
    ? ja
      ? 'アーティスト'
      : 'Artists'
    : section === 'albums'
    ? ja
      ? 'アルバム'
      : 'Albums'
    : section === 'favorites'
    ? ja
      ? 'お気に入り'
      : 'Favorites'
    : ja
    ? '曲'
    : 'Songs';

  const renderEmptyImportCard = (title: string, subtitle: string) => (
    <div className="h-full flex flex-col items-center justify-center p-8 text-center gap-3">
      <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#fc5c7d] via-[#fa233b] to-[#d10f28] flex items-center justify-center shadow-lg">
        <Music2 className="w-8 h-8 text-white" />
      </div>
      <div className="text-[16px] font-semibold text-neutral-900 dark:text-neutral-100">{title}</div>
      <div className="text-[12.5px] text-neutral-500 dark:text-neutral-400 max-w-sm leading-relaxed">
        {subtitle}
      </div>
      <button
        type="button"
        onClick={openMusicDialog}
        className="mt-1 inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-[#fa233b] hover:bg-[#e11d34] text-white text-[12.5px] font-medium shadow-sm transition-colors"
      >
        <Upload className="w-3.5 h-3.5" />
        {ja ? '音楽を読み込む…' : 'Import Audio…'}
      </button>
    </div>
  );

  return (
    <div
      className="flex flex-col flex-1 min-h-0 bg-white dark:bg-[#1e1e20] text-neutral-900 dark:text-neutral-100 relative"
      onClick={() => setAddMenuTrackId(null)}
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
        if (e.dataTransfer.files?.length) importFiles(e.dataTransfer.files);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac,.opus,.mp4,.webm,.m4v"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) importFiles(e.target.files);
          e.target.value = '';
        }}
      />

      <audio
        ref={audioRef}
        preload="auto"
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
          setIsPlaying(false);
          setErrorMsg(
            ja
              ? `「${currentTrack.title}」を再生できませんでした。このブラウザが対応していない形式の可能性があります。`
              : `Could not play "${currentTrack.title}". Your browser may not support this audio format.`
          );
        }}
      />

      {/* Authentic macOS Catalina Music Unified Top Transport Bar */}
      <div className="h-[52px] shrink-0 bg-[#f5f5f7] dark:bg-[#2c2c2f] border-b border-black/10 dark:border-white/10 px-3 flex items-center justify-between gap-3">
        {/* Left: Transport controls */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            title={ja ? 'シャッフル' : 'Shuffle'}
            onClick={() => setShuffle((v) => !v)}
            className={`p-1.5 rounded-md transition-colors ${
              shuffle ? 'text-[#fa233b] bg-[#fa233b]/10' : 'text-neutral-500 hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            <Shuffle className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title={ja ? '前へ' : 'Previous'}
            onClick={playPrev}
            className="p-1.5 rounded-md text-neutral-700 dark:text-neutral-200 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <SkipBack className="w-4 h-4" fill="currentColor" />
          </button>
          <button
            type="button"
            title={isPlaying ? (ja ? '一時停止' : 'Pause') : ja ? '再生' : 'Play'}
            onClick={togglePlay}
            className="p-1.5 rounded-md text-neutral-900 dark:text-white hover:bg-black/5 dark:hover:bg-white/10"
          >
            {isPlaying ? (
              <Pause className="w-5 h-5" fill="currentColor" />
            ) : (
              <Play className="w-5 h-5" fill="currentColor" />
            )}
          </button>
          <button
            type="button"
            title={ja ? '次へ' : 'Next'}
            onClick={() => playNext(false)}
            className="p-1.5 rounded-md text-neutral-700 dark:text-neutral-200 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <SkipForward className="w-4 h-4" fill="currentColor" />
          </button>
          <button
            type="button"
            title={`${ja ? 'リピート' : 'Repeat'}: ${repeat}`}
            onClick={() => setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'))}
            className={`p-1.5 rounded-md transition-colors ${
              repeat !== 'off'
                ? 'text-[#fa233b] bg-[#fa233b]/10'
                : 'text-neutral-500 hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            {repeat === 'one' ? <Repeat1 className="w-3.5 h-3.5" /> : <Repeat className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Center: macOS Catalina LCD Now Playing Display */}
        <div className="flex-1 max-w-[440px] h-[38px] rounded-[6px] bg-white dark:bg-[#1c1c1e] border border-black/15 dark:border-white/15 shadow-inner flex items-center gap-2.5 px-2.5 overflow-hidden relative">
          <div className="w-7 h-7 rounded-[4px] bg-gradient-to-br from-[#fc5c7d] to-[#fa233b] flex items-center justify-center shrink-0 shadow-sm">
            <Music2 className="w-4 h-4 text-white" />
          </div>
          {currentTrack ? (
            <div className="flex-1 min-w-0 flex flex-col justify-center">
              <div className="flex items-center justify-between gap-2 text-[11.5px] leading-tight">
                <span className="font-semibold truncate">{currentTrack.title}</span>
                <span className="text-[10px] text-neutral-400 tabular-nums shrink-0">
                  {formatTime(currentTime)} / {formatTime(duration)}
                </span>
              </div>
              <div className="text-[10px] text-neutral-500 dark:text-neutral-400 truncate leading-tight">
                {currentTrack.artist} — {currentTrack.album}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center text-[11.5px] text-neutral-400">
              {ja ? '再生中の項目はありません' : 'Not Playing'}
            </div>
          )}

          {/* Subtle bottom LCD scrubber */}
          {currentTrack && (
            <div className="absolute bottom-0 left-0 right-0 h-[3px] bg-black/10 dark:bg-white/10 group">
              <div
                className="h-full bg-[#fa233b] transition-[width] duration-75"
                style={{ width: `${progressPct}%` }}
              />
              <input
                type="range"
                aria-label="Seek track"
                min={0}
                max={duration || 0}
                step={0.1}
                value={Math.min(currentTime, duration || 0)}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setCurrentTime(next);
                  if (audioRef.current) audioRef.current.currentTime = next;
                }}
                className="absolute -top-2 inset-x-0 h-4 opacity-0 cursor-pointer"
              />
            </div>
          )}
        </div>

        {/* Right: Volume + Import + Up Next */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 text-neutral-600 dark:text-neutral-300"
            >
              {muted || volume === 0 ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            <input
              type="range"
              aria-label="Music volume"
              min={0}
              max={1}
              step={0.02}
              value={muted ? 0 : volume}
              onChange={(e) => {
                const v = Number(e.target.value);
                setVolume(v);
                if (v > 0 && muted) setMuted(false);
              }}
              className="w-[74px] accent-[#fa233b] cursor-pointer"
            />
          </div>
          <button
            type="button"
            title={ja ? '音楽を読み込む' : 'Import Audio'}
            onClick={openMusicDialog}
            className="p-1.5 rounded-md hover:bg-black/5 dark:hover:bg-white/10 text-neutral-600 dark:text-neutral-300"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            title={ja ? '次に再生' : 'Up Next'}
            onClick={() => setShowUpNext((v) => !v)}
            className={`p-1.5 rounded-md transition-colors ${
              showUpNext
                ? 'bg-[#fa233b]/15 text-[#fa233b]'
                : 'hover:bg-black/5 dark:hover:bg-white/10 text-neutral-600 dark:text-neutral-300'
            }`}
          >
            <ListMusic className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body: Sidebar + Main View + Optional Up Next */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Catalina Music Vibrancy Sidebar */}
        <aside className="mac-sidebar-vibrancy w-[194px] shrink-0 border-r border-black/10 dark:border-white/10 p-2.5 overflow-y-auto mac-scrollbar space-y-4">
          <div className="flex items-center gap-1.5 px-2 h-[26px] rounded-[6px] bg-black/5 dark:bg-white/10 border border-black/10 dark:border-white/10">
            <Search className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={ja ? '検索' : 'Search'}
              className="flex-1 min-w-0 bg-transparent text-[12px] outline-none"
            />
          </div>

          <div className="space-y-0.5">
            <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
              {ja ? 'ミュージック' : 'Music'}
            </div>
            {[
              { id: 'for-you' as NavSection, label: 'For You', icon: Sparkles },
              { id: 'browse' as NavSection, label: ja ? '見つける' : 'Browse', icon: Compass },
              { id: 'radio' as NavSection, label: ja ? 'ラジオ' : 'Radio', icon: Radio },
            ].map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`w-full flex items-center gap-2 px-2 py-[5px] rounded-[5px] text-[12.5px] text-left transition-colors ${
                    active ? 'bg-black/10 dark:bg-white/15 font-medium' : 'hover:bg-black/5 dark:hover:bg-white/10'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 text-[#fa233b] shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="space-y-0.5">
            <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
              {ja ? 'ライブラリ' : 'Library'}
            </div>
            {[
              { id: 'recent' as NavSection, label: ja ? '最近追加した項目' : 'Recently Added', icon: Clock },
              { id: 'songs' as NavSection, label: ja ? '曲' : 'Songs', icon: Music2 },
              { id: 'artists' as NavSection, label: ja ? 'アーティスト' : 'Artists', icon: Mic2 },
              { id: 'albums' as NavSection, label: ja ? 'アルバム' : 'Albums', icon: Disc3 },
              { id: 'favorites' as NavSection, label: ja ? 'お気に入り' : 'Favorites', icon: Heart },
            ].map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`w-full flex items-center gap-2 px-2 py-[5px] rounded-[5px] text-[12.5px] text-left transition-colors ${
                    active ? 'bg-black/10 dark:bg-white/15 font-medium' : 'hover:bg-black/5 dark:hover:bg-white/10'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 text-[#fa233b] shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="space-y-0.5">
            <div className="px-2 pb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
              <span>{ja ? 'プレイリスト' : 'Playlists'}</span>
              <button
                type="button"
                title={ja ? '新規プレイリスト' : 'New Playlist'}
                onClick={() => setCreatingPlaylist(true)}
                className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 text-neutral-500"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
            {creatingPlaylist && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  createPlaylist();
                }}
                className="px-1.5 pb-1"
              >
                <input
                  autoFocus
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  onBlur={createPlaylist}
                  onKeyDown={(e) => e.key === 'Escape' && setCreatingPlaylist(false)}
                  placeholder={ja ? 'プレイリスト名' : 'Playlist name'}
                  className="w-full px-2 py-1 text-[12px] rounded bg-white dark:bg-neutral-800 border border-[#fa233b] outline-none"
                />
              </form>
            )}
            {playlists.map((pl) => {
              const id = `pl:${pl.id}` as NavSection;
              const active = section === id;
              return (
                <div
                  key={pl.id}
                  className={`group flex items-center justify-between rounded-[5px] px-2 py-[5px] text-[12.5px] ${
                    active ? 'bg-black/10 dark:bg-white/15 font-medium' : 'hover:bg-black/5 dark:hover:bg-white/10'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSection(id)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left"
                  >
                    <ListMusic className="w-3.5 h-3.5 text-[#fa233b] shrink-0" />
                    <span className="truncate">{pl.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPlaylists((prev) => prev.filter((x) => x.id !== pl.id));
                      if (active) setSection('songs');
                    }}
                    className="opacity-0 group-hover:opacity-70 hover:!opacity-100 p-0.5"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Main Content View */}
        <main className="flex-1 min-w-0 overflow-y-auto mac-scrollbar bg-white dark:bg-[#1e1e20]">
          {section === 'for-you' || section === 'browse' || section === 'radio' ? (
            renderEmptyImportCard(
              heading,
              ja
                ? 'このMacの音楽ファイル（MP3・M4A・WAV・FLAC・OGG）をドラッグ＆ドロップするか読み込んで再生できます。'
                : 'Import or drag and drop your MP3, M4A, WAV, FLAC, or OGG files to build your library and listen offline.'
            )
          ) : (
            <div className="p-6 space-y-4">
              <div className="flex items-end justify-between border-b border-black/10 dark:border-white/10 pb-3">
                <div>
                  <h1 className="text-[24px] font-bold tracking-tight leading-none">{heading}</h1>
                  <div className="text-[12px] text-neutral-500 mt-1.5">
                    {visibleTracks.length} {visibleTracks.length === 1 ? (ja ? '曲' : 'song') : ja ? '曲' : 'songs'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {visibleTracks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => playTrack(visibleTracks[0])}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#fa233b] hover:bg-[#e11d34] text-white text-[12px] font-medium"
                    >
                      <Play className="w-3.5 h-3.5" fill="currentColor" />
                      {ja ? '再生' : 'Play'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={openMusicDialog}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-black/15 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/10 text-[12px]"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {ja ? '追加' : 'Import'}
                  </button>
                </div>
              </div>

              {visibleTracks.length === 0 ? (
                <div className="py-14">
                  {renderEmptyImportCard(
                    ja ? 'ライブラリに曲がありません' : 'Your Library Is Ready',
                    ja
                      ? '音楽ファイルをウィンドウにドロップするか「音楽を読み込む…」をクリックしてください。'
                      : 'Drop your audio files into Music or click Import Audio to start listening.'
                  )}
                </div>
              ) : section === 'artists' ? (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
                  {groupedByArtist.map(([artist, tracks]) => (
                    <div
                      key={artist}
                      className="rounded-xl border border-black/10 dark:border-white/10 p-4 space-y-2 bg-neutral-50/60 dark:bg-white/[0.03]"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#fc5c7d] to-[#fa233b] text-white flex items-center justify-center font-bold text-[16px]">
                          {artist.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-[13.5px] truncate">{artist}</div>
                          <div className="text-[11px] text-neutral-500">
                            {tracks.length} {ja ? '曲' : tracks.length === 1 ? 'song' : 'songs'}
                          </div>
                        </div>
                      </div>
                      <div className="space-y-1 pt-1">
                        {tracks.map((tr) => (
                          <button
                            key={tr.id}
                            type="button"
                            onClick={() => playTrack(tr)}
                            className="w-full text-left text-[12px] px-2 py-1 rounded hover:bg-black/5 dark:hover:bg-white/10 truncate"
                          >
                            {tr.title}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : section === 'albums' ? (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-4">
                  {groupedByAlbum.map(([album, tracks]) => (
                    <button
                      key={album}
                      type="button"
                      onClick={() => playTrack(tracks[0])}
                      className="group text-left space-y-2 p-2 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                    >
                      <div className="aspect-square rounded-lg bg-gradient-to-br from-[#fc5c7d] via-[#fa233b] to-[#a90c22] flex items-center justify-center shadow-md relative">
                        <Disc3 className="w-14 h-14 text-white/90" />
                        <span className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-2 right-2 w-8 h-8 rounded-full bg-white text-[#fa233b] flex items-center justify-center shadow">
                          <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
                        </span>
                      </div>
                      <div>
                        <div className="text-[13px] font-medium truncate">{album}</div>
                        <div className="text-[11px] text-neutral-500">
                          {tracks.length} {ja ? '曲' : tracks.length === 1 ? 'song' : 'songs'}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <table className="w-full text-left border-collapse text-[12.5px]">
                  <thead>
                    <tr className="border-b border-black/10 dark:border-white/10 text-[11px] text-neutral-500 font-medium">
                      <th className="py-1.5 px-2 w-8">#</th>
                      <th className="py-1.5 px-2">{ja ? 'タイトル' : 'Title'}</th>
                      <th className="py-1.5 px-2">{ja ? 'アーティスト' : 'Artist'}</th>
                      <th className="py-1.5 px-2">{ja ? 'アルバム' : 'Album'}</th>
                      <th className="py-1.5 px-2 w-16 text-right">{ja ? '時間' : 'Time'}</th>
                      <th className="py-1.5 px-2 w-20 text-right" />
                    </tr>
                  </thead>
                  <tbody>
                    {visibleTracks.map((tr, i) => {
                      const active = tr.id === currentTrackId;
                      const fav = favoriteIds.includes(tr.id);
                      return (
                        <tr
                          key={tr.id}
                          onDoubleClick={() => playTrack(tr)}
                          className={`group border-b border-black/5 dark:border-white/5 cursor-default ${
                            active
                              ? 'bg-[#fa233b]/10 text-[#fa233b] font-medium'
                              : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                          }`}
                        >
                          <td className="py-2 px-2 text-[11.5px] tabular-nums">
                            <button
                              type="button"
                              onClick={() => (active ? togglePlay() : playTrack(tr))}
                              className="w-5 h-5 flex items-center justify-center"
                            >
                              {active && isPlaying ? (
                                <Pause className="w-3.5 h-3.5" fill="currentColor" />
                              ) : (
                                <>
                                  <span className="group-hover:hidden">{i + 1}</span>
                                  <Play className="w-3.5 h-3.5 hidden group-hover:block" fill="currentColor" />
                                </>
                              )}
                            </button>
                          </td>
                          <td className="py-2 px-2 max-w-[240px] truncate">{tr.title}</td>
                          <td className="py-2 px-2 opacity-80 max-w-[160px] truncate">{tr.artist}</td>
                          <td className="py-2 px-2 opacity-70 max-w-[160px] truncate">{tr.album}</td>
                          <td className="py-2 px-2 text-right tabular-nums opacity-70">
                            {tr.duration ? formatTime(tr.duration) : '--:--'}
                          </td>
                          <td className="py-2 px-2 text-right relative">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => toggleFavorite(tr.id)}
                                className={`p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 ${
                                  fav ? 'text-[#fa233b]' : 'opacity-0 group-hover:opacity-60 hover:!opacity-100'
                                }`}
                              >
                                <Heart className="w-3.5 h-3.5" fill={fav ? 'currentColor' : 'none'} />
                              </button>
                              {playlists.length > 0 && (
                                <button
                                  type="button"
                                  title={ja ? 'プレイリストに追加' : 'Add to playlist'}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setAddMenuTrackId(addMenuTrackId === tr.id ? null : tr.id);
                                  }}
                                  className="p-1 rounded opacity-0 group-hover:opacity-70 hover:!opacity-100 hover:bg-black/10 dark:hover:bg-white/10"
                                >
                                  <ListPlus className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {tr.source === 'local' && (
                                <button
                                  type="button"
                                  title={ja ? '削除' : 'Remove'}
                                  onClick={() => removeTrack(tr)}
                                  className="p-1 rounded opacity-0 group-hover:opacity-70 hover:!opacity-100 hover:bg-red-500/15 hover:text-red-500"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>

                            {addMenuTrackId === tr.id && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="absolute right-2 top-8 z-20 min-w-[150px] rounded-md bg-white dark:bg-[#2a2a2e] border border-black/15 dark:border-white/15 shadow-lg py-1 text-left text-[12px] text-neutral-900 dark:text-neutral-100"
                              >
                                {playlists.map((pl) => (
                                  <button
                                    key={pl.id}
                                    type="button"
                                    onClick={() => addTrackToPlaylist(pl.id, tr.id)}
                                    className="w-full px-3 py-1 text-left hover:bg-[#fa233b] hover:text-white truncate"
                                  >
                                    {pl.name}
                                  </button>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </main>

        {/* Up Next Queue Drawer */}
        {showUpNext && (
          <aside className="w-[236px] shrink-0 border-l border-black/10 dark:border-white/10 bg-[#fafafa] dark:bg-[#242427] flex flex-col">
            <div className="px-3 py-2.5 border-b border-black/10 dark:border-white/10 font-semibold text-[12.5px]">
              {ja ? '次に再生' : 'Up Next'}
            </div>
            <div className="flex-1 overflow-y-auto mac-scrollbar p-2 space-y-1">
              {upNextQueue.length === 0 ? (
                <div className="p-4 text-center text-[11.5px] text-neutral-400">
                  {ja ? 'キューに曲はありません' : 'Nothing queued'}
                </div>
              ) : (
                upNextQueue.map((tr) => (
                  <button
                    key={tr.id}
                    type="button"
                    onClick={() => playTrack(tr)}
                    className="w-full p-2 rounded-md flex items-center gap-2.5 text-left hover:bg-black/5 dark:hover:bg-white/10"
                  >
                    <div className="w-8 h-8 rounded bg-gradient-to-br from-[#fc5c7d] to-[#fa233b] flex items-center justify-center shrink-0">
                      <Music2 className="w-4 h-4 text-white" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[12px] font-medium truncate">{tr.title}</div>
                      <div className="text-[10.5px] text-neutral-500 truncate">{tr.artist}</div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Error banner */}
      {errorMsg && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-40 max-w-[90%] px-3.5 py-2 rounded-lg bg-red-600 text-white text-[12px] shadow-lg flex items-center gap-2.5">
          <span className="truncate">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="shrink-0 opacity-80 hover:opacity-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Drag & drop overlay */}
      {isDraggingOver && (
        <div className="absolute inset-0 bg-[#fa233b]/15 border-2 border-dashed border-[#fa233b] flex items-center justify-center z-30 pointer-events-none">
          <div className="px-5 py-3 rounded-lg bg-black/80 text-white text-[13px] font-medium">
            {ja ? 'ドロップしてミュージックに追加' : 'Drop audio files to add to Music'}
          </div>
        </div>
      )}
    </div>
  );
};
