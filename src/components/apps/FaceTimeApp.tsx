import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Peer, { DataConnection, MediaConnection } from 'peerjs';
import {
  Check,
  Copy,
  Grid,
  Hand,
  Hash,
  Mic,
  MicOff,
  MonitorUp,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOff,
  PhoneOutgoing,
  Plus,
  Radio,
  RefreshCw,
  Square,
  Trash2,
  User,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { FaceTimeIcon } from '../icons/CatalinaIcons';

export interface FaceTimeAppProps {
  initialRoomCode?: string;
  initialRoomSeq?: number;
  defaultName?: string;
  onShowToast?: (msg: string) => void;
}

type CallMode = 'lobby' | 'room' | 'outgoing' | 'incoming';
type RoomRole = 'host' | 'speaker' | 'viewer';

interface PeerMeta {
  name: string;
  videoOff: boolean;
  muted: boolean;
  screenSharing: boolean;
  receiveOnly?: boolean;
  role?: RoomRole;
  handRaised?: boolean;
  renegotiate?: boolean;
}

interface RemoteParticipant {
  peerId: string;
  name: string;
  stream: MediaStream | null;
  streamRev?: number;
  videoOff: boolean;
  muted: boolean;
  screenSharing: boolean;
  speaking: boolean;
  receiveOnly?: boolean;
  role?: RoomRole;
  handRaised?: boolean;
  connectionState?: 'connecting' | 'connected' | 'reconnecting';
}

interface AudienceEntry {
  peerId: string;
  name: string;
  handRaised?: boolean;
  role: RoomRole;
}

interface CallHistoryEntry {
  id: string;
  label: string;
  code: string;
  kind: 'link' | 'outgoing' | 'incoming' | 'missed';
  mediaType: 'video' | 'audio';
  timestamp: number;
  durationSec?: number;
  participantCount?: number;
  isDirect?: boolean;
}

interface IncomingRing {
  fromPeerId: string;
  fromName: string;
  callType: 'video' | 'audio';
  code: string;
}

type SignalMessage =
  | { type: 'join'; peerId: string; meta: PeerMeta; preferViewer?: boolean }
  | { type: 'meta'; peerId: string; meta: PeerMeta }
  | { type: 'roster'; members: Array<{ peerId: string; meta: PeerMeta }>; eventMode?: boolean; totalCount?: number }
  | { type: 'peer-joined'; peerId: string; meta: PeerMeta }
  | { type: 'peer-left'; peerId: string }
  | { type: 'request-offer'; peerId: string; isRelay?: boolean }
  | { type: 'relay-parent'; parentId: string; isEventMode: boolean; role: RoomRole; totalCount: number }
  | { type: 'request-parent'; peerId: string }
  | { type: 'room-stats'; totalCount: number; eventMode: boolean; raisedHands: AudienceEntry[]; stageIds: string[] }
  | { type: 'set-role'; role: RoomRole }
  | { type: 'force-mute' }
  | { type: 'raise-hand'; peerId: string; raised: boolean; name: string }
  | { type: 'ring'; fromPeerId: string; fromName: string; callType: 'video' | 'audio'; code: string }
  | { type: 'ring-ack'; code?: string }
  | { type: 'ring-cancel'; code?: string }
  | { type: 'ring-decline'; code?: string }
  | { type: 'ring-accept'; peerId: string; name: string; code?: string }
  | { type: 'hangup'; peerId: string };

const HISTORY_KEY = 'facetime_history_v1';
const NAME_KEY = 'facetime_name_v1';
const PERSONAL_ID_KEY = 'facetime_personal_id_v1';
const ROOM_PREFIX = 'webintosh-ft-room-';
const DIRECT_PREFIX = 'webintosh-ft-u-';
const GUEST_PREFIX = 'webintosh-ft-g-';
const MAX_STAGE_SPEAKERS = 6;
const RELAY_FANOUT = 4;

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun3.l.google.com:19302' },
  { urls: 'stun:stun4.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const PEER_OPTIONS = {
  secure: true,
  config: {
    iceServers: ICE_SERVERS,
    iceCandidatePoolSize: 4,
  },
};

function isOfflineAndroidApp(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    (window as unknown as { AndroidSafariBridge?: unknown }).AndroidSafariBridge ||
      window.location.hostname === 'appassets.androidplatform.net'
  );
}

async function postFtSignal(toPeerId: string, fromPeerId: string, signal: SignalMessage): Promise<boolean> {
  if (!toPeerId || !fromPeerId || isOfflineAndroidApp()) return false;
  try {
    const res = await fetch('/api/facetime/signal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toPeerId, fromPeerId, signal }),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { delivered?: boolean };
    return Boolean(data?.delivered);
  } catch {
    return false;
  }
}

function waitForPeerOpen(peer: Peer, timeoutMs = 4500): Promise<boolean> {
  if (!peer || peer.destroyed) return Promise.resolve(false);
  if (peer.open) return Promise.resolve(true);
  if (peer.disconnected) {
    try {
      peer.reconnect();
    } catch {
      // ignore
    }
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      peer.off('open', onOpen);
      peer.off('close', onClose);
      resolve(ok);
    };
    const onOpen = () => finish(true);
    const onClose = () => finish(false);
    const timer = window.setTimeout(() => finish(Boolean(peer.open && !peer.destroyed)), timeoutMs);
    peer.on('open', onOpen);
    peer.on('close', onClose);
  });
}

const CODE_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';

function generateCode(len = 6): string {
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

function formatCode(raw: string): string {
  const clean = normalizeCode(raw);
  if (clean.length === 6) return `${clean.slice(0, 3)}-${clean.slice(3)}`;
  return clean;
}

function normalizeCode(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  try {
    if (trimmed.includes('facetime=')) {
      const url = trimmed.startsWith('http')
        ? new URL(trimmed)
        : new URL(trimmed.startsWith('?') ? `https://x.local/${trimmed}` : `https://x.local/?${trimmed}`);
      const param = url.searchParams.get('facetime');
      if (param) return param.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);
    }
  } catch {
    // fallback to plain normalization
  }
  return trimmed.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
}

function formatCallTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function isToday(ts: number): boolean {
  const d = new Date(ts);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function avatarColorFor(seed: string): string {
  const palette = [
    'from-emerald-500 to-green-700',
    'from-sky-500 to-blue-700',
    'from-indigo-500 to-violet-700',
    'from-amber-500 to-orange-700',
    'from-rose-500 to-pink-700',
    'from-teal-500 to-cyan-700',
  ];
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return palette[hash % palette.length];
}

function loadHistory(): CallHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 40) : [];
  } catch {
    return [];
  }
}

function saveHistory(list: CallHistoryEntry[]) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 40)));
  } catch {
    // ignore storage quota errors
  }
}

function loadOrCreatePersonalCode(): string {
  try {
    const existing = localStorage.getItem(PERSONAL_ID_KEY);
    if (existing && /^[a-z0-9]{6}$/.test(existing)) return existing;
    const created = generateCode(6);
    localStorage.setItem(PERSONAL_ID_KEY, created);
    return created;
  } catch {
    return generateCode(6);
  }
}

function loadDisplayName(fallback: string): string {
  try {
    const saved = localStorage.getItem(NAME_KEY);
    if (saved && saved.trim()) return saved.trim().slice(0, 32);
  } catch {
    // ignore
  }
  return (fallback || 'macworld').slice(0, 32);
}

// Gentle Web Audio FaceTime-style ringtone synthesizer
function createRingtonePlayer() {
  let ctx: AudioContext | null = null;
  let timer: number | null = null;

  const playChime = (direction: 'incoming' | 'outgoing') => {
    try {
      if (!ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        ctx = new AudioCtx();
      }
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      const now = ctx.currentTime;
      const freqs = direction === 'incoming' ? [523.25, 659.25, 783.99, 1046.5] : [440, 523.25];
      freqs.forEach((freq, idx) => {
        if (!ctx) return;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.14);
        gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(direction === 'incoming' ? 0.08 : 0.035, now + idx * 0.14 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.55);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.14);
        osc.stop(now + idx * 0.14 + 0.6);
      });
    } catch {
      // autoplay blocked or audio unavailable
    }
  };

  return {
    start(direction: 'incoming' | 'outgoing') {
      this.stop();
      playChime(direction);
      timer = window.setInterval(() => playChime(direction), direction === 'incoming' ? 2400 : 2800);
    },
    stop() {
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    },
    dispose() {
      this.stop();
      if (ctx) {
        void ctx.close().catch(() => undefined);
        ctx = null;
      }
    },
  };
}

// Persistent audio sink rendered once per remote participant (never unmounts on layout/grid changes)
const RemoteAudioSink: React.FC<{
  peerId: string;
  stream: MediaStream | null;
  streamRev?: number;
  speakerMuted: boolean;
  onRegisterEl: (peerId: string, el: HTMLAudioElement | null) => void;
  onBlockedChange: (peerId: string, blocked: boolean) => void;
}> = ({ peerId, stream, streamRev = 0, speakerMuted, onRegisterEl, onBlockedChange }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const trackKeyRef = useRef<string>('');

  useEffect(() => {
    const el = audioRef.current;
    onRegisterEl(peerId, el);
    return () => {
      onRegisterEl(peerId, null);
      onBlockedChange(peerId, false);
    };
  }, [peerId, onRegisterEl, onBlockedChange]);

  useEffect(() => {
    const audioEl = audioRef.current;
    if (!audioEl) return;

    const liveAudioTracks = stream
      ? stream.getAudioTracks().filter((t) => t.readyState === 'live')
      : [];

    if (liveAudioTracks.length === 0) {
      audioEl.srcObject = null;
      audioStreamRef.current = null;
      trackKeyRef.current = '';
      onBlockedChange(peerId, false);
      return;
    }

    // Only rebuild the audio MediaStream when the actual audio track IDs change
    // so late video arrivals never interrupt or silence ongoing audio playback
    const nextKey = liveAudioTracks
      .map((t) => t.id)
      .sort()
      .join(',');

    if (trackKeyRef.current !== nextKey || audioEl.srcObject !== audioStreamRef.current) {
      trackKeyRef.current = nextKey;
      const nextAudioStream = new MediaStream(liveAudioTracks);
      audioStreamRef.current = nextAudioStream;
      audioEl.srcObject = nextAudioStream;
    }

    audioEl.muted = speakerMuted;
    audioEl.volume = 1;

    const tryPlay = () => {
      const el = audioRef.current;
      if (!el || !el.srcObject) return;
      el.muted = speakerMuted;
      el.volume = 1;
      const p = el.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          onBlockedChange(peerId, false);
        }).catch(() => {
          if (!speakerMuted) {
            onBlockedChange(peerId, true);
          }
        });
      }
    };

    tryPlay();

    // Re-trigger playback the moment real RTP audio packets start arriving (unmute)
    const onTrackUnmute = () => tryPlay();
    liveAudioTracks.forEach((t) => t.addEventListener('unmute', onTrackUnmute));

    return () => {
      liveAudioTracks.forEach((t) => t.removeEventListener('unmute', onTrackUnmute));
    };
  }, [peerId, stream, streamRev, speakerMuted, onBlockedChange]);

  return (
    <audio
      ref={audioRef}
      autoPlay
      playsInline
      muted={speakerMuted}
      className="fixed bottom-0 right-0 w-px h-px opacity-0 pointer-events-none"
    />
  );
};

const VideoTile: React.FC<{
  stream: MediaStream | null;
  streamRev?: number;
  name: string;
  muted?: boolean;
  local?: boolean;
  videoOff?: boolean;
  screenSharing?: boolean;
  speaking?: boolean;
  compact?: boolean;
  mirror?: boolean;
  receiveOnly?: boolean;
  connecting?: boolean;
  role?: RoomRole;
  handRaised?: boolean;
  onClick?: () => void;
}> = ({
  stream,
  streamRev = 0,
  name,
  muted = false,
  local = false,
  videoOff = false,
  screenSharing = false,
  speaking = false,
  compact = false,
  mirror = false,
  receiveOnly = false,
  connecting = false,
  role,
  handRaised = false,
  onClick,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoStreamRef = useRef<MediaStream | null>(null);
  const videoTrackKeyRef = useRef<string>('');
  const [hasLiveVideoTrack, setHasLiveVideoTrack] = useState(false);

  // Track video track availability reactively and build a dedicated video-only stream
  // so audio track churn never interrupts video decoding and late video tracks play immediately.
  useEffect(() => {
    const el = videoRef.current;
    if (!stream) {
      setHasLiveVideoTrack(false);
      videoStreamRef.current = null;
      videoTrackKeyRef.current = '';
      if (el) el.srcObject = null;
      return;
    }

    const tryPlay = () => {
      const vEl = videoRef.current;
      if (!vEl || !vEl.srcObject) return;
      vEl.muted = true;
      vEl.defaultMuted = true;
      vEl.playsInline = true;
      vEl.setAttribute('playsinline', '');
      vEl.setAttribute('webkit-playsinline', '');
      const p = vEl.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => undefined);
      }
    };

    const syncVideoStream = () => {
      const liveVideoTracks = stream.getVideoTracks().filter((t) => t.readyState === 'live');
      const hasLive = liveVideoTracks.length > 0;
      setHasLiveVideoTrack(hasLive);

      const vEl = videoRef.current;
      if (!vEl) return;

      if (!hasLive) {
        vEl.srcObject = null;
        videoStreamRef.current = null;
        videoTrackKeyRef.current = '';
        return;
      }

      const nextKey = liveVideoTracks
        .map((t) => t.id)
        .sort()
        .join(',');

      if (videoTrackKeyRef.current !== nextKey || vEl.srcObject !== videoStreamRef.current) {
        videoTrackKeyRef.current = nextKey;
        const dedicated = new MediaStream(liveVideoTracks);
        videoStreamRef.current = dedicated;
        vEl.srcObject = dedicated;
      }
      tryPlay();
    };

    const attachedTracks = new Set<MediaStreamTrack>();
    const onTrackUnmute = () => {
      syncVideoStream();
      tryPlay();
    };
    const bindTrackListeners = () => {
      stream.getVideoTracks().forEach((t) => {
        if (!attachedTracks.has(t)) {
          attachedTracks.add(t);
          t.addEventListener('mute', syncVideoStream);
          t.addEventListener('unmute', onTrackUnmute);
          t.addEventListener('ended', syncVideoStream);
        }
      });
    };

    const onStreamChange = () => {
      bindTrackListeners();
      syncVideoStream();
    };

    bindTrackListeners();
    syncVideoStream();
    stream.addEventListener('addtrack', onStreamChange);
    stream.addEventListener('removetrack', onStreamChange);
    if (el) {
      el.addEventListener('loadedmetadata', tryPlay);
      el.addEventListener('canplay', tryPlay);
    }

    return () => {
      stream.removeEventListener('addtrack', onStreamChange);
      stream.removeEventListener('removetrack', onStreamChange);
      if (el) {
        el.removeEventListener('loadedmetadata', tryPlay);
        el.removeEventListener('canplay', tryPlay);
      }
      attachedTracks.forEach((t) => {
        t.removeEventListener('mute', syncVideoStream);
        t.removeEventListener('unmute', onTrackUnmute);
        t.removeEventListener('ended', syncVideoStream);
      });
    };
  }, [stream, streamRev]);

  const showVideo = Boolean(stream && hasLiveVideoTrack && !videoOff);

  // Re-trigger play whenever visibility toggles back on (e.g. remote camera un-muted or switched)
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !showVideo || !el.srcObject) return;
    el.muted = true;
    el.defaultMuted = true;
    el.playsInline = true;
    const p = el.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => undefined);
    }
  }, [showVideo, stream, streamRev]);

  return (
    <div
      onClick={onClick}
      className={`relative overflow-hidden bg-[#141416] flex items-center justify-center transition-all duration-200 ${
        compact ? 'rounded-xl' : 'rounded-2xl'
      } ${speaking ? 'ring-2 ring-[#30d158] shadow-[0_0_24px_rgba(48,209,88,0.28)]' : 'ring-1 ring-white/10'} ${
        onClick ? 'cursor-pointer' : ''
      } w-full h-full`}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={`w-full h-full ${screenSharing ? 'object-contain bg-black' : 'object-cover'} ${
          mirror && !screenSharing ? 'scale-x-[-1]' : ''
        } ${showVideo ? 'opacity-100' : 'opacity-0 pointer-events-none absolute inset-0'}`}
      />

      {!showVideo && (
        <div className="relative z-10 flex flex-col items-center justify-center gap-2.5 p-4 select-none">
          <div
            className={`${
              compact ? 'w-11 h-11 text-[14px]' : 'w-20 h-20 text-[26px]'
            } rounded-full bg-gradient-to-br ${avatarColorFor(name)} flex items-center justify-center font-semibold text-white shadow-lg ring-1 ring-white/20 ${
              connecting ? 'animate-pulse' : ''
            }`}
          >
            {getInitials(name)}
          </div>
          {!compact && (
            <div className="text-center">
              <div className="text-[13px] font-medium text-white/85">
                {receiveOnly ? `${name} (Viewer)` : name}
              </div>
              {connecting && (
                <div className="text-[11px] text-white/50 mt-0.5">Connecting video…</div>
              )}
            </div>
          )}
        </div>
      )}

      {handRaised && (
        <div className="absolute top-2.5 left-2.5 z-20 flex items-center gap-1 px-2 py-1 rounded-full bg-[#ffd60a]/90 text-black text-[10.5px] font-semibold shadow-md">
          <Hand className="w-3 h-3" />
          {!compact && <span>Raised Hand</span>}
        </div>
      )}

      {/* Subtle bottom nameplate */}
      {!compact ? (
        <div className="pointer-events-none absolute left-3 bottom-3 z-10 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/55 backdrop-blur-md border border-white/10 text-[12px] font-medium text-white shadow-sm">
          <span className="truncate max-w-[180px]">{local ? `${name} (You)` : name}</span>
          {role === 'host' && (
            <span className="text-[9.5px] uppercase tracking-wider px-1 py-0.5 rounded bg-[#30d158]/25 text-[#30d158] font-semibold">
              Host
            </span>
          )}
          {muted && <MicOff className="w-3.5 h-3.5 text-[#ff453a] shrink-0" />}
          {screenSharing && <MonitorUp className="w-3.5 h-3.5 text-[#30d158] shrink-0" />}
        </div>
      ) : (
        <div className="pointer-events-none absolute left-1.5 right-1.5 bottom-1.5 z-10 flex items-center justify-between gap-1">
          <span className="px-1.5 py-0.5 rounded bg-black/60 text-[10px] font-medium text-white/90 truncate max-w-[110px]">
            {local ? 'You' : name}
          </span>
          {muted && (
            <span className="p-0.5 rounded bg-black/65 shrink-0">
              <MicOff className="w-3 h-3 text-[#ff453a]" />
            </span>
          )}
        </div>
      )}
    </div>
  );
};

export const FaceTimeApp: React.FC<FaceTimeAppProps> = ({
  initialRoomCode,
  initialRoomSeq,
  defaultName = 'macworld',
  onShowToast,
}) => {
  const [displayName, setDisplayName] = useState<string>(() => loadDisplayName(defaultName));
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(displayName);
  const [personalCode, setPersonalCode] = useState<string>(() => loadOrCreatePersonalCode());
  const [history, setHistory] = useState<CallHistoryEntry[]>(() => loadHistory());

  const [mode, setMode] = useState<CallMode>('lobby');
  const [activeCode, setActiveCode] = useState<string>('');
  const [activeCallType, setActiveCallType] = useState<'video' | 'audio'>('video');
  const [statusText, setStatusText] = useState<string>('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);

  const [personalOnline, setPersonalOnline] = useState(false);
  const [incomingRing, setIncomingRing] = useState<IncomingRing | null>(null);
  const [outgoingTarget, setOutgoingTarget] = useState<{ code: string; name: string } | null>(null);

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [isLocalSpeaking, setIsLocalSpeaking] = useState(false);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [activeDeviceIdx, setActiveDeviceIdx] = useState(0);

  const [remotes, setRemotes] = useState<RemoteParticipant[]>([]);
  const [layoutMode, setLayoutMode] = useState<'grid' | 'spotlight'>('spotlight');
  const [focusedPeerId, setFocusedPeerId] = useState<string | null>(null);
  const [callSeconds, setCallSeconds] = useState(0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Speaker & autoplay unlock state
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [blockedAudioPeers, setBlockedAudioPeers] = useState<Record<string, boolean>>({});

  // Large Event / Stage Broadcast Mode (supports thousands of audience viewers via P2P relay tree)
  const [eventMode, setEventMode] = useState(false);
  const [myRole, setMyRole] = useState<RoomRole>('host');
  const [handRaised, setHandRaised] = useState(false);
  const [totalParticipants, setTotalParticipants] = useState(1);
  const [audienceList, setAudienceList] = useState<AudienceEntry[]>([]);
  const [showParticipantsPanel, setShowParticipantsPanel] = useState(false);

  // Sidebar new call / join popover
  const [showNewCallPanel, setShowNewCallPanel] = useState(false);
  const [joinInput, setJoinInput] = useState('');
  const [isHost, setIsHost] = useState(false);

  // Refs for clean async PeerJS callbacks
  const personalPeerRef = useRef<Peer | null>(null);
  const callPeerRef = useRef<Peer | null>(null);
  const dataConnsRef = useRef<Map<string, DataConnection>>(new Map());
  const mediaConnsRef = useRef<Map<string, MediaConnection>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const remoteAudioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const peerMetasRef = useRef<Map<string, PeerMeta>>(new Map());
  const fallbackCallTimersRef = useRef<Map<string, number>>(new Map());
  const disconnectTimersRef = useRef<Map<string, number>>(new Map());
  const statsThrottleRef = useRef<number | null>(null);

  // Tree-relay state for scalable Event Mode (fanout = RELAY_FANOUT per node)
  const treeParentRef = useRef<Map<string, string>>(new Map()); // host tracks child -> parent
  const treeChildrenRef = useRef<Map<string, Set<string>>>(new Map()); // host tracks parent -> children
  const myRelayParentRef = useRef<string | null>(null);
  const myRelayChildrenRef = useRef<Set<string>>(new Set());
  const relayBroadcastStreamRef = useRef<MediaStream | null>(null);

  const directTimeoutRef = useRef<number | null>(null);
  const incomingConnRef = useRef<DataConnection | null>(null);
  const outgoingConnRef = useRef<DataConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const displayNameRef = useRef(displayName);
  const isVideoOffRef = useRef(isVideoOff);
  const isMutedRef = useRef(isMuted);
  const isScreenSharingRef = useRef(isScreenSharing);
  const modeRef = useRef<CallMode>(mode);
  const isHostRef = useRef(false);
  const eventModeRef = useRef(false);
  const myRoleRef = useRef<RoomRole>('host');
  const handRaisedRef = useRef(false);
  const callStartTimeRef = useRef<number | null>(null);
  const activeCodeRef = useRef('');
  const activeCallTypeRef = useRef<'video' | 'audio'>('video');
  const totalParticipantsRef = useRef(1);
  const cleanupCallSessionRef = useRef<(logCall?: boolean) => void>(() => undefined);
  const ringtoneRef = useRef<ReturnType<typeof createRingtonePlayer> | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const handledInitialSeqRef = useRef<number | string | null>(null);
  const remotesRef = useRef<RemoteParticipant[]>([]);
  const cameraInitPromiseRef = useRef<Promise<MediaStream | null> | null>(null);
  const cameraInitAudioOnlyRef = useRef<boolean>(false);
  const cameraUnavailableRef = useRef<boolean>(false);
  const wasVideoOffBeforeShareRef = useRef<boolean>(false);
  const callHistoryMetaRef = useRef<{ label: string; code: string; kind: CallHistoryEntry['kind']; isDirect?: boolean } | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const stalledAttemptTimerRef = useRef<number | null>(null);
  const joinAttemptRef = useRef(0);
  const sessionTokenRef = useRef(0);
  const callSseRef = useRef<EventSource | null>(null);
  const incomingRingRef = useRef<IncomingRing | null>(null);
  const outgoingRingCodeRef = useRef<string>('');
  const outgoingTargetInfoRef = useRef<{ code: string; callType: 'video' | 'audio' } | null>(null);
  const outgoingSseDeliveredRef = useRef(false);
  const callCreatedAtRef = useRef<WeakMap<MediaConnection, number>>(new WeakMap());
  const joinedPeersAckedRef = useRef<Set<string>>(new Set());
  const lastOfferReqAtRef = useRef<Map<string, number>>(new Map());
  const attachMediaRef = useRef<((call: MediaConnection) => void) | null>(null);
  const callRemotePeerRef = useRef<((peer: Peer, remoteId: string, force?: boolean) => void) | null>(null);
  const handleRoomSignalRef = useRef<((peer: Peer, remoteId: string, msg: SignalMessage, actAsHost: boolean) => void) | null>(null);
  const syncLocalMetaRef = useRef<(() => void) | null>(null);
  const scheduleStatsBroadcastRef = useRef<(() => void) | null>(null);

  displayNameRef.current = displayName;
  isVideoOffRef.current = isVideoOff;
  isMutedRef.current = isMuted;
  isScreenSharingRef.current = isScreenSharing;
  modeRef.current = mode;
  isHostRef.current = isHost;
  eventModeRef.current = eventMode;
  myRoleRef.current = myRole;
  handRaisedRef.current = handRaised;
  incomingRingRef.current = incomingRing;
  activeCodeRef.current = activeCode;
  activeCallTypeRef.current = activeCallType;
  totalParticipantsRef.current = totalParticipants;
  remotesRef.current = remotes;

  const toast = useCallback(
    (msg: string) => {
      onShowToast?.(msg);
    },
    [onShowToast]
  );

  const copyText = useCallback(
    async (text: string, key: string, msg: string) => {
      try {
        await navigator.clipboard.writeText(text);
        setCopiedKey(key);
        toast(msg);
        window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1800);
      } catch {
        toast('Unable to copy automatically');
      }
    },
    [toast]
  );

  const pushHistory = useCallback((entry: Omit<CallHistoryEntry, 'id'>) => {
    setHistory((prev) => {
      const next: CallHistoryEntry[] = [
        { ...entry, id: `ft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
        ...prev,
      ].slice(0, 40);
      saveHistory(next);
      return next;
    });
  }, []);

  const removeHistoryEntry = useCallback((id: string) => {
    setHistory((prev) => {
      const next = prev.filter((e) => e.id !== id);
      saveHistory(next);
      return next;
    });
  }, []);

  const getLocalMeta = useCallback((): PeerMeta => {
    const stream = localStreamRef.current;
    const isViewer = myRoleRef.current === 'viewer';
    const hasTracks = !isViewer && Boolean(stream && stream.getTracks().length > 0);
    return {
      name: displayNameRef.current,
      videoOff: !hasTracks || isVideoOffRef.current,
      muted: !hasTracks || isMutedRef.current,
      screenSharing: isScreenSharingRef.current,
      receiveOnly: !hasTracks,
      role: myRoleRef.current,
      handRaised: handRaisedRef.current,
    };
  }, []);

  const registerAudioEl = useCallback((peerId: string, el: HTMLAudioElement | null) => {
    if (el) remoteAudioElsRef.current.set(peerId, el);
    else remoteAudioElsRef.current.delete(peerId);
  }, []);

  const handleAudioBlockedChange = useCallback((peerId: string, blocked: boolean) => {
    setBlockedAudioPeers((prev) => {
      if (Boolean(prev[peerId]) === blocked) return prev;
      const next = { ...prev };
      if (blocked) next[peerId] = true;
      else delete next[peerId];
      return next;
    });
  }, []);

  const unlockAllRemoteAudio = useCallback(() => {
    setSpeakerMuted(false);
    remoteAudioElsRef.current.forEach((el, peerId) => {
      if (!el.srcObject) return;
      el.muted = false;
      el.volume = 1;
      const p = el.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          handleAudioBlockedChange(peerId, false);
        }).catch(() => undefined);
      }
    });
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume().catch(() => undefined);
    }
  }, [handleAudioBlockedChange]);

  const anyAudioBlocked = useMemo(
    () => !speakerMuted && Object.keys(blockedAudioPeers).length > 0,
    [blockedAudioPeers, speakerMuted]
  );

  // Keep retrying blocked remote <audio> on every user click/key until all play cleanly
  useEffect(() => {
    if (!anyAudioBlocked) return;
    const onGesture = () => {
      unlockAllRemoteAudio();
    };
    window.addEventListener('pointerdown', onGesture);
    window.addEventListener('keydown', onGesture);
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [anyAudioBlocked, unlockAllRemoteAudio]);

  const refreshVideoDevices = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const list = await navigator.mediaDevices.enumerateDevices();
      setVideoDevices(list.filter((d) => d.kind === 'videoinput'));
    } catch {
      // ignore
    }
  }, []);

  const acquireCamera = useCallback(
    async (opts?: { audioOnly?: boolean; deviceId?: string }): Promise<MediaStream | null> => {
      if (!navigator.mediaDevices?.getUserMedia) {
        cameraUnavailableRef.current = true;
        setMediaNotice('Camera & microphone are unavailable in this browser.');
        return null;
      }
      const wantAudioOnly = Boolean(opts?.audioOnly);
      // Deduplicate concurrent initial camera requests of matching mode so rapid clicks don't break getUserMedia
      if (!opts?.deviceId && cameraInitPromiseRef.current && cameraInitAudioOnlyRef.current === wantAudioOnly) {
        return cameraInitPromiseRef.current;
      }
      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      };
      const run = async (): Promise<MediaStream | null> => {
        try {
          const constraints: MediaStreamConstraints = wantAudioOnly
            ? { audio: audioConstraints, video: false }
            : {
                audio: audioConstraints,
                video: opts?.deviceId
                  ? { deviceId: { exact: opts.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
                  : { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
              };
          const stream = await navigator.mediaDevices.getUserMedia(constraints);
          if (!wantAudioOnly) cameraUnavailableRef.current = false;
          setMediaNotice(null);
          await refreshVideoDevices();
          return stream;
        } catch {
          if (!wantAudioOnly) {
            cameraUnavailableRef.current = true;
            try {
              const audioOnlyStream = await navigator.mediaDevices.getUserMedia({
                audio: audioConstraints,
                video: false,
              });
              setMediaNotice('Camera unavailable — joined with microphone only.');
              setIsVideoOff(true);
              return audioOnlyStream;
            } catch {
              setMediaNotice('Camera & microphone blocked — joining in viewer mode.');
              setIsVideoOff(true);
              setIsMuted(true);
              return null;
            }
          }
          setMediaNotice('Microphone blocked — joining in viewer mode.');
          setIsMuted(true);
          return null;
        }
      };

      const p = run();
      if (!opts?.deviceId) {
        cameraInitAudioOnlyRef.current = wantAudioOnly;
        cameraInitPromiseRef.current = p;
        p.finally(() => {
          if (cameraInitPromiseRef.current === p) {
            cameraInitPromiseRef.current = null;
          }
        });
      }
      return p;
    },
    [refreshVideoDevices]
  );

  const stopStream = (stream: MediaStream | null) => {
    stream?.getTracks().forEach((t) => t.stop());
  };

  // Helper: sync a freshly acquired local stream to any already-connected peers
  const syncNewLocalStreamToPeers = useCallback((stream: MediaStream) => {
    const peer = callPeerRef.current;
    if (!peer || peer.destroyed || !peer.id) return;
    if (myRoleRef.current === 'viewer') return; // viewers do not broadcast upstream
    syncLocalMetaRef.current?.();
    const peerIds = new Set<string>([
      ...Array.from(dataConnsRef.current.keys()),
      ...remotesRef.current.map((r) => r.peerId),
    ]);
    peerIds.forEach((remoteId) => {
      if (!remoteId || remoteId === peer.id) return;
      const meta = peerMetasRef.current.get(remoteId);
      if (isHostRef.current && eventModeRef.current && meta?.role === 'viewer') {
        // Host pushes stream only to direct tree children
        if (!myRelayChildrenRef.current.has(remoteId)) return;
      }
      const mc = mediaConnsRef.current.get(remoteId);
      const pc = mc?.peerConnection;
      if (pc && pc.connectionState !== 'closed' && pc.connectionState !== 'failed') {
        const senders = pc.getSenders();
        const transceivers = pc.getTransceivers ? pc.getTransceivers() : [];
        let needsRenegotiate = false;
        const replaceTasks: Array<Promise<void>> = [];
        stream.getTracks().forEach((track) => {
          const matchingTransceiver = transceivers.find(
            (t) => t.receiver.track?.kind === track.kind || t.sender.track?.kind === track.kind
          );
          const existingSender =
            senders.find((s) => s.track?.kind === track.kind) || matchingTransceiver?.sender;
          if (existingSender) {
            if (matchingTransceiver && (matchingTransceiver.direction === 'recvonly' || matchingTransceiver.direction === 'inactive')) {
              needsRenegotiate = true;
            }
            if (!existingSender.track) {
              // Replacing null track on an already-negotiated transceiver may not signal a new m-line on all WebViews
              needsRenegotiate = true;
            }
            replaceTasks.push(
              existingSender.replaceTrack(track).catch(() => {
                needsRenegotiate = true;
              })
            );
          } else {
            needsRenegotiate = true;
          }
        });
        if (needsRenegotiate) {
          callRemotePeerRef.current?.(peer, remoteId, true);
        } else if (replaceTasks.length > 0) {
          void Promise.all(replaceTasks).then(() => {
            if (needsRenegotiate && callPeerRef.current === peer && !peer.destroyed) {
              callRemotePeerRef.current?.(peer, remoteId, true);
            }
          });
        }
      } else {
        callRemotePeerRef.current?.(peer, remoteId, true);
      }
    });
  }, []);

  // Start self camera preview on mount (lobby mirror just like macOS FaceTime)
  useEffect(() => {
    let cancelled = false;
    ringtoneRef.current = createRingtonePlayer();

    void (async () => {
      const stream = await acquireCamera();
      if (cancelled) {
        stopStream(stream);
        return;
      }
      if (stream) {
        cameraStreamRef.current = stream;
        localStreamRef.current = stream;
        setCameraStream(stream);
        setLocalStream(stream);
        const videoOff = stream.getVideoTracks().length === 0;
        const audioOff = stream.getAudioTracks().length === 0;
        setIsVideoOff(videoOff);
        setIsMuted(audioOff);
        isVideoOffRef.current = videoOff;
        isMutedRef.current = audioOff;
        // If user already entered a room while camera prompt was open, push tracks live immediately
        syncNewLocalStreamToPeers(stream);
      }
    })();

    return () => {
      cancelled = true;
      ringtoneRef.current?.dispose();
      ringtoneRef.current = null;
      stopStream(screenStreamRef.current);
      stopStream(cameraStreamRef.current);
      stopStream(localStreamRef.current);
      screenStreamRef.current = null;
      cameraStreamRef.current = null;
      localStreamRef.current = null;
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => undefined);
        audioCtxRef.current = null;
      }
    };
  }, [acquireCamera, syncNewLocalStreamToPeers]);

  // Zero-interference speaking indicators:
  // - REMOTE peers use RTCRtpReceiver.getSynchronizationSources() (NEVER touches or clones remote audio!)
  // - LOCAL mic uses AnalyserNode on local mic track only
  useEffect(() => {
    if (mode !== 'room') {
      setIsLocalSpeaking(false);
      return;
    }

    let localAnalyser: AnalyserNode | null = null;
    let localSource: MediaStreamAudioSourceNode | null = null;
    let localData: Uint8Array<ArrayBuffer> | null = null;
    let ctx: AudioContext | null = null;

    const liveLocalAudio =
      !isMuted && myRole !== 'viewer'
        ? localStream?.getAudioTracks().find((t) => t.readyState === 'live')
        : null;

    if (liveLocalAudio) {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
            audioCtxRef.current = new AudioCtx();
          }
          ctx = audioCtxRef.current;
          if (ctx.state === 'suspended') {
            void ctx.resume().catch(() => undefined);
          }
          localSource = ctx.createMediaStreamSource(new MediaStream([liveLocalAudio]));
          localAnalyser = ctx.createAnalyser();
          localAnalyser.fftSize = 256;
          localAnalyser.smoothingTimeConstant = 0.65;
          localSource.connect(localAnalyser);
          localData = new Uint8Array(localAnalyser.frequencyBinCount) as Uint8Array<ArrayBuffer>;
        }
      } catch {
        localAnalyser = null;
      }
    } else {
      setIsLocalSpeaking(false);
    }

    const interval = window.setInterval(() => {
      // Local mic level
      if (localAnalyser && localData && ctx && ctx.state === 'running') {
        localAnalyser.getByteFrequencyData(localData);
        let sum = 0;
        for (let i = 0; i < localData.length; i += 1) sum += localData[i];
        setIsLocalSpeaking(sum / localData.length > 16);
      }

      // Remote peer levels via pure WebRTC RTP receiver stats (never clones/mutes audio!)
      const speakingMap = new Map<string, boolean>();
      mediaConnsRef.current.forEach((mc, peerId) => {
        const pc = mc.peerConnection;
        if (!pc) return;
        try {
          const audioReceiver = pc.getReceivers().find((r) => r.track?.kind === 'audio');
          if (audioReceiver && typeof audioReceiver.getSynchronizationSources === 'function') {
            const sources = audioReceiver.getSynchronizationSources();
            if (sources && sources.length > 0) {
              const lvl = sources[0].audioLevel ?? 0;
              speakingMap.set(peerId, lvl > 0.035);
            }
          }
        } catch {
          // ignore unsupported browser
        }
      });

      setRemotes((prev) => {
        let changed = false;
        const next = prev.map((r) => {
          const sp = !r.muted && Boolean(speakingMap.get(r.peerId));
          if (sp !== r.speaking) {
            changed = true;
            return { ...r, speaking: sp };
          }
          return r;
        });
        return changed ? next : prev;
      });
    }, 220);

    return () => {
      window.clearInterval(interval);
      try {
        localSource?.disconnect();
        localAnalyser?.disconnect();
      } catch {
        // ignore
      }
    };
  }, [mode, localStream, isMuted, myRole]);

  // Call duration timer
  useEffect(() => {
    if (mode !== 'room' || remotes.length === 0) {
      if (mode !== 'room') {
        callStartTimeRef.current = null;
        setCallSeconds(0);
      }
      return;
    }
    if (!callStartTimeRef.current) {
      callStartTimeRef.current = Date.now();
    }
    const timer = window.setInterval(() => {
      if (callStartTimeRef.current) {
        setCallSeconds(Math.floor((Date.now() - callStartTimeRef.current) / 1000));
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [mode, remotes.length]);

  const sendSignalToPeer = useCallback((remoteId: string, msg: SignalMessage) => {
    const dc = dataConnsRef.current.get(remoteId);
    if (dc?.open) {
      try {
        dc.send(msg);
      } catch {
        // ignore send errors
      }
    }
    const myId = callPeerRef.current?.id;
    if (myId && remoteId && remoteId !== myId) {
      void postFtSignal(remoteId, myId, msg);
    }
  }, []);

  const broadcastSignal = useCallback((msg: SignalMessage, excludePeerId?: string) => {
    const myId = callPeerRef.current?.id;
    const targetIds = new Set<string>([
      ...Array.from(dataConnsRef.current.keys()),
      ...Array.from(peerMetasRef.current.keys()),
    ]);
    targetIds.forEach((peerId) => {
      if (!peerId || peerId === excludePeerId || peerId === myId) return;
      const conn = dataConnsRef.current.get(peerId);
      if (conn?.open) {
        try {
          conn.send(msg);
        } catch {
          // ignore send errors
        }
      }
      if (myId) {
        void postFtSignal(peerId, myId, msg);
      }
    });
  }, []);

  const syncLocalMetaToPeers = useCallback(() => {
    const peer = callPeerRef.current;
    if (!peer || !peer.id) return;
    broadcastSignal({ type: 'meta', peerId: peer.id, meta: getLocalMeta() });
  }, [broadcastSignal, getLocalMeta]);
  syncLocalMetaRef.current = syncLocalMetaToPeers;

  const isMediaConnectionAlive = (mc: MediaConnection | undefined): boolean => {
    if (!mc) return false;
    const pc = mc.peerConnection;
    if (!pc) return true; // negotiating
    const cs = pc.connectionState;
    const is = pc.iceConnectionState;
    if (cs === 'failed' || cs === 'closed') return false;
    if (is === 'failed' || is === 'closed') return false;
    return true;
  };

  const clearPeerTimers = (peerId: string) => {
    const ft = fallbackCallTimersRef.current.get(peerId);
    if (ft !== undefined) {
      window.clearTimeout(ft);
      fallbackCallTimersRef.current.delete(peerId);
    }
    const dt = disconnectTimersRef.current.get(peerId);
    if (dt !== undefined) {
      window.clearTimeout(dt);
      disconnectTimersRef.current.delete(peerId);
    }
  };

  // Host helper: broadcast compact throttled room stats (scales to thousands without sending full rosters)
  const scheduleStatsBroadcast = useCallback(() => {
    if (!isHostRef.current) return;
    if (statsThrottleRef.current !== null) return;
    statsThrottleRef.current = window.setTimeout(() => {
      statsThrottleRef.current = null;
      const count = 1 + dataConnsRef.current.size;
      setTotalParticipants(count);

      const raised: AudienceEntry[] = [];
      const stageIds: string[] = [];
      peerMetasRef.current.forEach((meta, pid) => {
        if (meta.role === 'speaker' || meta.role === 'host') stageIds.push(pid);
        if (meta.handRaised) {
          raised.push({ peerId: pid, name: meta.name, handRaised: true, role: meta.role || 'viewer' });
        }
      });
      const list: AudienceEntry[] = Array.from(peerMetasRef.current.entries())
        .slice(0, 120)
        .map(([pid, meta]) => ({
          peerId: pid,
          name: meta.name,
          handRaised: meta.handRaised,
          role: meta.role || 'speaker',
        }));
      setAudienceList(list);

      broadcastSignal({
        type: 'room-stats',
        totalCount: count,
        eventMode: eventModeRef.current,
        raisedHands: raised.slice(0, 50),
        stageIds,
      });
    }, 600);
  }, [broadcastSignal]);
  scheduleStatsBroadcastRef.current = scheduleStatsBroadcast;

  // Host helper: pick a healthy parent node in the 4-way P2P relay tree
  const findRelayParent = useCallback((hostId: string, childId: string): string => {
    const queue: string[] = [hostId];
    const visited = new Set<string>([childId]);
    while (queue.length > 0) {
      const candidate = queue.shift()!;
      if (visited.has(candidate)) continue;
      visited.add(candidate);
      if (candidate !== hostId && !dataConnsRef.current.get(candidate)?.open) continue;
      const children = treeChildrenRef.current.get(candidate) || new Set<string>();
      // Prune dead children
      children.forEach((c) => {
        if (!dataConnsRef.current.get(c)?.open) children.delete(c);
      });
      if (children.size < RELAY_FANOUT) {
        return candidate;
      }
      children.forEach((c) => queue.push(c));
    }
    return hostId;
  }, []);

  const attachTreeEdge = useCallback((parentId: string, childId: string) => {
    const prevParent = treeParentRef.current.get(childId);
    if (prevParent && prevParent !== parentId) {
      treeChildrenRef.current.get(prevParent)?.delete(childId);
    }
    treeParentRef.current.set(childId, parentId);
    let set = treeChildrenRef.current.get(parentId);
    if (!set) {
      set = new Set<string>();
      treeChildrenRef.current.set(parentId, set);
    }
    set.add(childId);
  }, []);

  const upsertRemote = useCallback((peerId: string, patch: Partial<RemoteParticipant>) => {
    setRemotes((prev) => {
      const idx = prev.findIndex((r) => r.peerId === peerId);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], ...patch };
        return next;
      }
      const meta = peerMetasRef.current.get(peerId);
      return [
        ...prev,
        {
          peerId,
          name: patch.name ?? meta?.name ?? 'Participant',
          stream: patch.stream ?? null,
          streamRev: patch.streamRev ?? 0,
          videoOff: patch.videoOff ?? meta?.videoOff ?? false,
          muted: patch.muted ?? meta?.muted ?? false,
          screenSharing: patch.screenSharing ?? meta?.screenSharing ?? false,
          speaking: false,
          receiveOnly: patch.receiveOnly ?? meta?.receiveOnly ?? false,
          role: patch.role ?? meta?.role ?? 'speaker',
          handRaised: patch.handRaised ?? meta?.handRaised ?? false,
          connectionState: patch.connectionState ?? 'connecting',
        },
      ];
    });
  }, []);

  const removeRemote = useCallback((peerId: string) => {
    clearPeerTimers(peerId);
    // Clean up relay tree references
    const parentId = treeParentRef.current.get(peerId);
    if (parentId) {
      treeChildrenRef.current.get(parentId)?.delete(peerId);
      treeParentRef.current.delete(peerId);
    }
    const orphaned = treeChildrenRef.current.get(peerId);
    treeChildrenRef.current.delete(peerId);
    myRelayChildrenRef.current.delete(peerId);

    const mc = mediaConnsRef.current.get(peerId);
    if (mc) {
      try {
        mc.close();
      } catch {
        // ignore
      }
      mediaConnsRef.current.delete(peerId);
    }
    const dc = dataConnsRef.current.get(peerId);
    if (dc) {
      try {
        dc.close();
      } catch {
        // ignore
      }
      dataConnsRef.current.delete(peerId);
    }
    remoteStreamsRef.current.delete(peerId);
    peerMetasRef.current.delete(peerId);
    handleAudioBlockedChange(peerId, false);
    setRemotes((prev) => prev.filter((r) => r.peerId !== peerId));
    setFocusedPeerId((cur) => (cur === peerId ? null : cur));

    // If host lost a relay parent node, re-parent its orphaned downstream viewers immediately
    if (isHostRef.current && callPeerRef.current?.id && orphaned && orphaned.size > 0) {
      const hostId = callPeerRef.current.id;
      orphaned.forEach((childId) => {
        const childConn = dataConnsRef.current.get(childId);
        if (childConn?.open) {
          const newParent = findRelayParent(hostId, childId);
          attachTreeEdge(newParent, childId);
          try {
            childConn.send({
              type: 'relay-parent',
              parentId: newParent,
              isEventMode: eventModeRef.current,
              role: peerMetasRef.current.get(childId)?.role || 'viewer',
              totalCount: 1 + dataConnsRef.current.size,
            } satisfies SignalMessage);
          } catch {
            // ignore
          }
        }
      });
    }

    if (isHostRef.current) {
      if (!eventModeRef.current) {
        broadcastSignal({ type: 'peer-left', peerId });
      }
      scheduleStatsBroadcastRef.current?.();
    } else if (myRelayParentRef.current === peerId) {
      // Lost our upstream relay parent — ask Host for a new healthy parent
      myRelayParentRef.current = null;
      const hostId = `${ROOM_PREFIX}${activeCodeRef.current}`;
      const hostDc = dataConnsRef.current.get(hostId);
      if (hostDc?.open && callPeerRef.current?.id) {
        try {
          hostDc.send({ type: 'request-parent', peerId: callPeerRef.current.id } satisfies SignalMessage);
        } catch {
          // ignore
        }
      }
    }
  }, [attachTreeEdge, findRelayParent, handleAudioBlockedChange]);

  const scheduleRemoveIfStillDead = useCallback(
    (peerId: string, token: number) => {
      const prevTimer = disconnectTimersRef.current.get(peerId);
      if (prevTimer !== undefined) window.clearTimeout(prevTimer);
      const timer = window.setTimeout(() => {
        disconnectTimersRef.current.delete(peerId);
        if (sessionTokenRef.current !== token) return;
        const dc = dataConnsRef.current.get(peerId);
        const mc = mediaConnsRef.current.get(peerId);
        const dcAlive = Boolean(dc?.open);
        const mcAlive = isMediaConnectionAlive(mc);
        if (!dcAlive && !mcAlive) {
          removeRemote(peerId);
        }
      }, 3500);
      disconnectTimersRef.current.set(peerId, timer);
    },
    [removeRemote]
  );

  const cleanupCallSession = useCallback(
    (logCall = true) => {
      sessionTokenRef.current += 1;
      joinAttemptRef.current = 0;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      if (stalledAttemptTimerRef.current !== null) {
        window.clearTimeout(stalledAttemptTimerRef.current);
        stalledAttemptTimerRef.current = null;
      }
      if (directTimeoutRef.current !== null) {
        window.clearTimeout(directTimeoutRef.current);
        directTimeoutRef.current = null;
      }
      if (statsThrottleRef.current !== null) {
        window.clearTimeout(statsThrottleRef.current);
        statsThrottleRef.current = null;
      }
      if (callSseRef.current) {
        try {
          callSseRef.current.close();
        } catch {
          // ignore
        }
        callSseRef.current = null;
      }
      fallbackCallTimersRef.current.forEach((t) => window.clearTimeout(t));
      fallbackCallTimersRef.current.clear();
      disconnectTimersRef.current.forEach((t) => window.clearTimeout(t));
      disconnectTimersRef.current.clear();
      joinedPeersAckedRef.current.clear();
      lastOfferReqAtRef.current.clear();
      treeParentRef.current.clear();
      treeChildrenRef.current.clear();
      myRelayChildrenRef.current.clear();
      myRelayParentRef.current = null;
      relayBroadcastStreamRef.current = null;

      ringtoneRef.current?.stop();
      if (logCall && modeRef.current === 'room' && activeCodeRef.current) {
        const dur = callStartTimeRef.current
          ? Math.floor((Date.now() - callStartTimeRef.current) / 1000)
          : undefined;
        const hMeta = callHistoryMetaRef.current;
        pushHistory({
          label: hMeta?.label || formatCode(activeCodeRef.current),
          code: hMeta?.code || activeCodeRef.current,
          kind: hMeta?.kind || (isHostRef.current ? 'link' : 'outgoing'),
          isDirect: hMeta?.isDirect,
          mediaType: activeCallTypeRef.current,
          timestamp: Date.now(),
          durationSec: dur,
          participantCount: Math.max(remotesRef.current.length + 1, totalParticipantsRef.current),
        });
      }
      callHistoryMetaRef.current = null;

      broadcastSignal({ type: 'hangup', peerId: callPeerRef.current?.id || '' });

      // Stop screen share if active and restore camera preview
      if (screenStreamRef.current) {
        stopStream(screenStreamRef.current);
        screenStreamRef.current = null;
        setIsScreenSharing(false);
        isScreenSharingRef.current = false;
        if (cameraStreamRef.current) {
          localStreamRef.current = cameraStreamRef.current;
          setLocalStream(cameraStreamRef.current);
          const restoreOff = wasVideoOffBeforeShareRef.current || !cameraStreamRef.current.getVideoTracks().some((t) => t.readyState === 'live');
          cameraStreamRef.current.getVideoTracks().forEach((t) => {
            t.enabled = !restoreOff;
          });
          setIsVideoOff(restoreOff);
          isVideoOffRef.current = restoreOff;
        } else {
          localStreamRef.current = null;
          setLocalStream(null);
          setIsVideoOff(true);
          isVideoOffRef.current = true;
        }
      }

      mediaConnsRef.current.forEach((mc) => {
        try {
          mc.close();
        } catch {
          // ignore
        }
      });
      mediaConnsRef.current.clear();

      dataConnsRef.current.forEach((dc) => {
        try {
          dc.close();
        } catch {
          // ignore
        }
      });
      dataConnsRef.current.clear();
      remoteStreamsRef.current.clear();
      peerMetasRef.current.clear();
      setBlockedAudioPeers({});

      if (outgoingConnRef.current || outgoingRingCodeRef.current) {
        const outConn = outgoingConnRef.current;
        const outInfo = outgoingTargetInfoRef.current;
        const outRingCode = outgoingRingCodeRef.current;
        const p = personalPeerRef.current;
        outgoingConnRef.current = null;
        outgoingRingCodeRef.current = '';
        outgoingTargetInfoRef.current = null;
        outgoingSseDeliveredRef.current = false;
        if (outInfo && p?.id) {
          void postFtSignal(`${DIRECT_PREFIX}${outInfo.code}`, p.id, {
            type: 'ring-cancel',
            code: outRingCode,
          });
        }
        if (outConn) {
          try {
            if (outConn.open) {
              outConn.send({ type: 'ring-cancel', code: outRingCode } satisfies SignalMessage);
              window.setTimeout(() => {
                try {
                  outConn.close();
                } catch {
                  // ignore
                }
              }, 200);
            } else {
              outConn.close();
            }
          } catch {
            // ignore
          }
        }
      }

      if (incomingConnRef.current) {
        const inConn = incomingConnRef.current;
        incomingConnRef.current = null;
        try {
          if (inConn.open) {
            inConn.send({ type: 'ring-decline', code: incomingRingRef.current?.code } satisfies SignalMessage);
            window.setTimeout(() => {
              try {
                inConn.close();
              } catch {
                // ignore
              }
            }, 200);
          } else {
            inConn.close();
          }
        } catch {
          // ignore
        }
      }
      incomingRingRef.current = null;
      setIncomingRing(null);

      if (callPeerRef.current) {
        try {
          callPeerRef.current.destroy();
        } catch {
          // ignore
        }
        callPeerRef.current = null;
      }

      callStartTimeRef.current = null;
      setCallSeconds(0);
      setRemotes([]);
      setAudienceList([]);
      setTotalParticipants(1);
      totalParticipantsRef.current = 1;
      setEventMode(false);
      eventModeRef.current = false;
      setMyRole('host');
      myRoleRef.current = 'host';
      setHandRaised(false);
      handRaisedRef.current = false;
      setShowParticipantsPanel(false);
      setFocusedPeerId(null);
      setActiveCode('');
      activeCodeRef.current = '';
      setIsHost(false);
      isHostRef.current = false;
      setOutgoingTarget(null);
      setStatusText('');
      setErrorText(null);
      setMode('lobby');
      modeRef.current = 'lobby';
    },
    [broadcastSignal, pushHistory]
  );
  cleanupCallSessionRef.current = cleanupCallSession;

  // Clean up call peer strictly on component unmount (never when state updates!)
  useEffect(() => {
    return () => {
      cleanupCallSessionRef.current(false);
    };
  }, []);

  const mergeRemoteTracks = useCallback(
    (remoteId: string, incomingTracks: MediaStreamTrack[], metaName?: string, callMeta?: Partial<PeerMeta>) => {
      const existingStream = remoteStreamsRef.current.get(remoteId);
      const prevVideoIds = new Set(
        existingStream ? existingStream.getVideoTracks().map((t) => t.id) : []
      );
      const incomingKinds = new Set(
        incomingTracks.filter((t) => t.readyState !== 'ended').map((t) => t.kind)
      );
      const trackMap = new Map<string, MediaStreamTrack>();
      if (existingStream) {
        existingStream.getTracks().forEach((t) => {
          if (t.readyState !== 'ended' && !incomingKinds.has(t.kind)) {
            trackMap.set(t.id, t);
          }
        });
      }
      incomingTracks.forEach((t) => {
        if (t.readyState !== 'ended') trackMap.set(t.id, t);
      });
      const merged = new MediaStream(Array.from(trackMap.values()));
      remoteStreamsRef.current.set(remoteId, merged);

      const liveVideoTracks = merged.getVideoTracks().filter((t) => t.readyState === 'live');
      const liveAudioTracks = merged.getAudioTracks().filter((t) => t.readyState === 'live');
      const gotNewVideoTrack = liveVideoTracks.some((t) => !prevVideoIds.has(t.id));
      const hasAnyLiveTrack = liveVideoTracks.length > 0 || liveAudioTracks.length > 0;

      setStatusText('');
      setErrorText(null);
      const peerMeta = peerMetasRef.current.get(remoteId);
      setRemotes((prev) => {
        const idx = prev.findIndex((r) => r.peerId === remoteId);
        if (idx >= 0) {
          const cur = prev[idx];
          // Clear stale videoOff/receiveOnly flags whenever a brand-new live video track arrives
          // (e.g. sender initialized camera after joining or renegotiated) unless explicitly turned off.
          const resolvedVideoOff =
            callMeta?.videoOff === false
              ? false
              : gotNewVideoTrack && liveVideoTracks.length > 0 && callMeta?.videoOff !== true && cur.receiveOnly
              ? false
              : cur.videoOff;
          const resolvedReceiveOnly = hasAnyLiveTrack ? false : cur.receiveOnly;
          const next = [...prev];
          next[idx] = {
            ...cur,
            stream: merged,
            streamRev: (cur.streamRev ?? 0) + 1,
            name: metaName || peerMeta?.name || cur.name,
            videoOff: resolvedVideoOff,
            receiveOnly: resolvedReceiveOnly,
            connectionState: 'connected',
          };
          return next;
        }
        return [
          ...prev,
          {
            peerId: remoteId,
            name: metaName || peerMeta?.name || 'Participant',
            stream: merged,
            streamRev: 1,
            videoOff: callMeta?.videoOff ?? peerMeta?.videoOff ?? liveVideoTracks.length === 0,
            muted: callMeta?.muted ?? peerMeta?.muted ?? liveAudioTracks.length === 0,
            screenSharing: callMeta?.screenSharing ?? peerMeta?.screenSharing ?? false,
            speaking: false,
            receiveOnly: hasAnyLiveTrack ? false : (callMeta?.receiveOnly ?? peerMeta?.receiveOnly ?? false),
            connectionState: 'connected',
          },
        ];
      });
    },
    []
  );

  const shouldRejectDuplicateCall = useCallback((call: MediaConnection): boolean => {
    const remoteId = call.peer;
    const existing = mediaConnsRef.current.get(remoteId);
    if (!existing || existing === call) return false;
    const incomingMeta = call.metadata as Partial<PeerMeta> | undefined;
    // Intentional renegotiations (screen share, camera recovery, role upgrade, relay) always replace existing call
    if (incomingMeta?.renegotiate) return false;

    const existingState = existing.peerConnection?.connectionState;
    const existingConnected = existingState === 'connected';
    const createdAt = callCreatedAtRef.current.get(existing) ?? 0;
    const isFreshCollision = Date.now() - createdAt < 3000;
    const existingNegotiating =
      isFreshCollision && (existingState === 'connecting' || existingState === 'new' || !existing.peerConnection);
    const existingLiveStream = remoteStreamsRef.current.get(remoteId);
    const existingHasVideo = Boolean(existingLiveStream?.getVideoTracks().some((t) => t.readyState === 'live'));
    const existingHasAudio = Boolean(existingLiveStream?.getAudioTracks().some((t) => t.readyState === 'live'));
    const existingSentVideo = Boolean(
      existing.peerConnection?.getSenders().some((s) => s.track?.kind === 'video' && s.track.readyState === 'live')
    );
    const incomingAddsVideo = !existingHasVideo && incomingMeta?.videoOff === false;
    const incomingAddsAudio = !existingHasAudio && incomingMeta?.muted === false;
    const existingAlive = existingState !== 'failed' && existingState !== 'closed';
    const localId = callPeerRef.current?.id || '';
    // Never drop an incoming call that brings missing tracks or when our existing connection isn't sending video yet
    if (incomingAddsVideo || incomingAddsAudio) return false;
    if (!existingSentVideo && localStreamRef.current?.getVideoTracks().some((t) => t.readyState === 'live')) {
      return false;
    }
    return (
      (existingConnected && existingHasAudio && existingHasVideo) ||
      (existingNegotiating && existingAlive && localId > remoteId)
    );
  }, []);

  const promoteOutgoingToRoom = useCallback(() => {
    if (modeRef.current !== 'outgoing') return;
    if (directTimeoutRef.current !== null) {
      window.clearTimeout(directTimeoutRef.current);
      directTimeoutRef.current = null;
    }
    ringtoneRef.current?.stop();
    const outInfo = outgoingTargetInfoRef.current;
    const oldConn = outgoingConnRef.current;
    outgoingConnRef.current = null;
    outgoingRingCodeRef.current = '';
    outgoingTargetInfoRef.current = null;
    outgoingSseDeliveredRef.current = false;
    if (outInfo) {
      callHistoryMetaRef.current = {
        label: formatCode(outInfo.code),
        code: outInfo.code,
        kind: 'outgoing',
        isDirect: true,
      };
    }
    setOutgoingTarget(null);
    setStatusText('');
    setMode('room');
    modeRef.current = 'room';
    if (oldConn) {
      window.setTimeout(() => {
        try {
          oldConn.close();
        } catch {
          // ignore
        }
      }, 300);
    }
  }, []);

  const attachMediaConnection = useCallback(
    (call: MediaConnection) => {
      const remoteId = call.peer;
      const token = sessionTokenRef.current;
      callCreatedAtRef.current.set(call, Date.now());

      if (isHostRef.current && modeRef.current === 'outgoing') {
        promoteOutgoingToRoom();
      }

      if (stalledAttemptTimerRef.current !== null) {
        window.clearTimeout(stalledAttemptTimerRef.current);
        stalledAttemptTimerRef.current = null;
      }

      // Cancel any host fallback call timer once a real MediaConnection arrives
      const ft = fallbackCallTimersRef.current.get(remoteId);
      if (ft !== undefined) {
        window.clearTimeout(ft);
        fallbackCallTimersRef.current.delete(remoteId);
      }

      const existing = mediaConnsRef.current.get(remoteId);
      if (existing && existing !== call) {
        if (shouldRejectDuplicateCall(call)) {
          window.setTimeout(() => {
            try {
              call.close();
            } catch {
              // ignore
            }
          }, 0);
          return;
        }
        // Cleanly replace the dead/stale/incomplete call
        try {
          existing.close();
        } catch {
          // ignore
        }
      }
      mediaConnsRef.current.set(remoteId, call);

      const meta = call.metadata as Partial<PeerMeta> | undefined;
      if (meta?.name) {
        const prevMeta = peerMetasRef.current.get(remoteId);
        peerMetasRef.current.set(remoteId, {
          name: meta.name,
          videoOff: meta.videoOff ?? prevMeta?.videoOff ?? false,
          muted: meta.muted ?? prevMeta?.muted ?? false,
          screenSharing: meta.screenSharing ?? prevMeta?.screenSharing ?? false,
          receiveOnly: meta.receiveOnly ?? prevMeta?.receiveOnly ?? false,
        });
      }

      upsertRemote(remoteId, {
        name: meta?.name || peerMetasRef.current.get(remoteId)?.name || 'Participant',
        videoOff: meta?.videoOff ?? peerMetasRef.current.get(remoteId)?.videoOff,
        muted: meta?.muted ?? peerMetasRef.current.get(remoteId)?.muted,
        screenSharing: meta?.screenSharing ?? peerMetasRef.current.get(remoteId)?.screenSharing,
        receiveOnly: meta?.receiveOnly ?? peerMetasRef.current.get(remoteId)?.receiveOnly,
      });

      const handleRemoteStream = (remoteStream: MediaStream) => {
        if (sessionTokenRef.current !== token) return;
        if (mediaConnsRef.current.get(remoteId) !== call) return;
        const tracks = remoteStream.getTracks();
        if (tracks.length > 0) {
          mergeRemoteTracks(remoteId, tracks, meta?.name, meta);
        }
      };

      call.on('stream', handleRemoteStream);

      const pc = call.peerConnection;
      const syncReceivers = () => {
        if (!pc || sessionTokenRef.current !== token || mediaConnsRef.current.get(remoteId) !== call) return;
        const rxTracks = pc
          .getReceivers()
          .map((r) => r.track)
          .filter((t): t is MediaStreamTrack => Boolean(t && t.readyState !== 'ended'));
        if (rxTracks.length > 0) {
          mergeRemoteTracks(remoteId, rxTracks, meta?.name, meta);
        }
      };

      const boundTrackUnmute = new Map<MediaStreamTrack, () => void>();
      const onTrack = (ev: RTCTrackEvent) => {
        if (sessionTokenRef.current !== token) return;
        if (mediaConnsRef.current.get(remoteId) !== call) return;
        const streamTracks = ev.streams && ev.streams[0] ? ev.streams[0].getTracks() : [];
        mergeRemoteTracks(remoteId, [ev.track, ...streamTracks], meta?.name, meta);

        // If this node is acting as a relay parent in Event Mode, cache broadcast stream for downstream viewers
        if (!isHostRef.current && eventModeRef.current && myRoleRef.current === 'viewer') {
          const merged = remoteStreamsRef.current.get(remoteId);
          if (merged) {
            relayBroadcastStreamRef.current = merged;
            // Push newly arrived tracks to any waiting downstream relay children
            const stageMeta: PeerMeta = {
              ...(peerMetasRef.current.get(remoteId) || {}),
              name: peerMetasRef.current.get(remoteId)?.name || meta?.name || 'Stage',
              videoOff: !merged.getVideoTracks().some((t) => t.readyState === 'live'),
              muted: !merged.getAudioTracks().some((t) => t.readyState === 'live'),
              screenSharing: peerMetasRef.current.get(remoteId)?.screenSharing ?? false,
              receiveOnly: false,
              renegotiate: true,
            };
            myRelayChildrenRef.current.forEach((childId) => {
              if (callPeerRef.current && !isMediaConnectionAlive(mediaConnsRef.current.get(childId))) {
                try {
                  const childCall = callPeerRef.current.call(childId, merged, {
                    metadata: stageMeta,
                  });
                  if (childCall) attachMediaRef.current?.(childCall);
                } catch {
                  // ignore
                }
              }
            });
          }
        }

        // Re-sync the moment real RTP audio/video packets start arriving
        if (!boundTrackUnmute.has(ev.track)) {
          const handleUnmute = () => {
            if (sessionTokenRef.current !== token || mediaConnsRef.current.get(remoteId) !== call) return;
            mergeRemoteTracks(remoteId, [ev.track], meta?.name, meta);
          };
          boundTrackUnmute.set(ev.track, handleUnmute);
          ev.track.addEventListener('unmute', handleUnmute);
        }
      };
      const onConnState = () => {
        if (sessionTokenRef.current !== token || mediaConnsRef.current.get(remoteId) !== call) return;
        const st = pc.connectionState;
        if (st === 'connected') {
          setStatusText('');
          setErrorText(null);
          const dt = disconnectTimersRef.current.get(remoteId);
          if (dt !== undefined) {
            window.clearTimeout(dt);
            disconnectTimersRef.current.delete(remoteId);
          }
          upsertRemote(remoteId, { connectionState: 'connected' });
          syncReceivers();

          // If we already have a live local video track but this peer connection lacks an outbound video sender
          // (e.g. camera initialized after call answer), push our full stream immediately.
          const local = localStreamRef.current;
          const localHasLiveVideo = Boolean(local?.getVideoTracks().some((t) => t.readyState === 'live'));
          const sentLiveVideo = pc.getSenders().some((s) => s.track?.kind === 'video' && s.track.readyState === 'live');
          if (local && localHasLiveVideo && !sentLiveVideo && myRoleRef.current !== 'viewer' && callPeerRef.current) {
            callRemotePeerRef.current?.(callPeerRef.current, remoteId, true);
          }
        } else if (st === 'disconnected') {
          upsertRemote(remoteId, { connectionState: 'reconnecting' });
          scheduleRemoveIfStillDead(remoteId, token);
        } else if (st === 'failed' || st === 'closed') {
          mediaConnsRef.current.delete(remoteId);
          scheduleRemoveIfStillDead(remoteId, token);
        }
      };

      if (pc) {
        pc.addEventListener('track', onTrack);
        pc.addEventListener('connectionstatechange', onConnState);
        // Catch any tracks already present on receivers when attachMediaConnection runs right after answer()
        syncReceivers();
      }

      const cleanupListeners = () => {
        boundTrackUnmute.forEach((fn, track) => track.removeEventListener('unmute', fn));
        boundTrackUnmute.clear();
        if (pc) {
          pc.removeEventListener('track', onTrack);
          pc.removeEventListener('connectionstatechange', onConnState);
        }
      };

      call.on('close', () => {
        cleanupListeners();
        if (mediaConnsRef.current.get(remoteId) === call) {
          mediaConnsRef.current.delete(remoteId);
          scheduleRemoveIfStillDead(remoteId, token);
        }
      });

      call.on('error', () => {
        cleanupListeners();
        if (mediaConnsRef.current.get(remoteId) === call) {
          mediaConnsRef.current.delete(remoteId);
          scheduleRemoveIfStillDead(remoteId, token);
        }
      });
    },
    [mergeRemoteTracks, promoteOutgoingToRoom, scheduleRemoveIfStillDead, shouldRejectDuplicateCall, upsertRemote]
  );
  attachMediaRef.current = attachMediaConnection;

  const callRemotePeer = useCallback(
    (peer: Peer, remoteId: string, force = false) => {
      if (!peer || peer.destroyed || !peer.open || !remoteId || remoteId === peer.id) return;
      const existing = mediaConnsRef.current.get(remoteId);
      if (!force && isMediaConnectionAlive(existing)) {
        return;
      }
      const stream = localStreamRef.current;
      if (stream && stream.getTracks().length > 0) {
        try {
          const call = peer.call(remoteId, stream, {
            metadata: { ...getLocalMeta(), ...(force ? { renegotiate: true } : {}) },
          });
          if (call) attachMediaConnection(call);
        } catch {
          // ignore
        }
      } else if (!isMediaConnectionAlive(existing)) {
        sendSignalToPeer(remoteId, { type: 'request-offer', peerId: peer.id });
      }
    },
    [attachMediaConnection, getLocalMeta, sendSignalToPeer]
  );
  callRemotePeerRef.current = callRemotePeer;

  const handleRoomSignal = useCallback(
    (peer: Peer, remoteId: string, msg: SignalMessage, actAsHost: boolean) => {
      const token = sessionTokenRef.current;
      if (!msg || typeof msg !== 'object' || !('type' in msg)) return;

      switch (msg.type) {
        case 'join': {
          if (actAsHost && modeRef.current === 'outgoing') {
            promoteOutgoingToRoom();
          }
          setStatusText('');
          setErrorText(null);
          if (stalledAttemptTimerRef.current !== null) {
            window.clearTimeout(stalledAttemptTimerRef.current);
            stalledAttemptTimerRef.current = null;
          }

          // Only host replies to guest 'join' messages; ignore echoed 'join' on guests
          if (!actAsHost) {
            peerMetasRef.current.set(msg.peerId, msg.meta);
            upsertRemote(msg.peerId, {
              name: msg.meta.name,
              videoOff: msg.meta.videoOff,
              muted: msg.meta.muted,
              screenSharing: msg.meta.screenSharing,
              receiveOnly: msg.meta.receiveOnly,
              role: msg.meta.role,
              handRaised: msg.meta.handRaised,
            });
            if (msg.meta.receiveOnly && localStreamRef.current && localStreamRef.current.getTracks().length > 0) {
              if (!isMediaConnectionAlive(mediaConnsRef.current.get(msg.peerId))) {
                callRemotePeer(peer, msg.peerId);
              }
            }
            break;
          }

          const alreadyAcked = joinedPeersAckedRef.current.has(msg.peerId);
          joinedPeersAckedRef.current.add(msg.peerId);

          const existingSpeakers = Array.from(peerMetasRef.current.entries()).filter(
            ([pid, m]) => pid !== msg.peerId && m.role === 'speaker'
          ).length;
          const stageCount = 1 + existingSpeakers;
          const activeTotalCount = Math.max(1 + dataConnsRef.current.size, 1 + joinedPeersAckedRef.current.size);
          const shouldEvent = eventModeRef.current || activeTotalCount > MAX_STAGE_SPEAKERS;
          if (shouldEvent && !eventModeRef.current) {
            setEventMode(true);
            eventModeRef.current = true;
          }
          let assignedRole: RoomRole = msg.meta.role || 'speaker';
          if (shouldEvent && (msg.preferViewer || msg.meta.receiveOnly || stageCount >= MAX_STAGE_SPEAKERS)) {
            assignedRole = 'viewer';
          } else {
            assignedRole = 'speaker';
          }

          const storedMeta: PeerMeta = { ...msg.meta, role: assignedRole };
          peerMetasRef.current.set(msg.peerId, storedMeta);

          if (!eventModeRef.current || assignedRole !== 'viewer') {
            upsertRemote(msg.peerId, {
              name: storedMeta.name,
              videoOff: storedMeta.videoOff,
              muted: storedMeta.muted,
              screenSharing: storedMeta.screenSharing,
              receiveOnly: assignedRole === 'viewer' || storedMeta.receiveOnly,
              role: assignedRole,
              handRaised: storedMeta.handRaised,
            });
          }

          if (eventModeRef.current && assignedRole === 'viewer') {
            const parentId = findRelayParent(peer.id, msg.peerId);
            attachTreeEdge(parentId, msg.peerId);
            sendSignalToPeer(msg.peerId, {
              type: 'relay-parent',
              parentId,
              isEventMode: true,
              role: 'viewer',
              totalCount: activeTotalCount,
            });
            if (parentId === peer.id) {
              myRelayChildrenRef.current.add(msg.peerId);
              callRemotePeer(peer, msg.peerId, true);
            }
            scheduleStatsBroadcast();
          } else {
            const members: Array<{ peerId: string; meta: PeerMeta }> = [
              { peerId: peer.id, meta: getLocalMeta() },
            ];
            peerMetasRef.current.forEach((m, otherId) => {
              if (otherId !== msg.peerId && (!eventModeRef.current || m?.role !== 'viewer')) {
                members.push({ peerId: otherId, meta: m });
              }
            });
            sendSignalToPeer(msg.peerId, {
              type: 'roster',
              members,
              eventMode: eventModeRef.current,
              totalCount: activeTotalCount,
            });
            if (!alreadyAcked && !eventModeRef.current) {
              broadcastSignal({ type: 'peer-joined', peerId: msg.peerId, meta: storedMeta }, msg.peerId);
            }
            scheduleStatsBroadcast();

            if (storedMeta.receiveOnly) {
              callRemotePeer(peer, msg.peerId);
            } else if (!isMediaConnectionAlive(mediaConnsRef.current.get(msg.peerId))) {
              const prevTimer = fallbackCallTimersRef.current.get(msg.peerId);
              if (prevTimer !== undefined) window.clearTimeout(prevTimer);
              const ft = window.setTimeout(() => {
                fallbackCallTimersRef.current.delete(msg.peerId);
                if (sessionTokenRef.current !== token || peer.destroyed) return;
                if (!isMediaConnectionAlive(mediaConnsRef.current.get(msg.peerId))) {
                  callRemotePeer(peer, msg.peerId);
                }
              }, 1600);
              fallbackCallTimersRef.current.set(msg.peerId, ft);
            }
          }
          break;
        }
        case 'relay-parent': {
          setStatusText('');
          setEventMode(msg.isEventMode);
          eventModeRef.current = msg.isEventMode;
          setMyRole(msg.role);
          myRoleRef.current = msg.role;
          setTotalParticipants(msg.totalCount);
          myRelayParentRef.current = msg.parentId;
          if (msg.parentId !== peer.id) {
            const parentDc = dataConnsRef.current.get(msg.parentId);
            if (parentDc?.open) {
              sendSignalToPeer(msg.parentId, { type: 'request-offer', peerId: peer.id, isRelay: true });
            } else {
              const subConn = peer.connect(msg.parentId, { reliable: true, serialization: 'json' });
              subConn.on('open', () => {
                try {
                  subConn.send({ type: 'request-offer', peerId: peer.id, isRelay: true } satisfies SignalMessage);
                } catch {
                  // ignore
                }
              });
              // eslint-disable-next-line @typescript-eslint/no-use-before-define
              attachDataConnectionRef.current?.(peer, subConn, false);
              void postFtSignal(msg.parentId, peer.id, { type: 'request-offer', peerId: peer.id, isRelay: true });
            }
          }
          break;
        }
        case 'request-parent': {
          if (actAsHost && msg.peerId) {
            const newParent = findRelayParent(peer.id, msg.peerId);
            attachTreeEdge(newParent, msg.peerId);
            sendSignalToPeer(msg.peerId, {
              type: 'relay-parent',
              parentId: newParent,
              isEventMode: eventModeRef.current,
              role: peerMetasRef.current.get(msg.peerId)?.role || 'viewer',
              totalCount: Math.max(1 + dataConnsRef.current.size, 1 + joinedPeersAckedRef.current.size),
            });
            if (newParent === peer.id) {
              myRelayChildrenRef.current.add(msg.peerId);
              callRemotePeer(peer, msg.peerId, true);
            }
          }
          break;
        }
        case 'room-stats': {
          setTotalParticipants(msg.totalCount);
          setEventMode(msg.eventMode);
          eventModeRef.current = msg.eventMode;
          setAudienceList(msg.raisedHands);
          break;
        }
        case 'set-role': {
          setMyRole(msg.role);
          myRoleRef.current = msg.role;
          if (msg.role === 'speaker') {
            setHandRaised(false);
            handRaisedRef.current = false;
            toast('You were invited to the Stage — mic & camera unlocked.');
            void acquireCamera().then((stream) => {
              if (!stream) return;
              cameraStreamRef.current = stream;
              localStreamRef.current = stream;
              setCameraStream(stream);
              setLocalStream(stream);
              setIsVideoOff(stream.getVideoTracks().length === 0);
              setIsMuted(stream.getAudioTracks().length === 0);
              isVideoOffRef.current = stream.getVideoTracks().length === 0;
              isMutedRef.current = stream.getAudioTracks().length === 0;
              syncNewLocalStreamToPeers(stream);
            });
          } else if (msg.role === 'viewer') {
            toast('You were moved to the Audience.');
            syncLocalMetaRef.current?.();
          }
          break;
        }
        case 'force-mute': {
          cameraStreamRef.current?.getAudioTracks().forEach((t) => {
            t.enabled = false;
          });
          localStreamRef.current?.getAudioTracks().forEach((t) => {
            t.enabled = false;
          });
          setIsMuted(true);
          isMutedRef.current = true;
          syncLocalMetaRef.current?.();
          toast('The host muted your microphone.');
          break;
        }
        case 'raise-hand': {
          const prev = peerMetasRef.current.get(msg.peerId);
          if (prev) {
            peerMetasRef.current.set(msg.peerId, { ...prev, handRaised: msg.raised });
          } else {
            peerMetasRef.current.set(msg.peerId, {
              name: msg.name,
              videoOff: true,
              muted: true,
              screenSharing: false,
              receiveOnly: true,
              role: 'viewer',
              handRaised: msg.raised,
            });
          }
          upsertRemote(msg.peerId, { handRaised: msg.raised });
          if (actAsHost) scheduleStatsBroadcast();
          break;
        }
        case 'meta': {
          peerMetasRef.current.set(msg.peerId, msg.meta);
          upsertRemote(msg.peerId, {
            name: msg.meta.name,
            videoOff: msg.meta.videoOff,
            muted: msg.meta.muted,
            screenSharing: msg.meta.screenSharing,
            receiveOnly: msg.meta.receiveOnly,
            role: msg.meta.role,
            handRaised: msg.meta.handRaised,
          });
          // If the remote peer says their camera is ON but we still have no live video track from them,
          // politely request a fresh offer (throttled) so one-way video recovers automatically.
          if (msg.meta.videoOff === false && !msg.meta.receiveOnly) {
            const existingStream = remoteStreamsRef.current.get(msg.peerId);
            const hasLiveRemoteVideo = Boolean(
              existingStream?.getVideoTracks().some((t) => t.readyState === 'live')
            );
            const now = Date.now();
            const lastReq = lastOfferReqAtRef.current.get(`rx-${msg.peerId}`) ?? 0;
            if (!hasLiveRemoteVideo && now - lastReq > 2200) {
              lastOfferReqAtRef.current.set(`rx-${msg.peerId}`, now);
              window.setTimeout(() => {
                if (sessionTokenRef.current !== token || peer.destroyed) return;
                const s = remoteStreamsRef.current.get(msg.peerId);
                if (!s?.getVideoTracks().some((t) => t.readyState === 'live')) {
                  sendSignalToPeer(msg.peerId, { type: 'request-offer', peerId: peer.id });
                }
              }, 1400);
            }
          }
          if (actAsHost) scheduleStatsBroadcast();
          break;
        }
        case 'roster': {
          setStatusText('');
          setErrorText(null);
          if (stalledAttemptTimerRef.current !== null) {
            window.clearTimeout(stalledAttemptTimerRef.current);
            stalledAttemptTimerRef.current = null;
          }
          if (msg.eventMode !== undefined) {
            setEventMode(msg.eventMode);
            eventModeRef.current = msg.eventMode;
          }
          if (msg.totalCount !== undefined) {
            setTotalParticipants(msg.totalCount);
          }
          msg.members.forEach((m) => {
            if (m.peerId === peer.id) return;
            peerMetasRef.current.set(m.peerId, m.meta);
            upsertRemote(m.peerId, {
              name: m.meta.name,
              videoOff: m.meta.videoOff,
              muted: m.meta.muted,
              screenSharing: m.meta.screenSharing,
              receiveOnly: m.meta.receiveOnly,
              role: m.meta.role,
            });
            const isHostPeer = m.peerId.startsWith(ROOM_PREFIX);
            if (!isHostPeer && m.meta.role !== 'viewer' && peer.id < m.peerId) {
              if (!dataConnsRef.current.has(m.peerId)) {
                const subConn = peer.connect(m.peerId, { reliable: true, serialization: 'json' });
                attachDataConnectionRef.current?.(peer, subConn, false);
              }
              if (!isMediaConnectionAlive(mediaConnsRef.current.get(m.peerId))) {
                callRemotePeer(peer, m.peerId);
              }
            }
          });
          // Ensure MediaConnection with Host is initiated if Guest has tracks (or request offer if receive-only)
          if (!actAsHost && myRoleRef.current !== 'viewer' && !isMediaConnectionAlive(mediaConnsRef.current.get(remoteId))) {
            callRemotePeer(peer, remoteId, false);
          }
          break;
        }
        case 'peer-joined': {
          if (msg.peerId === peer.id) return;
          peerMetasRef.current.set(msg.peerId, msg.meta);
          upsertRemote(msg.peerId, {
            name: msg.meta.name,
            videoOff: msg.meta.videoOff,
            muted: msg.meta.muted,
            screenSharing: msg.meta.screenSharing,
            receiveOnly: msg.meta.receiveOnly,
            role: msg.meta.role,
          });
          const isHostPeer = msg.peerId.startsWith(ROOM_PREFIX);
          if (!actAsHost && !isHostPeer && msg.meta.role !== 'viewer' && myRoleRef.current !== 'viewer' && peer.id < msg.peerId) {
            if (!dataConnsRef.current.has(msg.peerId)) {
              const subConn = peer.connect(msg.peerId, { reliable: true, serialization: 'json' });
              attachDataConnectionRef.current?.(peer, subConn, false);
            }
            if (
              localStreamRef.current &&
              localStreamRef.current.getTracks().length > 0 &&
              !isMediaConnectionAlive(mediaConnsRef.current.get(msg.peerId))
            ) {
              callRemotePeer(peer, msg.peerId);
            }
          }
          break;
        }
        case 'request-offer': {
          const now = Date.now();
          const lastReq = lastOfferReqAtRef.current.get(msg.peerId) ?? 0;
          if (now - lastReq < 1200 && isMediaConnectionAlive(mediaConnsRef.current.get(msg.peerId))) {
            break;
          }
          lastOfferReqAtRef.current.set(msg.peerId, now);
          if (msg.isRelay) {
            myRelayChildrenRef.current.add(msg.peerId);
            const streamToRelay = isHostRef.current
              ? localStreamRef.current
              : relayBroadcastStreamRef.current || remoteStreamsRef.current.get(myRelayParentRef.current || '');
            if (streamToRelay && streamToRelay.getTracks().length > 0) {
              const upstreamMeta = !isHostRef.current && myRelayParentRef.current
                ? peerMetasRef.current.get(myRelayParentRef.current)
                : undefined;
              try {
                const mc = peer.call(msg.peerId, streamToRelay, {
                  metadata: isHostRef.current
                    ? { ...getLocalMeta(), name: displayNameRef.current, renegotiate: true }
                    : {
                        name: upstreamMeta?.name || 'Stage',
                        videoOff: !streamToRelay.getVideoTracks().some((t) => t.readyState === 'live'),
                        muted: !streamToRelay.getAudioTracks().some((t) => t.readyState === 'live'),
                        screenSharing: upstreamMeta?.screenSharing ?? false,
                        receiveOnly: false,
                        renegotiate: true,
                      },
                });
                if (mc) attachMediaRef.current?.(mc);
              } catch {
                // ignore
              }
            }
          } else if (localStreamRef.current && localStreamRef.current.getTracks().length > 0) {
            callRemotePeer(peer, msg.peerId);
          }
          break;
        }
        case 'peer-left':
        case 'hangup': {
          removeRemote(msg.peerId || remoteId);
          break;
        }
        default:
          break;
      }
    },
    [
      acquireCamera,
      attachTreeEdge,
      broadcastSignal,
      callRemotePeer,
      findRelayParent,
      getLocalMeta,
      promoteOutgoingToRoom,
      removeRemote,
      scheduleStatsBroadcast,
      sendSignalToPeer,
      syncNewLocalStreamToPeers,
      toast,
      upsertRemote,
    ]
  );
  handleRoomSignalRef.current = handleRoomSignal;

  const attachDataConnectionRef = useRef<((peer: Peer, conn: DataConnection, actAsHost: boolean) => void) | null>(null);

  const attachDataConnection = useCallback(
    (peer: Peer, conn: DataConnection, actAsHost: boolean) => {
      const remoteId = conn.peer;
      const token = sessionTokenRef.current;
      const prevConn = dataConnsRef.current.get(remoteId);
      if (prevConn && prevConn !== conn) {
        if (prevConn.open) {
          try {
            conn.close();
          } catch {
            // ignore
          }
          return;
        }
        try {
          prevConn.close();
        } catch {
          // ignore
        }
      }
      dataConnsRef.current.set(remoteId, conn);

      const sendJoin = () => {
        if (sessionTokenRef.current !== token) return;
        // Glare-free: Host never sends 'join' back to incoming guests; only guest -> host (or smaller ID -> larger ID in guest mesh) initiates.
        if (actAsHost) return;
        const isHostPeer = remoteId.startsWith(ROOM_PREFIX);
        if (!isHostPeer && peer.id > remoteId) return;

        const joinMsg: SignalMessage = { type: 'join', peerId: peer.id, meta: getLocalMeta() };
        try {
          conn.send(joinMsg);
        } catch {
          // ignore
        }
        void postFtSignal(remoteId, peer.id, joinMsg);

        if (myRoleRef.current !== 'viewer') {
          const local = localStreamRef.current;
          if (local && local.getTracks().length > 0) {
            if (!isMediaConnectionAlive(mediaConnsRef.current.get(remoteId))) {
              callRemotePeer(peer, remoteId, false);
            }
          } else if (!isMediaConnectionAlive(mediaConnsRef.current.get(remoteId))) {
            const reqMsg: SignalMessage = { type: 'request-offer', peerId: peer.id };
            try {
              conn.send(reqMsg);
            } catch {
              // ignore
            }
            void postFtSignal(remoteId, peer.id, reqMsg);
          }
        }
      };

      const handleData = (raw: unknown) => {
        if (sessionTokenRef.current !== token) return;
        const msg = raw as SignalMessage;
        handleRoomSignal(peer, remoteId, msg, actAsHost);
      };

      if (conn.open) {
        sendJoin();
      }
      conn.on('open', () => {
        if (sessionTokenRef.current !== token) return;
        setStatusText('');
        setErrorText(null);
        if (stalledAttemptTimerRef.current !== null) {
          window.clearTimeout(stalledAttemptTimerRef.current);
          stalledAttemptTimerRef.current = null;
        }
        const dt = disconnectTimersRef.current.get(remoteId);
        if (dt !== undefined) {
          window.clearTimeout(dt);
          disconnectTimersRef.current.delete(remoteId);
        }
        sendJoin();
      });

      conn.on('data', handleData);
      conn.on('close', () => {
        if (dataConnsRef.current.get(remoteId) === conn) {
          dataConnsRef.current.delete(remoteId);
          scheduleRemoveIfStillDead(remoteId, token);
        }
      });
      conn.on('error', () => {
        if (dataConnsRef.current.get(remoteId) === conn) {
          dataConnsRef.current.delete(remoteId);
          scheduleRemoveIfStillDead(remoteId, token);
        }
      });
    },
    [callRemotePeer, getLocalMeta, handleRoomSignal, scheduleRemoveIfStillDead]
  );
  attachDataConnectionRef.current = attachDataConnection;

  const subscribeCallSse = useCallback((peer: Peer, actAsHost: boolean, token: number) => {
    if (callSseRef.current) {
      try {
        callSseRef.current.close();
      } catch {
        // ignore
      }
      callSseRef.current = null;
    }
    if (!peer.id || typeof EventSource === 'undefined' || isOfflineAndroidApp()) return;
    try {
      const es = new EventSource(`/api/facetime/events?peerId=${encodeURIComponent(peer.id)}`);
      callSseRef.current = es;
      es.onmessage = (ev) => {
        if (sessionTokenRef.current !== token || peer.destroyed) return;
        try {
          const parsed = JSON.parse(ev.data) as { fromPeerId?: string; signal?: SignalMessage };
          if (!parsed?.fromPeerId || !parsed?.signal) return;
          handleRoomSignalRef.current?.(peer, parsed.fromPeerId, parsed.signal, actAsHost);
        } catch {
          // ignore malformed SSE event
        }
      };
    } catch {
      // SSE optional fallback
    }
  }, []);

  const handleDirectSignal = useCallback(
    (msg: SignalMessage, fromPeerId?: string, conn?: DataConnection) => {
      if (!msg || typeof msg !== 'object' || !('type' in msg)) return;

      if (msg.type === 'ring') {
        // Duplicate delivery of the exact same active ring (e.g. via both SSE and DataConnection)
        if (incomingRingRef.current?.code === msg.code) {
          if (conn) incomingConnRef.current = conn;
          return;
        }
        const replyTo = fromPeerId || msg.fromPeerId;
        const myDirectId = `${DIRECT_PREFIX}${personalCode}`;
        if (modeRef.current !== 'lobby') {
          if (conn) {
            const sendBusyDecline = () => {
              try {
                conn.send({ type: 'ring-decline', code: msg.code } satisfies SignalMessage);
              } catch {
                // ignore
              }
            };
            if (conn.open) sendBusyDecline();
            else conn.once('open', sendBusyDecline);
          }
          if (replyTo) {
            void postFtSignal(replyTo, myDirectId, { type: 'ring-decline', code: msg.code });
          }
          return;
        }
        if (conn) incomingConnRef.current = conn;
        const ringObj: IncomingRing = {
          fromPeerId: msg.fromPeerId || replyTo || '',
          fromName: msg.fromName,
          callType: msg.callType,
          code: msg.code,
        };
        incomingRingRef.current = ringObj;
        setIncomingRing(ringObj);
        setMode('incoming');
        modeRef.current = 'incoming';
        ringtoneRef.current?.start('incoming');
        if (replyTo) {
          void postFtSignal(replyTo, myDirectId, { type: 'ring-ack', code: msg.code });
        }
        return;
      }

      if (msg.type === 'ring-ack') {
        if (modeRef.current === 'outgoing' && (!msg.code || msg.code === outgoingRingCodeRef.current)) {
          setStatusText('Ringing…');
        }
        return;
      }

      if (msg.type === 'ring-cancel') {
        if (msg.code && incomingRingRef.current?.code && msg.code !== incomingRingRef.current.code) return;
        ringtoneRef.current?.stop();
        const cur = incomingRingRef.current;
        if (cur) {
          pushHistory({
            label: cur.fromName,
            code: cur.code,
            kind: 'missed',
            mediaType: cur.callType,
            timestamp: Date.now(),
          });
        }
        incomingRingRef.current = null;
        setIncomingRing(null);
        incomingConnRef.current = null;
        if (modeRef.current === 'incoming') {
          setMode('lobby');
          modeRef.current = 'lobby';
        }
        return;
      }

      if (msg.type === 'ring-accept') {
        if (modeRef.current !== 'outgoing') return;
        if (msg.code && outgoingRingCodeRef.current && msg.code !== outgoingRingCodeRef.current) return;
        promoteOutgoingToRoom();
        return;
      }

      if (msg.type === 'ring-decline') {
        if (modeRef.current !== 'outgoing') return;
        if (msg.code && outgoingRingCodeRef.current && msg.code !== outgoingRingCodeRef.current) return;
        if (directTimeoutRef.current !== null) {
          window.clearTimeout(directTimeoutRef.current);
          directTimeoutRef.current = null;
        }
        ringtoneRef.current?.stop();
        const outInfo = outgoingTargetInfoRef.current;
        cleanupCallSessionRef.current(false);
        if (outInfo) {
          pushHistory({
            label: formatCode(outInfo.code),
            code: outInfo.code,
            kind: 'outgoing',
            isDirect: true,
            mediaType: outInfo.callType,
            timestamp: Date.now(),
          });
        }
        setErrorText('Unavailable or declined.');
      }
    },
    [personalCode, promoteOutgoingToRoom, pushHistory]
  );

  // Register personal PeerJS ID + instant SSE listener for direct incoming calls whenever FaceTime is open
  useEffect(() => {
    let cancelled = false;
    let reconnectTimer: number | null = null;
    const myDirectId = `${DIRECT_PREFIX}${personalCode}`;
    const peer = new Peer(myDirectId, PEER_OPTIONS);
    personalPeerRef.current = peer;

    let personalEs: EventSource | null = null;
    if (typeof EventSource !== 'undefined' && !isOfflineAndroidApp()) {
      try {
        personalEs = new EventSource(`/api/facetime/events?peerId=${encodeURIComponent(myDirectId)}`);
        personalEs.onmessage = (ev) => {
          if (cancelled) return;
          try {
            const parsed = JSON.parse(ev.data) as { fromPeerId?: string; signal?: SignalMessage };
            if (!parsed?.signal) return;
            handleDirectSignal(parsed.signal, parsed.fromPeerId);
          } catch {
            // ignore
          }
        };
      } catch {
        personalEs = null;
      }
    }

    peer.on('open', () => {
      if (cancelled) return;
      setPersonalOnline(true);
    });

    peer.on('disconnected', () => {
      if (cancelled) return;
      setPersonalOnline(false);
      if (!peer.destroyed) {
        if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          if (!cancelled && !peer.destroyed && peer.disconnected) {
            try {
              peer.reconnect();
            } catch {
              // ignore
            }
          }
        }, 1200);
      }
    });

    peer.on('error', (err) => {
      if (cancelled) return;
      if (err.type === 'unavailable-id') {
        try {
          peer.destroy();
        } catch {
          // ignore
        }
        if (personalPeerRef.current === peer) {
          personalPeerRef.current = null;
        }
        setPersonalCode(generateCode(6));
        return;
      }
      if (modeRef.current === 'outgoing' && err.type === 'peer-unavailable') {
        // Only abort immediately if same-origin SSE relay also confirmed target isn't online
        if (!outgoingSseDeliveredRef.current) {
          ringtoneRef.current?.stop();
          cleanupCallSessionRef.current(false);
          setErrorText('That FaceTime ID is not online right now.');
        }
        return;
      }
      setPersonalOnline(false);
      if ((err.type === 'network' || err.type === 'socket-error' || err.type === 'server-error') && !peer.destroyed) {
        if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          if (!cancelled && !peer.destroyed && peer.disconnected) {
            try {
              peer.reconnect();
            } catch {
              // ignore
            }
          }
        }, 1800);
      }
    });

    peer.on('connection', (conn) => {
      conn.on('data', (raw) => {
        if (cancelled) return;
        handleDirectSignal(raw as SignalMessage, conn.peer, conn);
      });

      conn.on('close', () => {
        if (incomingConnRef.current === conn && modeRef.current === 'incoming') {
          // Only clear conn ref — keep incoming call active for 1.5s unless SSE delivered ring-cancel
          incomingConnRef.current = null;
        }
      });
    });

    const onPageHide = () => {
      try {
        personalEs?.close();
        peer.destroy();
      } catch {
        // ignore
      }
    };
    window.addEventListener('pagehide', onPageHide);

    return () => {
      cancelled = true;
      window.removeEventListener('pagehide', onPageHide);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      try {
        personalEs?.close();
      } catch {
        // ignore
      }
      setPersonalOnline(false);
      try {
        peer.destroy();
      } catch {
        // ignore
      }
      if (personalPeerRef.current === peer) {
        personalPeerRef.current = null;
      }
    };
  }, [handleDirectSignal, personalCode]);

  const ensureLocalMediaForCall = useCallback(
    async (callType: 'video' | 'audio') => {
      const existing = cameraStreamRef.current || localStreamRef.current;
      if (existing && existing.getTracks().some((t) => t.readyState === 'live')) {
        const hasVideo = existing.getVideoTracks().some((t) => t.readyState === 'live');
        const hasAudio = existing.getAudioTracks().some((t) => t.readyState === 'live');
        // Upgrade from audio-only stream to video+audio when starting a video call (unless camera previously failed)
        if (callType === 'video' && !hasVideo && !cameraUnavailableRef.current) {
          const upgraded = await acquireCamera({ audioOnly: false });
          if (upgraded) {
            if (upgraded !== existing) stopStream(existing);
            cameraStreamRef.current = upgraded;
            localStreamRef.current = upgraded;
            setCameraStream(upgraded);
            setLocalStream(upgraded);
            const vOff = upgraded.getVideoTracks().length === 0;
            const aOff = upgraded.getAudioTracks().length === 0;
            setIsVideoOff(vOff);
            setIsMuted(aOff);
            isVideoOffRef.current = vOff;
            isMutedRef.current = aOff;
            syncNewLocalStreamToPeers(upgraded);
            return upgraded;
          }
        }
        existing.getVideoTracks().forEach((t) => {
          t.enabled = callType === 'video';
        });
        existing.getAudioTracks().forEach((t) => {
          t.enabled = true;
        });
        const vOff = callType === 'audio' || !hasVideo;
        const aOff = !hasAudio;
        setIsVideoOff(vOff);
        setIsMuted(aOff);
        isVideoOffRef.current = vOff;
        isMutedRef.current = aOff;
        if (!isScreenSharingRef.current) {
          localStreamRef.current = existing;
          setLocalStream(existing);
        }
        return existing;
      }
      const stream = await acquireCamera({ audioOnly: callType === 'audio' });
      if (stream) {
        cameraStreamRef.current = stream;
        localStreamRef.current = stream;
        setCameraStream(stream);
        setLocalStream(stream);
        const vOff = callType === 'audio' || stream.getVideoTracks().length === 0;
        const aOff = stream.getAudioTracks().length === 0;
        setIsVideoOff(vOff);
        setIsMuted(aOff);
        isVideoOffRef.current = vOff;
        isMutedRef.current = aOff;
        syncNewLocalStreamToPeers(stream);
      }
      return stream;
    },
    [acquireCamera, syncNewLocalStreamToPeers]
  );

  // Never block signaling/ringing/answering on slow getUserMedia permission prompts
  const acquireMediaForCallQuick = useCallback(
    async (callType: 'video' | 'audio') => {
      const mediaTask = ensureLocalMediaForCall(callType);
      await Promise.race([mediaTask, new Promise<void>((resolve) => window.setTimeout(resolve, 350))]);
    },
    [ensureLocalMediaForCall]
  );

  const wireCallPeerHandlers = useCallback(
    (peer: Peer, actAsHost: boolean) => {
      peer.on('connection', (conn) => {
        if (actAsHost && modeRef.current === 'outgoing') {
          promoteOutgoingToRoom();
        }
        attachDataConnection(peer, conn, actAsHost);
      });

      peer.on('call', (call) => {
        if (actAsHost && modeRef.current === 'outgoing') {
          promoteOutgoingToRoom();
        }
        if (shouldRejectDuplicateCall(call)) {
          window.setTimeout(() => {
            try {
              call.close();
            } catch {
              // ignore
            }
          }, 0);
          return;
        }
        const stream = localStreamRef.current;
        try {
          if (stream && stream.getTracks().length > 0) {
            call.answer(stream);
          } else {
            call.answer();
          }
        } catch {
          // ignore answer error
        }
        attachMediaConnection(call);
      });
    },
    [attachDataConnection, attachMediaConnection, promoteOutgoingToRoom, shouldRejectDuplicateCall]
  );

  // Join an existing room code as a guest (with clean retries while host spins up)
  const joinRoomAsGuest = useCallback(
    async (
      codeRaw: string,
      callType: 'video' | 'audio' = 'video',
      maxRetries = 12,
      preferViewer = false,
      historyMeta?: { label: string; code: string; kind: CallHistoryEntry['kind']; isDirect?: boolean }
    ) => {
      const code = normalizeCode(codeRaw);
      if (!code) {
        setErrorText('Enter a valid room code.');
        return;
      }
      cleanupCallSession(false);
      const token = sessionTokenRef.current;
      callHistoryMetaRef.current = historyMeta || null;
      if (preferViewer) {
        setMyRole('viewer');
        myRoleRef.current = 'viewer';
      } else {
        setMyRole('speaker');
        myRoleRef.current = 'speaker';
      }

      setShowNewCallPanel(false);
      setActiveCode(code);
      activeCodeRef.current = code;
      setActiveCallType(callType);
      activeCallTypeRef.current = callType;
      setIsHost(false);
      isHostRef.current = false;
      setErrorText(null);
      setStatusText('Connecting to room…');
      setMode('room');
      modeRef.current = 'room';

      if (!preferViewer) {
        await acquireMediaForCallQuick(callType);
      }
      if (sessionTokenRef.current !== token) return;

      const guestId = `${GUEST_PREFIX}${generateCode(8)}`;
      const guestPeer = new Peer(guestId, PEER_OPTIONS);
      callPeerRef.current = guestPeer;
      wireCallPeerHandlers(guestPeer, false);
      subscribeCallSse(guestPeer, false, token);

      const hostId = `${ROOM_PREFIX}${code}`;

      const attemptConnectToHost = (isRetry = false) => {
        if (sessionTokenRef.current !== token || guestPeer.destroyed) return;
        setStatusText(isRetry ? 'Waiting for host to open room…' : 'Joining FaceTime…');

        if (stalledAttemptTimerRef.current !== null) {
          window.clearTimeout(stalledAttemptTimerRef.current);
          stalledAttemptTimerRef.current = null;
        }

        if (isRetry) {
          const oldDc = dataConnsRef.current.get(hostId);
          if (oldDc && !oldDc.open) {
            try {
              oldDc.close();
            } catch {
              // ignore
            }
            dataConnsRef.current.delete(hostId);
          }
          const oldMc = mediaConnsRef.current.get(hostId);
          if (oldMc && !remoteStreamsRef.current.has(hostId)) {
            try {
              oldMc.close();
            } catch {
              // ignore
            }
            mediaConnsRef.current.delete(hostId);
          }
        }

        try {
          if (!dataConnsRef.current.get(hostId)?.open) {
            const conn = guestPeer.connect(hostId, { reliable: true, serialization: 'json' });
            attachDataConnection(guestPeer, conn, false);
          }
        } catch {
          // ignore
        }

        // Send immediate SSE 'join' alongside DataConnection so host gets roster/media rolling fast
        if (guestPeer.id) {
          void postFtSignal(hostId, guestPeer.id, { type: 'join', peerId: guestPeer.id, meta: getLocalMeta() });
        }

        // If DataConnection takes >1.4s or we're retrying, also kick off direct MediaConnection
        if (isRetry && !preferViewer && localStreamRef.current && localStreamRef.current.getTracks().length > 0) {
          callRemotePeer(guestPeer, hostId);
        }

        // Stalled-ICE watchdog: retry cleanly if neither DataConnection nor MediaConnection connects within 4s
        stalledAttemptTimerRef.current = window.setTimeout(() => {
          stalledAttemptTimerRef.current = null;
          if (sessionTokenRef.current !== token || guestPeer.destroyed) return;
          const dcOpen = Boolean(dataConnsRef.current.get(hostId)?.open);
          const mcState = mediaConnsRef.current.get(hostId)?.peerConnection?.connectionState;
          const hasRemote = remoteStreamsRef.current.has(hostId) || peerMetasRef.current.has(hostId);
          if (dcOpen || mcState === 'connected' || hasRemote) return;
          if (joinAttemptRef.current < maxRetries) {
            joinAttemptRef.current += 1;
            attemptConnectToHost(true);
          } else {
            setErrorText(`No active call found for code ${formatCode(code).toUpperCase()}. Ask the host to keep FaceTime open.`);
            setStatusText('');
          }
        }, 4000);
      };

      guestPeer.on('open', () => {
        attemptConnectToHost(false);
      });

      guestPeer.on('disconnected', () => {
        if (sessionTokenRef.current === token && !guestPeer.destroyed) {
          try {
            guestPeer.reconnect();
          } catch {
            // ignore
          }
        }
      });

      guestPeer.on('error', (err) => {
        if (sessionTokenRef.current !== token) return;
        if (err.type === 'peer-unavailable') {
          if (dataConnsRef.current.get(hostId)?.open) return;
          if (stalledAttemptTimerRef.current !== null) {
            window.clearTimeout(stalledAttemptTimerRef.current);
            stalledAttemptTimerRef.current = null;
          }
          if (joinAttemptRef.current < maxRetries) {
            joinAttemptRef.current += 1;
            if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
            setStatusText('Connecting to host…');
            retryTimerRef.current = window.setTimeout(() => {
              attemptConnectToHost(true);
            }, 900);
            return;
          }
        }
        if (
          (err.type === 'network' || err.type === 'socket-error' || err.type === 'server-error') &&
          !guestPeer.destroyed
        ) {
          setStatusText('Reconnecting…');
          try {
            if (guestPeer.disconnected) guestPeer.reconnect();
          } catch {
            // ignore
          }
          return;
        }
        const msg =
          err.type === 'peer-unavailable'
            ? `No active call found for code ${formatCode(code).toUpperCase()}. Ask the host to keep FaceTime open.`
            : `Connection error (${err.type}).`;
        setErrorText(msg);
        setStatusText('');
      });
    },
    [
      acquireMediaForCallQuick,
      attachDataConnection,
      callRemotePeer,
      cleanupCallSession,
      getLocalMeta,
      subscribeCallSse,
      wireCallPeerHandlers,
    ]
  );

  // Host a FaceTime room using a short code (falls back gracefully to joining if code is already hosted)
  const hostRoom = useCallback(
    async (
      codeRaw?: string,
      callType: 'video' | 'audio' = 'video',
      startInEventMode = false,
      options?: {
        autoCopy?: boolean;
        historyMeta?: { label: string; code: string; kind: CallHistoryEntry['kind']; isDirect?: boolean };
      }
    ) => {
      const code = normalizeCode(codeRaw || generateCode(6));
      cleanupCallSession(false);
      const token = sessionTokenRef.current;
      callHistoryMetaRef.current = options?.historyMeta || null;

      setShowNewCallPanel(false);
      setActiveCode(code);
      activeCodeRef.current = code;
      setActiveCallType(callType);
      activeCallTypeRef.current = callType;
      setIsHost(true);
      isHostRef.current = true;
      setMyRole('host');
      myRoleRef.current = 'host';
      setEventMode(startInEventMode);
      eventModeRef.current = startInEventMode;
      setTotalParticipants(1);
      totalParticipantsRef.current = 1;
      setErrorText(null);
      setStatusText('Creating room code…');
      setMode('room');
      modeRef.current = 'room';

      await acquireMediaForCallQuick(callType);
      if (sessionTokenRef.current !== token) return;

      const roomPeer = new Peer(`${ROOM_PREFIX}${code}`, PEER_OPTIONS);
      callPeerRef.current = roomPeer;
      wireCallPeerHandlers(roomPeer, true);
      subscribeCallSse(roomPeer, true, token);

      roomPeer.on('open', () => {
        if (sessionTokenRef.current !== token) return;
        setStatusText('');
        if (options?.autoCopy !== false) {
          const displayCode = formatCode(code).toUpperCase();
          void copyText(displayCode, 'active-code', `Code ${displayCode} copied — share to call together`);
        }
      });

      roomPeer.on('disconnected', () => {
        if (sessionTokenRef.current === token && !roomPeer.destroyed) {
          try {
            roomPeer.reconnect();
          } catch {
            // ignore
          }
        }
      });

      roomPeer.on('error', (err) => {
        if (sessionTokenRef.current !== token) return;
        if (err.type === 'unavailable-id') {
          try {
            roomPeer.destroy();
          } catch {
            // ignore
          }
          callPeerRef.current = null;
          void joinRoomAsGuest(code, callType);
          return;
        }
        if (
          (err.type === 'network' || err.type === 'socket-error' || err.type === 'server-error') &&
          !roomPeer.destroyed
        ) {
          setStatusText('Reconnecting room…');
          try {
            if (roomPeer.disconnected) roomPeer.reconnect();
          } catch {
            // ignore
          }
          return;
        }
        setErrorText(`Unable to start room (${err.type}).`);
        setStatusText('');
      });
    },
    [acquireMediaForCallQuick, cleanupCallSession, copyText, joinRoomAsGuest, subscribeCallSse, wireCallPeerHandlers]
  );

  // Ring another user directly using their personal FaceTime ID
  const startDirectCall = useCallback(
    async (targetRaw: string, callType: 'video' | 'audio') => {
      const code = normalizeCode(targetRaw);
      if (!code) {
        setErrorText('Enter a FaceTime ID or room code.');
        return;
      }
      if (code === personalCode) {
        toast('That is your own FaceTime ID — share it with a friend to call together.');
        return;
      }

      const p = personalPeerRef.current;
      if (!p || p.destroyed) {
        setErrorText('FaceTime signaling is still connecting. Try again in a moment.');
        return;
      }

      cleanupCallSession(false);
      const token = sessionTokenRef.current;
      const roomCode = generateCode(6);
      outgoingRingCodeRef.current = roomCode;
      outgoingTargetInfoRef.current = { code, callType };
      outgoingSseDeliveredRef.current = false;

      setShowNewCallPanel(false);
      setErrorText(null);
      setActiveCode(roomCode);
      activeCodeRef.current = roomCode;
      setActiveCallType(callType);
      activeCallTypeRef.current = callType;
      setIsHost(true);
      isHostRef.current = true;
      setMyRole('host');
      myRoleRef.current = 'host';
      setOutgoingTarget({ code, name: formatCode(code) });
      setStatusText('Calling…');
      setMode('outgoing');
      modeRef.current = 'outgoing';
      ringtoneRef.current?.start('outgoing');

      // Kick off local camera/mic without blocking call setup
      void acquireMediaForCallQuick(callType);

      // Pre-open the destination room Peer right away so answering is instant with zero peer-unavailable races
      const roomPeer = new Peer(`${ROOM_PREFIX}${roomCode}`, PEER_OPTIONS);
      callPeerRef.current = roomPeer;
      wireCallPeerHandlers(roomPeer, true);
      subscribeCallSse(roomPeer, true, token);
      roomPeer.on('disconnected', () => {
        if (sessionTokenRef.current === token && !roomPeer.destroyed) {
          try {
            roomPeer.reconnect();
          } catch {
            // ignore
          }
        }
      });
      roomPeer.on('error', (err) => {
        if (sessionTokenRef.current !== token) return;
        if (
          (err.type === 'network' || err.type === 'socket-error' || err.type === 'server-error') &&
          !roomPeer.destroyed
        ) {
          try {
            if (roomPeer.disconnected) roomPeer.reconnect();
          } catch {
            // ignore
          }
          return;
        }
        if (modeRef.current === 'room') {
          setErrorText(`Connection error (${err.type}).`);
          setStatusText('');
        }
      });

      const targetDirectId = `${DIRECT_PREFIX}${code}`;
      const ringMsg: SignalMessage = {
        type: 'ring',
        fromPeerId: `${DIRECT_PREFIX}${personalCode}`,
        fromName: displayNameRef.current,
        callType,
        code: roomCode,
      };

      // Send instant SSE ring in parallel with PeerJS WebRTC DataConnection
      void postFtSignal(targetDirectId, `${DIRECT_PREFIX}${personalCode}`, ringMsg).then((delivered) => {
        if (sessionTokenRef.current !== token) return;
        if (delivered) {
          outgoingSseDeliveredRef.current = true;
          if (modeRef.current === 'outgoing') setStatusText('Ringing…');
        }
      });

      if (directTimeoutRef.current !== null) window.clearTimeout(directTimeoutRef.current);
      directTimeoutRef.current = window.setTimeout(() => {
        if (modeRef.current === 'outgoing' && sessionTokenRef.current === token) {
          cleanupCallSession(false);
          setErrorText(`No answer from ${formatCode(code)}.`);
        }
      }, 35000);

      // Wait for personalPeer WebSocket to be OPEN before calling p.connect() so PeerJS never drops the OFFER silently
      const ready = await waitForPeerOpen(p, 5000);
      if (sessionTokenRef.current !== token || modeRef.current !== 'outgoing') return;
      if (!ready || p.destroyed || !p.open) {
        if (!outgoingSseDeliveredRef.current) {
          cleanupCallSession(false);
          setErrorText('FaceTime signaling is reconnecting. Please try again.');
        }
        return;
      }

      const conn = p.connect(targetDirectId, { reliable: true, serialization: 'json' });
      outgoingConnRef.current = conn;

      conn.on('open', () => {
        if (sessionTokenRef.current !== token || outgoingConnRef.current !== conn) return;
        if (modeRef.current === 'outgoing') setStatusText('Ringing…');
        try {
          conn.send(ringMsg);
        } catch {
          // ignore
        }
      });

      conn.on('data', (raw) => {
        if (sessionTokenRef.current !== token) return;
        handleDirectSignal(raw as SignalMessage, conn.peer, conn);
      });

      conn.on('close', () => {
        if (sessionTokenRef.current === token && modeRef.current === 'outgoing' && outgoingConnRef.current === conn) {
          outgoingConnRef.current = null;
          // Keep ringing over SSE/roomPeer if SSE delivered the ring; only abort if nothing else can carry accept
          if (!outgoingSseDeliveredRef.current) {
            cleanupCallSession(false);
            setErrorText(`${formatCode(code)} disconnected.`);
          }
        }
      });

      conn.on('error', () => {
        if (sessionTokenRef.current === token && modeRef.current === 'outgoing' && outgoingConnRef.current === conn) {
          outgoingConnRef.current = null;
          if (!outgoingSseDeliveredRef.current) {
            cleanupCallSession(false);
            setErrorText(`${formatCode(code)} is not online on FaceTime right now.`);
          }
        }
      });
    },
    [
      acquireMediaForCallQuick,
      cleanupCallSession,
      handleDirectSignal,
      personalCode,
      subscribeCallSse,
      toast,
      wireCallPeerHandlers,
    ]
  );

  const cancelOutgoingCall = useCallback(() => {
    const outInfo = outgoingTargetInfoRef.current;
    cleanupCallSession(false);
    if (outInfo) {
      pushHistory({
        label: formatCode(outInfo.code),
        code: outInfo.code,
        kind: 'outgoing',
        isDirect: true,
        mediaType: outInfo.callType,
        timestamp: Date.now(),
      });
    }
  }, [cleanupCallSession, pushHistory]);

  const acceptIncomingCall = useCallback(async () => {
    const ring = incomingRingRef.current || incomingRing;
    if (!ring) return;
    ringtoneRef.current?.stop();

    const myDirectId = `${DIRECT_PREFIX}${personalCode}`;
    const acceptMsg: SignalMessage = {
      type: 'ring-accept',
      peerId: myDirectId,
      name: displayNameRef.current,
      code: ring.code,
    };

    if (ring.fromPeerId) {
      void postFtSignal(ring.fromPeerId, myDirectId, acceptMsg);
    }

    const inConn = incomingConnRef.current;
    incomingConnRef.current = null;
    incomingRingRef.current = null;
    setIncomingRing(null);

    if (inConn) {
      try {
        if (inConn.open) {
          inConn.send(acceptMsg);
          window.setTimeout(() => {
            try {
              inConn.close();
            } catch {
              // ignore
            }
          }, 400);
        }
      } catch {
        // ignore
      }
    }

    const callerCode = ring.fromPeerId.startsWith(DIRECT_PREFIX)
      ? ring.fromPeerId.slice(DIRECT_PREFIX.length)
      : ring.code;
    void joinRoomAsGuest(ring.code, ring.callType, 12, false, {
      label: ring.fromName,
      code: callerCode,
      kind: 'incoming',
      isDirect: ring.fromPeerId.startsWith(DIRECT_PREFIX),
    });
  }, [incomingRing, joinRoomAsGuest, personalCode]);

  const declineIncomingCall = useCallback(() => {
    ringtoneRef.current?.stop();
    const ring = incomingRingRef.current || incomingRing;
    const myDirectId = `${DIRECT_PREFIX}${personalCode}`;
    if (ring) {
      if (ring.fromPeerId) {
        void postFtSignal(ring.fromPeerId, myDirectId, { type: 'ring-decline', code: ring.code });
      }
      pushHistory({
        label: ring.fromName,
        code: ring.code,
        kind: 'missed',
        mediaType: ring.callType,
        timestamp: Date.now(),
      });
    }
    const inConn = incomingConnRef.current;
    incomingConnRef.current = null;
    incomingRingRef.current = null;
    setIncomingRing(null);
    setMode('lobby');
    modeRef.current = 'lobby';
    if (inConn) {
      try {
        if (inConn.open) {
          inConn.send({ type: 'ring-decline', code: ring?.code } satisfies SignalMessage);
          window.setTimeout(() => {
            try {
              inConn.close();
            } catch {
              // ignore
            }
          }, 250);
        }
      } catch {
        // ignore
      }
    }
  }, [incomingRing, personalCode, pushHistory]);

  // Auto-join when launched with ?facetime=<code> deep link
  useEffect(() => {
    if (!initialRoomCode) return;
    const token = `${initialRoomCode}-${initialRoomSeq ?? 0}`;
    if (handledInitialSeqRef.current === token) return;
    handledInitialSeqRef.current = token;
    void joinRoomAsGuest(initialRoomCode, 'video');
  }, [initialRoomCode, initialRoomSeq, joinRoomAsGuest]);

  const replaceOutboundTrack = useCallback((kind: 'audio' | 'video', track: MediaStreamTrack | null) => {
    if (!track) return;
    mediaConnsRef.current.forEach((mc) => {
      const pc = mc.peerConnection;
      if (!pc) return;
      const sender =
        pc.getSenders().find((s) => s.track?.kind === kind) ||
        pc.getTransceivers().find((t) => t.receiver.track?.kind === kind)?.sender;
      if (sender) {
        void sender.replaceTrack(track).catch(() => undefined);
      }
    });
  }, []);

  const handleToggleMute = useCallback(async () => {
    const cam = cameraStreamRef.current;
    const active = localStreamRef.current;
    const hasAudio =
      Boolean(cam?.getAudioTracks().some((t) => t.readyState === 'live')) ||
      Boolean(active?.getAudioTracks().some((t) => t.readyState === 'live'));
    if (!hasAudio) {
      const stream = await acquireCamera();
      if (!stream) return;
      if (cameraStreamRef.current && cameraStreamRef.current !== stream) {
        stopStream(cameraStreamRef.current);
      }
      cameraStreamRef.current = stream;
      localStreamRef.current = stream;
      setCameraStream(stream);
      setLocalStream(stream);
      setIsMuted(stream.getAudioTracks().length === 0);
      isMutedRef.current = stream.getAudioTracks().length === 0;
      setIsVideoOff(stream.getVideoTracks().length === 0);
      isVideoOffRef.current = stream.getVideoTracks().length === 0;
      syncNewLocalStreamToPeers(stream);
      return;
    }
    const nextMuted = !isMutedRef.current;
    cam?.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    active?.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setIsMuted(nextMuted);
    isMutedRef.current = nextMuted;
    syncLocalMetaToPeers();
  }, [acquireCamera, syncLocalMetaToPeers, syncNewLocalStreamToPeers]);

  const handleToggleVideo = useCallback(async () => {
    const cam = cameraStreamRef.current;
    const hasVideo = Boolean(cam?.getVideoTracks().some((t) => t.readyState === 'live'));
    if (!cam || !hasVideo) {
      cameraUnavailableRef.current = false;
      const stream = await acquireCamera();
      if (!stream) return;
      if (cameraStreamRef.current && cameraStreamRef.current !== stream) {
        stopStream(cameraStreamRef.current);
      }
      cameraStreamRef.current = stream;
      localStreamRef.current = stream;
      setCameraStream(stream);
      setLocalStream(stream);
      const vOff = stream.getVideoTracks().length === 0;
      const aOff = stream.getAudioTracks().length === 0;
      setIsVideoOff(vOff);
      isVideoOffRef.current = vOff;
      setIsMuted(aOff);
      isMutedRef.current = aOff;
      syncNewLocalStreamToPeers(stream);
      return;
    }
    const nextOff = !isVideoOffRef.current;
    cam.getVideoTracks().forEach((t) => {
      t.enabled = !nextOff;
    });
    if (!isScreenSharingRef.current) {
      localStreamRef.current?.getVideoTracks().forEach((t) => {
        t.enabled = !nextOff;
      });
    }
    setIsVideoOff(nextOff);
    isVideoOffRef.current = nextOff;
    if (!nextOff && !isScreenSharingRef.current) {
      // Ensure peers that previously negotiated without a video sender receive our video track immediately
      syncNewLocalStreamToPeers(cam);
    } else {
      syncLocalMetaToPeers();
    }
  }, [acquireCamera, syncLocalMetaToPeers, syncNewLocalStreamToPeers]);

  const replaceOutboundVideoTrack = useCallback(
    (track: MediaStreamTrack | null) => replaceOutboundTrack('video', track),
    [replaceOutboundTrack]
  );

  const stopScreenShare = useCallback(() => {
    if (!screenStreamRef.current) return;
    stopStream(screenStreamRef.current);
    screenStreamRef.current = null;
    setIsScreenSharing(false);
    isScreenSharingRef.current = false;

    const cam = cameraStreamRef.current;
    const hasCamVideo = Boolean(cam?.getVideoTracks().some((t) => t.readyState === 'live'));
    const restoreOff = !hasCamVideo || wasVideoOffBeforeShareRef.current;
    setIsVideoOff(restoreOff);
    isVideoOffRef.current = restoreOff;

    if (cam) {
      const camVideo = cam.getVideoTracks()[0];
      if (camVideo) {
        camVideo.enabled = !restoreOff;
        replaceOutboundVideoTrack(camVideo);
      }
      localStreamRef.current = cam;
      setLocalStream(cam);
    } else {
      localStreamRef.current = null;
      setLocalStream(null);
    }
    syncLocalMetaToPeers();
  }, [replaceOutboundVideoTrack, syncLocalMetaToPeers]);

  const handleToggleScreenShare = useCallback(async () => {
    if (isScreenSharingRef.current) {
      stopScreenShare();
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      toast('Screen sharing is not supported in this browser.');
      return;
    }
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) {
        stopStream(displayStream);
        return;
      }
      wasVideoOffBeforeShareRef.current = isVideoOffRef.current;
      screenStreamRef.current = displayStream;
      setIsScreenSharing(true);
      isScreenSharingRef.current = true;
      setIsVideoOff(false);
      isVideoOffRef.current = false;

      const audioTracks = cameraStreamRef.current?.getAudioTracks().filter((t) => t.readyState === 'live') || [];
      const combined = new MediaStream([screenTrack, ...audioTracks]);
      localStreamRef.current = combined;
      setLocalStream(combined);
      // syncNewLocalStreamToPeers replaces video sender where available and renegotiates if peer had audio-only
      syncNewLocalStreamToPeers(combined);

      screenTrack.onended = () => {
        stopScreenShare();
      };
    } catch {
      // user canceled screen picker
    }
  }, [stopScreenShare, syncNewLocalStreamToPeers, toast]);

  const handleSwitchCamera = useCallback(async () => {
    if (videoDevices.length < 2) {
      toast('Only one camera detected.');
      return;
    }
    const nextIdx = (activeDeviceIdx + 1) % videoDevices.length;
    const nextDevice = videoDevices[nextIdx];
    const nextStream = await acquireCamera({ deviceId: nextDevice.deviceId });
    if (!nextStream) return;
    stopStream(cameraStreamRef.current);
    cameraStreamRef.current = nextStream;
    setCameraStream(nextStream);
    setActiveDeviceIdx(nextIdx);
    nextStream.getAudioTracks().forEach((t) => {
      t.enabled = !isMutedRef.current;
    });
    if (!isScreenSharingRef.current) {
      nextStream.getVideoTracks().forEach((t) => {
        t.enabled = !isVideoOffRef.current;
      });
      localStreamRef.current = nextStream;
      setLocalStream(nextStream);
      replaceOutboundTrack('video', nextStream.getVideoTracks()[0] || null);
      replaceOutboundTrack('audio', nextStream.getAudioTracks()[0] || null);
    } else {
      replaceOutboundTrack('audio', nextStream.getAudioTracks()[0] || null);
    }
    toast(nextDevice.label || `Camera ${nextIdx + 1}`);
  }, [acquireCamera, activeDeviceIdx, replaceOutboundTrack, toast, videoDevices]);

  const handleSaveName = () => {
    const cleaned = nameDraft.trim().slice(0, 32) || defaultName || 'macworld';
    setDisplayName(cleaned);
    displayNameRef.current = cleaned;
    setNameDraft(cleaned);
    setEditingName(false);
    try {
      localStorage.setItem(NAME_KEY, cleaned);
    } catch {
      // ignore
    }
    syncLocalMetaToPeers();
  };

  const handleToggleRaiseHand = useCallback(() => {
    const next = !handRaisedRef.current;
    setHandRaised(next);
    handRaisedRef.current = next;
    const peer = callPeerRef.current;
    if (peer?.id) {
      broadcastSignal({
        type: 'raise-hand',
        peerId: peer.id,
        raised: next,
        name: displayNameRef.current,
      });
    }
    syncLocalMetaToPeers();
  }, [broadcastSignal, syncLocalMetaToPeers]);

  const handleSetParticipantRole = useCallback(
    (targetPeerId: string, role: RoomRole) => {
      if (!isHostRef.current) return;
      const peer = callPeerRef.current;
      const conn = dataConnsRef.current.get(targetPeerId);
      const prev = peerMetasRef.current.get(targetPeerId);
      const updatedMeta: PeerMeta = {
        name: prev?.name || 'Speaker',
        videoOff: prev?.videoOff ?? false,
        muted: prev?.muted ?? false,
        screenSharing: prev?.screenSharing ?? false,
        receiveOnly: role === 'viewer',
        role,
        handRaised: false,
      };
      peerMetasRef.current.set(targetPeerId, updatedMeta);
      if (conn?.open) {
        try {
          conn.send({ type: 'set-role', role } satisfies SignalMessage);
        } catch {
          // ignore
        }
      }
      if (role === 'speaker') {
        upsertRemote(targetPeerId, {
          name: updatedMeta.name,
          role: 'speaker',
          handRaised: false,
          receiveOnly: false,
        });
        if (peer && conn?.open) {
          const members: Array<{ peerId: string; meta: PeerMeta }> = [
            { peerId: peer.id, meta: getLocalMeta() },
          ];
          dataConnsRef.current.forEach((otherConn, otherId) => {
            const m = peerMetasRef.current.get(otherId);
            if (otherId !== targetPeerId && otherConn.open && m?.role !== 'viewer') {
              members.push({
                peerId: otherId,
                meta: m || {
                  name: 'Participant',
                  videoOff: false,
                  muted: false,
                  screenSharing: false,
                  role: 'speaker',
                },
              });
            }
          });
          try {
            conn.send({
              type: 'roster',
              members,
              eventMode: eventModeRef.current,
              totalCount: 1 + dataConnsRef.current.size,
            } satisfies SignalMessage);
          } catch {
            // ignore
          }
          broadcastSignal({ type: 'peer-joined', peerId: targetPeerId, meta: updatedMeta }, targetPeerId);
        }
      } else {
        setRemotes((list) => list.filter((r) => r.peerId !== targetPeerId));
        broadcastSignal({ type: 'peer-left', peerId: targetPeerId }, targetPeerId);
      }
      scheduleStatsBroadcast();
    },
    [broadcastSignal, getLocalMeta, scheduleStatsBroadcast, upsertRemote]
  );

  const handleMuteAll = useCallback(() => {
    if (!isHostRef.current) return;
    broadcastSignal({ type: 'force-mute' });
    toast('Muted all participants.');
  }, [broadcastSignal, toast]);

  const handleToggleEventMode = useCallback(() => {
    if (!isHostRef.current) return;
    const next = !eventModeRef.current;
    setEventMode(next);
    eventModeRef.current = next;
    scheduleStatsBroadcast();
    toast(next ? 'Large Event Stage Mode enabled (relay tree active)' : 'Standard Group Call Mode enabled');
  }, [scheduleStatsBroadcast, toast]);

  const todayHistory = useMemo(() => history.filter((h) => isToday(h.timestamp)), [history]);
  const earlierHistory = useMemo(() => history.filter((h) => !isToday(h.timestamp)), [history]);

  const spotlightPeer = useMemo(() => {
    if (remotes.length === 0) return null;
    if (focusedPeerId) {
      const found = remotes.find((r) => r.peerId === focusedPeerId);
      if (found) return found;
    }
    return remotes.find((r) => r.screenSharing) || remotes.find((r) => r.speaking) || remotes[0];
  }, [focusedPeerId, remotes]);

  const displayRoomCode = activeCode ? formatCode(activeCode).toUpperCase() : '';

  const renderHistoryRow = (item: CallHistoryEntry) => {
    const Icon =
      item.kind === 'incoming'
        ? PhoneIncoming
        : item.kind === 'missed'
        ? PhoneMissed
        : item.kind === 'link'
        ? Hash
        : PhoneOutgoing;
    return (
      <div
        key={item.id}
        className="group flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
        onClick={() => {
          if (item.isDirect) void startDirectCall(item.code, item.mediaType);
          else if (item.kind === 'link') void hostRoom(item.code, item.mediaType);
          else void joinRoomAsGuest(item.code, item.mediaType);
        }}
      >
        <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center shrink-0">
          {item.kind === 'link' ? (
            <Hash className="w-4 h-4 text-white/80" />
          ) : (
            <Icon className={`w-4 h-4 ${item.kind === 'missed' ? 'text-[#ff453a]' : 'text-[#30d158]'}`} />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div
            className={`text-[13px] font-medium truncate leading-tight ${
              item.kind === 'link' ? 'font-mono uppercase tracking-wider' : ''
            } ${item.kind === 'missed' ? 'text-[#ff453a]' : 'text-white'}`}
          >
            {item.label}
          </div>
          <div className="text-[11px] text-white/50 truncate mt-0.5 flex items-center gap-1">
            {item.mediaType === 'video' ? 'FaceTime Video' : 'FaceTime Audio'}
            {item.durationSec !== undefined && item.durationSec > 0 ? ` · ${formatDuration(item.durationSec)}` : ''}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[11px] text-white/40 group-hover:hidden tabular-nums">
            {formatCallTime(item.timestamp)}
          </span>
          <button
            type="button"
            title="Delete"
            onClick={(e) => {
              e.stopPropagation();
              removeHistoryEntry(item.id);
            }}
            className="hidden group-hover:flex p-1 rounded hover:bg-white/15 text-white/55 hover:text-[#ff453a]"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="@container w-full h-full flex bg-[#000000] text-white overflow-hidden select-none relative">
      {/* Left macOS FaceTime Translucent Sidebar */}
      <aside className="w-[224px] @[780px]:w-[264px] shrink-0 h-full bg-[#1c1c1e]/95 backdrop-blur-2xl border-r border-white/10 flex flex-col z-10">
        {/* Overlay Titlebar Drag Region (clears macOS traffic lights at left-14 top-13) */}
        <div
          data-window-drag-handle
          className="h-[42px] shrink-0 flex items-center justify-end px-3"
        >
          <span className="text-[11px] text-white/45 font-medium tracking-wide">
            {personalOnline ? 'Online' : 'Connecting'}
          </span>
        </div>

        {/* Primary Action Buttons matching macOS FaceTime */}
        <div className="px-3 pb-3 grid grid-cols-2 gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void hostRoom()}
            className="h-[58px] rounded-[12px] bg-white/12 hover:bg-white/20 active:scale-[0.98] transition-all flex flex-col items-center justify-center gap-1 text-[11.5px] font-medium text-white border border-white/8"
          >
            <Hash className="w-4 h-4 text-white/90" strokeWidth={2.2} />
            <span>Create Code</span>
          </button>
          <button
            type="button"
            onClick={() => setShowNewCallPanel((v) => !v)}
            className="h-[58px] rounded-[12px] bg-[#28cd41] hover:bg-[#32d74b] active:scale-[0.98] transition-all flex flex-col items-center justify-center gap-1 text-[11.5px] font-semibold text-white shadow-[0_2px_10px_rgba(40,205,65,0.35)]"
          >
            <Video className="w-4 h-4 fill-white/20" strokeWidth={2.2} />
            <span>Join Code</span>
          </button>
        </div>

        {/* Inline Join by Code / Direct Call Drawer */}
        {showNewCallPanel && (
          <div className="mx-3 mb-3 p-2.5 rounded-xl bg-white/8 border border-white/12 space-y-2 shrink-0">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-semibold text-white/85">Enter Room Code</span>
              <button
                type="button"
                onClick={() => setShowNewCallPanel(false)}
                className="text-white/45 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <input
              type="text"
              value={joinInput}
              onChange={(e) => setJoinInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && joinInput.trim()) {
                  void joinRoomAsGuest(joinInput, 'video');
                }
              }}
              placeholder="ABC-XYZ"
              className="w-full h-9 px-2.5 rounded-lg bg-black/50 border border-white/15 text-[13px] font-mono uppercase tracking-[0.14em] text-center text-white placeholder:text-white/30 focus:outline-none focus:border-[#30d158]"
              autoFocus
            />
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={!joinInput.trim()}
                onClick={() => void joinRoomAsGuest(joinInput, 'video')}
                className="h-7 rounded-lg bg-[#28cd41] hover:bg-[#32d74b] disabled:opacity-40 text-[11.5px] font-semibold text-white flex items-center justify-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Join
              </button>
              <button
                type="button"
                disabled={!joinInput.trim()}
                onClick={() => void startDirectCall(joinInput, 'video')}
                className="h-7 rounded-lg bg-[#0a84ff] hover:bg-[#2b95ff] disabled:opacity-40 text-[11.5px] font-semibold text-white flex items-center justify-center gap-1"
              >
                <Phone className="w-3 h-3" />
                Ring ID
              </button>
            </div>
          </div>
        )}

        {/* Active Room Code Card when in call */}
        {mode === 'room' && activeCode && (
          <div className="mx-3 mb-3 p-2.5 rounded-xl bg-[#28cd41]/15 border border-[#30d158]/35 space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-2 h-2 rounded-full bg-[#30d158] animate-pulse shrink-0" />
                <span className="text-[13px] font-mono font-bold tracking-[0.12em] text-white truncate">
                  {displayRoomCode}
                </span>
              </div>
              <span className="text-[11px] text-white/70 tabular-nums shrink-0">
                {remotes.length + 1} {remotes.length + 1 === 1 ? 'person' : 'people'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void copyText(displayRoomCode, 'sidebar-code', `Code ${displayRoomCode} copied`)}
                className="flex-1 h-7 rounded-lg bg-white/15 hover:bg-white/25 text-[11.5px] font-medium flex items-center justify-center gap-1.5 transition-colors"
              >
                {copiedKey === 'sidebar-code' ? (
                  <Check className="w-3.5 h-3.5 text-[#30d158]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedKey === 'sidebar-code' ? 'Copied' : 'Copy Code'}</span>
              </button>
              <button
                type="button"
                onClick={() => cleanupCallSession(true)}
                className="h-7 px-2.5 rounded-lg bg-[#ff3b30] hover:bg-[#ff4f45] text-[11.5px] font-semibold text-white"
              >
                Leave
              </button>
            </div>
          </div>
        )}

        {/* Quick Profile & Personal FaceTime ID */}
        <div className="mx-3 mb-2 px-2.5 py-2 rounded-xl bg-white/[0.05] border border-white/8 shrink-0">
          <div className="flex items-center gap-2">
            <div
              className={`w-7 h-7 rounded-full bg-gradient-to-br ${avatarColorFor(displayName)} flex items-center justify-center text-[11px] font-semibold shrink-0`}
            >
              {getInitials(displayName)}
            </div>
            <div className="min-w-0 flex-1">
              {editingName ? (
                <input
                  type="text"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onBlur={handleSaveName}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveName();
                    if (e.key === 'Escape') {
                      setNameDraft(displayName);
                      setEditingName(false);
                    }
                  }}
                  className="w-full h-5 px-1.5 rounded bg-black/50 border border-white/25 text-[12px] text-white focus:outline-none"
                  autoFocus
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setNameDraft(displayName);
                    setEditingName(true);
                  }}
                  className="text-[12px] font-semibold text-white hover:text-[#30d158] truncate block max-w-full text-left"
                  title="Click to edit your display name"
                >
                  {displayName}
                </button>
              )}
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="text-[10.5px] text-white/45 font-mono">
                  ID: {formatCode(personalCode)}
                </span>
                <button
                  type="button"
                  onClick={() => void copyText(formatCode(personalCode), 'my-id', 'Your FaceTime ID copied')}
                  className="text-white/45 hover:text-white"
                  title="Copy your FaceTime ID"
                >
                  {copiedKey === 'my-id' ? (
                    <Check className="w-3 h-3 text-[#30d158]" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Scrollable Recents List */}
        <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-3 space-y-3">
          {todayHistory.length > 0 && (
            <div>
              <div className="px-2.5 pb-1 text-[11px] font-semibold text-white/45 uppercase tracking-wider">
                Today
              </div>
              <div className="space-y-0.5">{todayHistory.map(renderHistoryRow)}</div>
            </div>
          )}

          {earlierHistory.length > 0 && (
            <div>
              <div className="px-2.5 pb-1 text-[11px] font-semibold text-white/45 uppercase tracking-wider">
                Earlier
              </div>
              <div className="space-y-0.5">{earlierHistory.map(renderHistoryRow)}</div>
            </div>
          )}

          {history.length === 0 && (
            <div className="h-full flex flex-col items-center justify-center text-center px-5 py-8 text-white/40 gap-2">
              <FaceTimeIcon size={40} className="opacity-70" />
              <div className="text-[12.5px] font-medium text-white/65">No Recent Calls</div>
              <div className="text-[11px] leading-relaxed">
                Click <span className="text-white/80 font-medium">Create Code</span> to start a FaceTime call and share the code with anyone.
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Right Full-Bleed Live Video Stage */}
      <section className="@container flex-1 min-w-0 h-full bg-black relative overflow-hidden flex flex-col">
        {/* Top Invisible Drag Strip */}
        <div data-window-drag-handle className="absolute top-0 left-0 right-0 h-[40px] z-20" />

        {/* Top Floating Status / Room Pill */}
        {(mode === 'room' || errorText || mediaNotice || anyAudioBlocked) && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 pointer-events-none w-[calc(100%-24px)] max-w-[540px]">
            {mode === 'room' && activeCode && (
              <div className="pointer-events-auto flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-[#1c1c1e]/85 backdrop-blur-xl border border-white/12 shadow-xl text-[12px]">
                <span className={`w-2 h-2 rounded-full ${eventMode ? 'bg-[#ffd60a]' : 'bg-[#30d158]'}`} />
                <span className="font-mono font-bold tracking-[0.12em]">{displayRoomCode}</span>
                {eventMode && (
                  <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-[#ffd60a]/20 text-[#ffd60a]">
                    Event
                  </span>
                )}
                <span className="text-white/40">·</span>
                <button
                  type="button"
                  onClick={() => setShowParticipantsPanel((v) => !v)}
                  className="flex items-center gap-1 text-white/80 hover:text-white tabular-nums"
                  title="Participants"
                >
                  <Users className="w-3.5 h-3.5" />
                  {Math.max(remotes.length + 1, totalParticipants).toLocaleString()}
                </button>
                {remotes.length > 0 && (
                  <>
                    <span className="text-white/40">·</span>
                    <span className="text-white/75 tabular-nums">{formatDuration(callSeconds)}</span>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void copyText(displayRoomCode, 'top-code', `Code ${displayRoomCode} copied`)}
                  className="ml-0.5 p-1 rounded-full hover:bg-white/15 text-white/80 hover:text-white transition-colors"
                  title="Copy room code"
                >
                  {copiedKey === 'top-code' ? (
                    <Check className="w-3.5 h-3.5 text-[#30d158]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            )}

            {mode === 'room' && anyAudioBlocked && (
              <button
                type="button"
                onClick={unlockAllRemoteAudio}
                className="pointer-events-auto flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#28cd41] hover:bg-[#32d74b] text-[12px] font-semibold text-white shadow-xl animate-pulse"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Click to enable call audio</span>
              </button>
            )}

            {errorText && (
              <div className="pointer-events-auto flex items-center gap-2 px-3 py-1.5 rounded-2xl bg-[#ff3b30]/85 backdrop-blur-xl border border-white/15 text-[12px] text-white shadow-lg max-w-full">
                <span className="truncate">{errorText}</span>
                <button type="button" onClick={() => setErrorText(null)} className="hover:opacity-75 shrink-0">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {mediaNotice && !errorText && (
              <div className="pointer-events-auto flex items-center gap-2 px-3 py-1 rounded-2xl bg-[#1c1c1e]/85 backdrop-blur-xl border border-white/12 text-[11.5px] text-white/85 shadow-lg max-w-full">
                <span className="truncate">{mediaNotice}</span>
                <button
                  type="button"
                  onClick={() => void handleToggleVideo()}
                  className="text-[#30d158] hover:underline font-medium shrink-0"
                >
                  Retry
                </button>
              </div>
            )}
          </div>
        )}

        {/* Stage Content */}
        <div className="flex-1 min-h-0 relative p-3 flex items-center justify-center">
          {/* LOBBY: Full-bleed live mirrored camera preview */}
          {mode === 'lobby' && (
            <div className="w-full h-full relative rounded-2xl overflow-hidden bg-[#111113]">
              <VideoTile
                stream={localStream}
                name={displayName}
                muted={isMuted}
                videoOff={isVideoOff}
                mirror
                local
                receiveOnly={!localStream}
              />

              {/* Subtle bottom vignette matching macOS FaceTime */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />

              {/* Compact lobby camera/mic + instant code join bar */}
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-1.5 @[520px]:gap-2 px-2.5 @[520px]:px-3 py-2 rounded-2xl bg-[#1c1c1e]/80 backdrop-blur-2xl border border-white/12 shadow-2xl w-max max-w-[calc(100%-20px)]">
                <button
                  type="button"
                  onClick={() => void handleToggleVideo()}
                  title={isVideoOff ? 'Turn Camera On' : 'Turn Camera Off'}
                  className={`w-9 h-9 @[520px]:w-10 @[520px]:h-10 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                    isVideoOff ? 'bg-white text-black' : 'bg-white/15 hover:bg-white/25 text-white'
                  }`}
                >
                  {isVideoOff ? <VideoOff className="w-4 h-4" /> : <Video className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleMute()}
                  title={isMuted ? 'Unmute' : 'Mute'}
                  className={`w-9 h-9 @[520px]:w-10 @[520px]:h-10 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                    isMuted ? 'bg-white text-black' : 'bg-white/15 hover:bg-white/25 text-white'
                  }`}
                >
                  {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
                {videoDevices.length > 1 && (
                  <button
                    type="button"
                    onClick={() => void handleSwitchCamera()}
                    title="Switch Camera"
                    className="w-9 h-9 @[520px]:w-10 @[520px]:h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center shrink-0 transition-colors"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                )}
                <div className="hidden @[520px]:block w-px h-6 bg-white/15 mx-0.5 shrink-0" />
                <input
                  type="text"
                  value={joinInput}
                  onChange={(e) => setJoinInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && joinInput.trim()) {
                      void joinRoomAsGuest(joinInput, 'video');
                    }
                  }}
                  placeholder="Enter code…"
                  className="w-[104px] @[520px]:w-[126px] h-9 px-2.5 @[520px]:px-3 rounded-full bg-black/50 border border-white/15 text-[12px] font-mono uppercase tracking-[0.12em] text-center text-white placeholder:text-white/40 placeholder:tracking-normal placeholder:font-sans focus:outline-none focus:border-[#30d158]"
                />
                <button
                  type="button"
                  disabled={!joinInput.trim()}
                  onClick={() => void joinRoomAsGuest(joinInput, 'video')}
                  className="h-9 px-3 @[520px]:px-3.5 rounded-full bg-white/15 hover:bg-white/25 disabled:opacity-35 text-[12px] font-semibold text-white shrink-0 transition-colors"
                >
                  Join
                </button>
                <button
                  type="button"
                  onClick={() => void hostRoom()}
                  className="h-9 px-3 @[520px]:px-3.5 rounded-full bg-[#28cd41] hover:bg-[#32d74b] text-[12px] font-semibold text-white flex items-center gap-1.5 shrink-0 shadow-md transition-colors whitespace-nowrap"
                >
                  <Hash className="w-3.5 h-3.5" />
                  <span>Create Code</span>
                </button>
              </div>
            </div>
          )}

          {/* OUTGOING RINGING */}
          {mode === 'outgoing' && outgoingTarget && (
            <div className="w-full h-full relative rounded-2xl overflow-hidden bg-[#111113] flex flex-col items-center justify-center">
              <div className="absolute inset-0 opacity-35">
                <VideoTile stream={localStream} name={displayName} videoOff={isVideoOff} mirror local />
              </div>
              <div className="absolute inset-0 bg-black/55 backdrop-blur-xl" />

              <div className="relative z-10 flex flex-col items-center gap-4">
                <div
                  className={`w-24 h-24 rounded-full bg-gradient-to-br ${avatarColorFor(outgoingTarget.name)} flex items-center justify-center text-[32px] font-semibold text-white shadow-2xl ring-2 ring-white/20 animate-pulse`}
                >
                  <User className="w-11 h-11 text-white/90" />
                </div>
                <div className="text-center">
                  <div className="text-[22px] font-semibold tracking-tight">{outgoingTarget.name}</div>
                  <div className="text-[13px] text-white/65 mt-1">{statusText || 'Calling…'}</div>
                </div>
                <button
                  type="button"
                  onClick={cancelOutgoingCall}
                  className="mt-4 w-14 h-14 rounded-full bg-[#ff3b30] hover:bg-[#ff4f45] flex items-center justify-center shadow-xl transition-transform active:scale-95"
                  title="End Call"
                >
                  <PhoneOff className="w-6 h-6 text-white" />
                </button>
              </div>
            </div>
          )}

          {/* INCOMING CALL OVERLAY */}
          {mode === 'incoming' && incomingRing && (
            <div className="w-full h-full relative rounded-2xl overflow-hidden bg-[#111113] flex flex-col items-center justify-center">
              <div className="absolute inset-0 opacity-30">
                <VideoTile stream={localStream} name={displayName} videoOff={isVideoOff} mirror local />
              </div>
              <div className="absolute inset-0 bg-black/60 backdrop-blur-2xl" />

              <div className="relative z-10 flex flex-col items-center gap-5 px-8 py-8 rounded-3xl bg-[#1c1c1e]/80 border border-white/15 shadow-2xl">
                <div
                  className={`w-24 h-24 rounded-full bg-gradient-to-br ${avatarColorFor(incomingRing.fromName)} flex items-center justify-center text-[32px] font-semibold text-white shadow-xl ring-2 ring-[#30d158]/60 animate-pulse`}
                >
                  {getInitials(incomingRing.fromName)}
                </div>
                <div className="text-center">
                  <div className="text-[22px] font-semibold tracking-tight">{incomingRing.fromName}</div>
                  <div className="text-[13px] text-white/65 mt-1">
                    Incoming FaceTime {incomingRing.callType === 'video' ? 'Video' : 'Audio'}…
                  </div>
                </div>
                <div className="flex items-center gap-6 mt-1">
                  <button
                    type="button"
                    onClick={declineIncomingCall}
                    className="flex flex-col items-center gap-1.5 group"
                  >
                    <div className="w-14 h-14 rounded-full bg-[#ff3b30] group-hover:bg-[#ff4f45] flex items-center justify-center shadow-lg transition-transform active:scale-95">
                      <PhoneOff className="w-6 h-6 text-white" />
                    </div>
                    <span className="text-[11.5px] text-white/75">Decline</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void acceptIncomingCall()}
                    className="flex flex-col items-center gap-1.5 group"
                  >
                    <div className="w-14 h-14 rounded-full bg-[#28cd41] group-hover:bg-[#32d74b] flex items-center justify-center shadow-lg transition-transform active:scale-95">
                      <Video className="w-6 h-6 text-white" />
                    </div>
                    <span className="text-[11.5px] text-white/75">Accept</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ACTIVE ROOM / CALL */}
          {mode === 'room' && (
            <div className="w-full h-full relative flex flex-col gap-2.5 pb-[72px]">
              {/* Persistent Remote Audio Output Pool — never unmounts on layout changes */}
              {remotes.map((r) => (
                <RemoteAudioSink
                  key={`audio-${r.peerId}`}
                  peerId={r.peerId}
                  stream={r.stream}
                  streamRev={r.streamRev}
                  speakerMuted={speakerMuted}
                  onRegisterEl={registerAudioEl}
                  onBlockedChange={handleAudioBlockedChange}
                />
              ))}

              {/* Slide-over Participants / Event Stage Drawer */}
              {showParticipantsPanel && (
                <div className="absolute top-2 right-2 bottom-[84px] w-[264px] z-40 rounded-2xl bg-[#1c1c1e]/94 backdrop-blur-2xl border border-white/14 shadow-2xl flex flex-col overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-white/10 flex items-center justify-between">
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold text-white">
                        People ({Math.max(remotes.length + 1, totalParticipants).toLocaleString()})
                      </div>
                      <div className="text-[10.5px] text-white/50">
                        {eventMode ? 'Stage + Relay Tree Event' : 'Group FaceTime'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowParticipantsPanel(false)}
                      className="p-1 rounded-lg hover:bg-white/10 text-white/60 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {isHost && (
                    <div className="px-3 py-2 border-b border-white/10 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleToggleEventMode}
                        className={`flex-1 h-7 px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors ${
                          eventMode
                            ? 'bg-[#ffd60a] text-black'
                            : 'bg-white/12 hover:bg-white/20 text-white'
                        }`}
                      >
                        <Radio className="w-3 h-3" />
                        <span>{eventMode ? 'Event On' : 'Event Mode'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleMuteAll}
                        className="h-7 px-2.5 rounded-lg bg-white/12 hover:bg-white/20 text-[11px] font-medium text-white"
                      >
                        Mute All
                      </button>
                    </div>
                  )}

                  <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1 text-[12px]">
                    <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-white/[0.05]">
                      <div
                        className={`w-6 h-6 rounded-full bg-gradient-to-br ${avatarColorFor(displayName)} flex items-center justify-center text-[10px] font-semibold shrink-0`}
                      >
                        {getInitials(displayName)}
                      </div>
                      <span className="truncate flex-1 font-medium">{displayName} (You)</span>
                      <span className="text-[9.5px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#30d158]/20 text-[#30d158]">
                        {isHost ? 'Host' : myRole}
                      </span>
                    </div>

                    {(audienceList.length > 0 ? audienceList : remotes).map((p) => (
                      <div
                        key={p.peerId}
                        className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/[0.07]"
                      >
                        <div
                          className={`w-6 h-6 rounded-full bg-gradient-to-br ${avatarColorFor(p.name)} flex items-center justify-center text-[10px] font-semibold shrink-0`}
                        >
                          {getInitials(p.name)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-white/90 text-[11.5px] flex items-center gap-1">
                            <span className="truncate">{p.name}</span>
                            {p.handRaised && <Hand className="w-3 h-3 text-[#ffd60a] shrink-0" />}
                          </div>
                          <div className="text-[10px] text-white/45 capitalize">{p.role || 'speaker'}</div>
                        </div>
                        {isHost && eventMode && (
                          <button
                            type="button"
                            onClick={() =>
                              handleSetParticipantRole(p.peerId, p.role === 'viewer' ? 'speaker' : 'viewer')
                            }
                            className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white/12 hover:bg-white/25 text-white shrink-0"
                          >
                            {p.role === 'viewer' ? 'Stage' : 'Audience'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {remotes.length === 0 ? (
                /* Waiting room: self video + share invite card */
                <div className="flex-1 min-h-0 relative rounded-2xl overflow-hidden bg-[#111113]">
                  <VideoTile
                    stream={localStream}
                    name={displayName}
                    muted={isMuted}
                    videoOff={isVideoOff}
                    screenSharing={isScreenSharing}
                    speaking={isLocalSpeaking}
                    mirror={!isScreenSharing}
                    local
                    receiveOnly={!localStream}
                  />
                  <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-3 @[500px]:gap-4 px-4 @[500px]:px-5 py-2.5 @[500px]:py-3 rounded-2xl bg-[#1c1c1e]/85 backdrop-blur-2xl border border-white/14 shadow-2xl w-max max-w-[calc(100%-24px)]">
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-white/60 uppercase tracking-wider truncate">
                        {statusText || 'Share this code to join'}
                      </div>
                      <div className="text-[18px] @[500px]:text-[22px] font-mono font-bold tracking-[0.18em] text-white leading-tight mt-0.5">
                        {displayRoomCode}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyText(displayRoomCode, 'wait-code', `Code ${displayRoomCode} copied`)}
                      className="h-9 px-3.5 rounded-lg bg-[#28cd41] hover:bg-[#32d74b] text-[12px] font-semibold text-white flex items-center gap-1.5 shrink-0"
                    >
                      {copiedKey === 'wait-code' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedKey === 'wait-code' ? 'Copied' : 'Copy Code'}</span>
                    </button>
                  </div>
                </div>
              ) : layoutMode === 'grid' && remotes.length >= 2 ? (
                /* Equal Group Gallery Grid */
                <div
                  className={`flex-1 min-h-0 grid auto-rows-fr gap-2.5 ${
                    remotes.length + 1 <= 2
                      ? 'grid-cols-2'
                      : remotes.length + 1 <= 4
                      ? 'grid-cols-2 grid-rows-2'
                      : 'grid-cols-3'
                  }`}
                >
                  {remotes.map((r) => (
                    <VideoTile
                      key={r.peerId}
                      stream={r.stream}
                      streamRev={r.streamRev}
                      name={r.name}
                      muted={r.muted}
                      videoOff={r.videoOff}
                      screenSharing={r.screenSharing}
                      speaking={r.speaking}
                      receiveOnly={r.receiveOnly}
                      connecting={!r.stream && !r.receiveOnly}
                      onClick={() => {
                        setFocusedPeerId(r.peerId);
                        setLayoutMode('spotlight');
                      }}
                    />
                  ))}
                  <VideoTile
                    stream={localStream}
                    name={displayName}
                    muted={isMuted}
                    videoOff={isVideoOff}
                    screenSharing={isScreenSharing}
                    speaking={isLocalSpeaking}
                    mirror={!isScreenSharing}
                    local
                    receiveOnly={!localStream}
                  />
                </div>
              ) : (
                /* Spotlight Stage + Corner Self PiP + Optional Side/Bottom Strip */
                <div className="flex-1 min-h-0 relative flex flex-col gap-2">
                  <div className="flex-1 min-h-0 relative">
                    {spotlightPeer && (
                      <VideoTile
                        stream={spotlightPeer.stream}
                        streamRev={spotlightPeer.streamRev}
                        name={spotlightPeer.name}
                        muted={spotlightPeer.muted}
                        videoOff={spotlightPeer.videoOff}
                        screenSharing={spotlightPeer.screenSharing}
                        speaking={spotlightPeer.speaking}
                        receiveOnly={spotlightPeer.receiveOnly}
                        connecting={!spotlightPeer.stream && !spotlightPeer.receiveOnly}
                      />
                    )}
                    {/* Authentic macOS corner PiP self preview */}
                    <div className="absolute right-3 bottom-3 w-[124px] h-[80px] @[520px]:w-[164px] @[520px]:h-[104px] z-20 shadow-2xl rounded-xl">
                      <VideoTile
                        stream={localStream}
                        name={displayName}
                        muted={isMuted}
                        videoOff={isVideoOff}
                        screenSharing={isScreenSharing}
                        speaking={isLocalSpeaking}
                        mirror={!isScreenSharing}
                        compact
                        local
                        receiveOnly={!localStream}
                      />
                    </div>
                  </div>

                  {remotes.length > 1 && (
                    <div className="h-[88px] shrink-0 flex items-center justify-center gap-2 overflow-x-auto">
                      {remotes
                        .filter((r) => r.peerId !== spotlightPeer?.peerId)
                        .map((r) => (
                          <div key={r.peerId} className="w-[138px] h-full shrink-0">
                            <VideoTile
                              stream={r.stream}
                              streamRev={r.streamRev}
                              name={r.name}
                              muted={r.muted}
                              videoOff={r.videoOff}
                              screenSharing={r.screenSharing}
                              speaking={r.speaking}
                              compact
                              receiveOnly={r.receiveOnly}
                              onClick={() => setFocusedPeerId(r.peerId)}
                            />
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}

              {/* Floating macOS Dark Glass In-Call Control Bar */}
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 flex flex-wrap items-center justify-center gap-1.5 @[520px]:gap-2 px-2.5 @[520px]:px-3 py-1.5 @[520px]:py-2 rounded-2xl bg-[#1c1c1e]/82 backdrop-blur-2xl border border-white/14 shadow-2xl w-max max-w-[calc(100%-16px)]">
                {myRole !== 'viewer' && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleToggleVideo()}
                      title={isVideoOff ? 'Turn Camera On' : 'Turn Camera Off'}
                      className={`w-9 h-9 @[520px]:w-11 @[520px]:h-11 rounded-full flex items-center justify-center shrink-0 transition-all active:scale-95 ${
                        isVideoOff ? 'bg-white text-black' : 'bg-white/15 hover:bg-white/25 text-white'
                      }`}
                    >
                      {isVideoOff ? <VideoOff className="w-[17px] h-[17px] @[520px]:w-[18px] @[520px]:h-[18px]" /> : <Video className="w-[17px] h-[17px] @[520px]:w-[18px] @[520px]:h-[18px]" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleToggleMute()}
                      title={isMuted ? 'Unmute Mic' : 'Mute Mic'}
                      className={`w-9 h-9 @[520px]:w-11 @[520px]:h-11 rounded-full flex items-center justify-center shrink-0 transition-all active:scale-95 ${
                        isMuted ? 'bg-white text-black' : 'bg-white/15 hover:bg-white/25 text-white'
                      }`}
                    >
                      {isMuted ? <MicOff className="w-[17px] h-[17px] @[520px]:w-[18px] @[520px]:h-[18px]" /> : <Mic className="w-[17px] h-[17px] @[520px]:w-[18px] @[520px]:h-[18px]" />}
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (speakerMuted || anyAudioBlocked) {
                      unlockAllRemoteAudio();
                    } else {
                      setSpeakerMuted(true);
                    }
                  }}
                  title={speakerMuted ? 'Unmute Call Audio (Hear Others)' : 'Mute Call Audio'}
                  className={`w-9 h-9 @[520px]:w-11 @[520px]:h-11 rounded-full flex items-center justify-center shrink-0 transition-all active:scale-95 ${
                    speakerMuted
                      ? 'bg-[#ff9f0a] text-black'
                      : anyAudioBlocked
                      ? 'bg-[#28cd41] text-white animate-pulse'
                      : 'bg-white/15 hover:bg-white/25 text-white'
                  }`}
                >
                  {speakerMuted ? <VolumeX className="w-[17px] h-[17px] @[520px]:w-[18px] @[520px]:h-[18px]" /> : <Volume2 className="w-[17px] h-[17px] @[520px]:w-[18px] @[520px]:h-[18px]" />}
                </button>

                {myRole !== 'viewer' ? (
                  <button
                    type="button"
                    onClick={() => void handleToggleScreenShare()}
                    title={isScreenSharing ? 'Stop Sharing Screen' : 'Share Screen'}
                    className={`w-9 h-9 @[520px]:w-11 @[520px]:h-11 rounded-full flex items-center justify-center shrink-0 transition-all active:scale-95 ${
                      isScreenSharing
                        ? 'bg-[#28cd41] hover:bg-[#32d74b] text-white'
                        : 'bg-white/15 hover:bg-white/25 text-white'
                    }`}
                  >
                    <MonitorUp className="w-[17px] h-[17px] @[520px]:w-[18px] @[520px]:h-[18px]" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleToggleRaiseHand}
                    title={handRaised ? 'Lower Hand' : 'Raise Hand to Speak'}
                    className={`w-9 h-9 @[520px]:w-11 @[520px]:h-11 rounded-full flex items-center justify-center shrink-0 transition-all active:scale-95 ${
                      handRaised
                        ? 'bg-[#ffd60a] text-black'
                        : 'bg-white/15 hover:bg-white/25 text-white'
                    }`}
                  >
                    <Hand className="w-[17px] h-[17px] @[520px]:w-[18px] @[520px]:h-[18px]" />
                  </button>
                )}

                {myRole !== 'viewer' && videoDevices.length > 1 && (
                  <button
                    type="button"
                    onClick={() => void handleSwitchCamera()}
                    title="Switch Camera"
                    className="w-9 h-9 @[520px]:w-11 @[520px]:h-11 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center shrink-0 transition-all active:scale-95"
                  >
                    <RefreshCw className="w-[17px] h-[17px] @[520px]:w-[18px] @[520px]:h-[18px]" />
                  </button>
                )}

                {remotes.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => setLayoutMode((m) => (m === 'grid' ? 'spotlight' : 'grid'))}
                    title={layoutMode === 'grid' ? 'Spotlight View' : 'Grid View'}
                    className={`w-9 h-9 @[520px]:w-11 @[520px]:h-11 rounded-full flex items-center justify-center shrink-0 transition-all active:scale-95 ${
                      layoutMode === 'grid'
                        ? 'bg-white text-black'
                        : 'bg-white/15 hover:bg-white/25 text-white'
                    }`}
                  >
                    {layoutMode === 'grid' ? (
                      <Square className="w-[16px] h-[16px] @[520px]:w-[17px] @[520px]:h-[17px]" />
                    ) : (
                      <Grid className="w-[16px] h-[16px] @[520px]:w-[17px] @[520px]:h-[17px]" />
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowParticipantsPanel((v) => !v)}
                  title="Participants & Event Controls"
                  className={`w-9 h-9 @[520px]:w-11 @[520px]:h-11 rounded-full flex items-center justify-center shrink-0 transition-all active:scale-95 ${
                    showParticipantsPanel
                      ? 'bg-white text-black'
                      : 'bg-white/15 hover:bg-white/25 text-white'
                  }`}
                >
                  <Users className="w-[17px] h-[17px] @[520px]:w-[18px] @[520px]:h-[18px]" />
                </button>

                <button
                  type="button"
                  onClick={() => void copyText(displayRoomCode, 'bar-code', `Code ${displayRoomCode} copied`)}
                  title="Copy Room Code"
                  className="w-9 h-9 @[520px]:w-11 @[520px]:h-11 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center shrink-0 transition-all active:scale-95"
                >
                  {copiedKey === 'bar-code' ? (
                    <Check className="w-[17px] h-[17px] @[520px]:w-[18px] @[520px]:h-[18px] text-[#30d158]" />
                  ) : (
                    <Hash className="w-[17px] h-[17px] @[520px]:w-[18px] @[520px]:h-[18px]" />
                  )}
                </button>

                <div className="hidden @[520px]:block w-px h-7 bg-white/15 mx-0.5 shrink-0" />

                <button
                  type="button"
                  onClick={() => cleanupCallSession(true)}
                  title="End Call"
                  className="w-10 h-9 @[520px]:w-12 @[520px]:h-11 rounded-full bg-[#ff3b30] hover:bg-[#ff4f45] text-white flex items-center justify-center shrink-0 shadow-lg transition-all active:scale-95"
                >
                  <PhoneOff className="w-[18px] h-[18px] @[520px]:w-[19px] @[520px]:h-[19px]" />
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
