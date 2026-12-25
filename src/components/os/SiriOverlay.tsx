import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AppWindow,
  Bell,
  Clock,
  ExternalLink,
  FolderPlus,
  FilePlus,
  Globe,
  Mic,
  MicOff,
  Palette,
  RotateCcw,
  Send,
  Settings2,
  SunMoon,
  Timer,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { SiriMode, SiriOrbIcon, SiriWaveform } from './SiriVisuals';
import { LangCode } from '../../utils/i18n';

export interface SiriAction {
  name: string;
  args: Record<string, unknown>;
}

export interface SiriSource {
  title?: string;
  url: string;
}

export interface SiriOSContext {
  theme: 'light' | 'dark';
  volume: number;
  lang: LangCode;
  username: string;
  openApps: string[];
  desktopIcons: boolean;
  screenSize: string;
  cpuCores: number;
  fileCount: number;
  fileNames: string[];
}

interface SiriMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  actions?: Array<{ label: string; kind: string }>;
  sources?: SiriSource[];
  retryPrompt?: string;
}

interface ActiveTimer {
  id: string;
  label: string;
  endsAt: number;
  remainingSec: number;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

const SIRI_VOICES = ['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir'] as const;
type SiriVoice = (typeof SIRI_VOICES)[number];

interface SiriOverlayProps {
  open: boolean;
  lang: LangCode;
  volume: number;
  osContext: SiriOSContext;
  onClose: () => void;
  onExecuteAction: (action: SiriAction) => { ok: boolean; label: string; kind: string; timer?: { seconds: number; label: string } };
  onTimerFinished: (label: string) => void;
}

function getActionIcon(kind: string) {
  switch (kind) {
    case 'app':
      return <AppWindow className="w-3 h-3 shrink-0" />;
    case 'theme':
      return <SunMoon className="w-3 h-3 shrink-0" />;
    case 'accent':
      return <Palette className="w-3 h-3 shrink-0" />;
    case 'volume':
      return <Volume2 className="w-3 h-3 shrink-0" />;
    case 'folder':
      return <FolderPlus className="w-3 h-3 shrink-0" />;
    case 'file':
      return <FilePlus className="w-3 h-3 shrink-0" />;
    case 'web':
      return <Globe className="w-3 h-3 shrink-0" />;
    case 'timer':
      return <Timer className="w-3 h-3 shrink-0" />;
    case 'notify':
      return <Bell className="w-3 h-3 shrink-0" />;
    default:
      return <Settings2 className="w-3 h-3 shrink-0" />;
  }
}

function formatCountdown(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const SiriOverlay: React.FC<SiriOverlayProps> = ({
  open,
  lang,
  volume,
  osContext,
  onClose,
  onExecuteAction,
  onTimerFinished,
}) => {
  const [messages, setMessages] = useState<SiriMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [interimText, setInterimText] = useState('');
  const [mode, setMode] = useState<SiriMode>('idle');
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('webintosh_siri_voice_enabled') !== '0';
    } catch {
      return true;
    }
  });
  const [selectedVoice, setSelectedVoice] = useState<SiriVoice>(() => {
    try {
      const saved = localStorage.getItem('webintosh_siri_voice') as SiriVoice | null;
      return saved && SIRI_VOICES.includes(saved) ? saved : 'Kore';
    } catch {
      return 'Kore';
    }
  });
  const [micWarning, setMicWarning] = useState<string | null>(null);
  const [timers, setTimers] = useState<ActiveTimer[]>([]);

  const amplitudeRef = useRef(0);
  const panelRef = useRef<HTMLElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micRafRef = useRef<number>(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const finalTranscriptRef = useRef('');
  const wasSubmittedFromSpeechRef = useRef(false);
  const sendMessageRef = useRef<(text: string) => Promise<void>>(async () => {});
  const onTimerFinishedRef = useRef(onTimerFinished);
  onTimerFinishedRef.current = onTimerFinished;

  // Persist voice preferences
  useEffect(() => {
    try {
      localStorage.setItem('webintosh_siri_voice_enabled', voiceEnabled ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [voiceEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem('webintosh_siri_voice', selectedVoice);
    } catch {
      // ignore storage errors
    }
  }, [selectedVoice]);

  // Countdown timer ticker (runs even while Siri panel is closed)
  useEffect(() => {
    if (timers.length === 0) return;
    const interval = window.setInterval(() => {
      const now = Date.now();
      const finished: ActiveTimer[] = [];
      setTimers((prev) => {
        const next: ActiveTimer[] = [];
        for (const t of prev) {
          const rem = Math.ceil((t.endsAt - now) / 1000);
          if (rem <= 0) {
            finished.push(t);
          } else {
            next.push({ ...t, remainingSec: rem });
          }
        }
        return next;
      });
      for (const ft of finished) {
        onTimerFinishedRef.current(ft.label);
      }
    }, 500);
    return () => window.clearInterval(interval);
  }, [timers.length]);

  // Auto-scroll messages when updated
  useEffect(() => {
    if (!open) return;
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, interimText, mode, open]);

  const stopAudioPlayback = useCallback(() => {
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.src = '';
      } catch {
        // ignore
      }
      audioRef.current = null;
    }
    amplitudeRef.current = 0;
  }, []);

  const stopMicMeter = useCallback(() => {
    if (micRafRef.current) {
      window.cancelAnimationFrame(micRafRef.current);
      micRafRef.current = 0;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((tr) => tr.stop());
      micStreamRef.current = null;
    }
    if (micCtxRef.current) {
      micCtxRef.current.close().catch(() => {});
      micCtxRef.current = null;
    }
    amplitudeRef.current = 0;
  }, []);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    stopMicMeter();
  }, [stopMicMeter]);

  // Stop listening/playback if overlay closes
  useEffect(() => {
    if (!open) {
      stopListening();
      stopAudioPlayback();
      abortRef.current?.abort();
      setInterimText('');
      setMode('idle');
    } else {
      window.setTimeout(() => inputRef.current?.focus(), 80);
    }
  }, [open, stopListening, stopAudioPlayback]);

  // Auto-close Siri when pressing anywhere outside the panel
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (target.closest('[data-siri-toggle]')) return;
      onClose();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open, onClose]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopListening();
      stopAudioPlayback();
      abortRef.current?.abort();
    };
  }, [stopListening, stopAudioPlayback]);

  const speakText = useCallback(
    async (text: string) => {
      if (!voiceEnabled || volume <= 0 || !text.trim()) return;
      stopAudioPlayback();
      setMode('speaking');

      try {
        const res = await fetch('/api/siri/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text,
            voice: selectedVoice,
            lang,
          }),
        });
        if (!res.ok) {
          setMode('idle');
          return;
        }
        const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
        if (!data.audioBase64) {
          setMode('idle');
          return;
        }

        const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
        audio.volume = Math.max(0.05, Math.min(1, volume / 100));
        audioRef.current = audio;

        let playing = true;
        audio.onended = () => {
          playing = false;
          if (audioRef.current === audio) audioRef.current = null;
          amplitudeRef.current = 0;
          setMode('idle');
        };
        audio.onerror = () => {
          playing = false;
          if (audioRef.current === audio) audioRef.current = null;
          amplitudeRef.current = 0;
          setMode('idle');
        };

        // Subtle organic amplitude pulse synced with audio playback duration
        const animateSpeak = () => {
          if (!playing || audioRef.current !== audio) return;
          const t = performance.now() / 1000;
          amplitudeRef.current = 0.42 + 0.25 * Math.sin(t * 11) + 0.16 * Math.sin(t * 17.5 + 0.8);
          window.requestAnimationFrame(animateSpeak);
        };

        await audio.play();
        window.requestAnimationFrame(animateSpeak);
      } catch {
        amplitudeRef.current = 0;
        setMode('idle');
      }
    },
    [lang, selectedVoice, stopAudioPlayback, voiceEnabled, volume]
  );

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;

      stopListening();
      stopAudioPlayback();
      abortRef.current?.abort();
      setMicWarning(null);
      setInterimText('');
      setInputText('');

      const userMsg: SiriMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text,
      };

      const historyPayload = messages
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .slice(-8)
        .map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          text: m.text,
        }));

      setMessages((prev) => [...prev, userMsg]);
      setMode('thinking');

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch('/api/siri', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            message: text,
            history: historyPayload,
            context: {
              ...osContext,
              currentTime: new Date().toLocaleString(lang === 'ja' ? 'ja-JP' : 'en-US', {
                weekday: 'long',
                year: 'numeric',
                month: 'long',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              }),
            },
          }),
        });

        const payload = (await res.json().catch(() => ({}))) as {
          reply?: string;
          actions?: SiriAction[];
          sources?: SiriSource[];
          error?: string;
        };

        if (!res.ok) {
          throw new Error(payload.error || `Request failed (${res.status}).`);
        }

        const executedChips: Array<{ label: string; kind: string }> = [];
        if (Array.isArray(payload.actions)) {
          for (const action of payload.actions) {
            const result = onExecuteAction(action);
            if (result.ok) {
              executedChips.push({ label: result.label, kind: result.kind });
              if (result.timer) {
                const sec = Math.max(1, Math.min(86400, Math.round(result.timer.seconds)));
                setTimers((prev) => [
                  ...prev,
                  {
                    id: `tmr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    label: result.timer!.label,
                    endsAt: Date.now() + sec * 1000,
                    remainingSec: sec,
                  },
                ]);
              }
            }
          }
        }

        const replyText = (payload.reply || 'Done.').trim();
        const assistantMsg: SiriMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: replyText,
          actions: executedChips.length > 0 ? executedChips : undefined,
          sources: Array.isArray(payload.sources) && payload.sources.length > 0 ? payload.sources : undefined,
        };

        setMessages((prev) => [...prev, assistantMsg]);

        if (voiceEnabled && volume > 0) {
          void speakText(replyText);
        } else {
          setMode('idle');
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        const msg = err instanceof Error ? err.message : 'Unable to connect to Siri right now.';
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'error',
            text: msg,
            retryPrompt: text,
          },
        ]);
        setMode('error');
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [lang, messages, onExecuteAction, osContext, speakText, stopAudioPlayback, stopListening, voiceEnabled, volume]
  );

  useEffect(() => {
    sendMessageRef.current = sendMessage;
  }, [sendMessage]);

  const startListening = useCallback(async () => {
    stopAudioPlayback();
    setMicWarning(null);
    finalTranscriptRef.current = '';
    wasSubmittedFromSpeechRef.current = false;

    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const RecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!RecCtor) {
      setMicWarning(
        lang === 'ja'
          ? 'このブラウザでは音声認識が利用できません。下の入力欄からSiriに質問できます。'
          : 'Live speech recognition is not available in this browser. You can type to Siri below.'
      );
      inputRef.current?.focus();
      return;
    }

    // Start real microphone waveform analyzer (optional visual enhancement)
    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        micStreamRef.current = stream;
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          micCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const sample = () => {
            analyser.getByteFrequencyData(data);
            let sum = 0;
            for (let i = 0; i < data.length; i++) sum += data[i];
            const avg = sum / data.length / 255;
            amplitudeRef.current = Math.min(1, avg * 2.8);
            micRafRef.current = window.requestAnimationFrame(sample);
          };
          micRafRef.current = window.requestAnimationFrame(sample);
        }
      } catch {
        // Proceed even if audio visualizer stream is denied
      }
    }

    try {
      const recognition = new RecCtor();
      recognition.lang = lang === 'ja' ? 'ja-JP' : 'en-US';
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      recognition.onresult = (ev) => {
        let interim = '';
        let finalStr = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const res = ev.results[i];
          if (res.isFinal) {
            finalStr += res[0].transcript;
          } else {
            interim += res[0].transcript;
          }
        }
        if (finalStr) {
          finalTranscriptRef.current = `${finalTranscriptRef.current} ${finalStr}`.trim();
        }
        setInterimText((finalTranscriptRef.current + ' ' + interim).trim());
      };

      recognition.onerror = (ev) => {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          setMicWarning(
            lang === 'ja'
              ? 'マイクへのアクセスが許可されていません。下の入力欄からSiriに質問できます。'
              : 'Microphone access was denied. You can still type to Siri below.'
          );
        } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
          setMicWarning(`Voice input error: ${ev.error}`);
        }
        stopMicMeter();
        setMode('idle');
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        stopMicMeter();
        const spoken = finalTranscriptRef.current.trim();
        if (spoken && !wasSubmittedFromSpeechRef.current) {
          wasSubmittedFromSpeechRef.current = true;
          finalTranscriptRef.current = '';
          setInterimText('');
          void sendMessageRef.current(spoken);
        } else {
          setMode((prev) => (prev === 'listening' ? 'idle' : prev));
        }
      };

      recognitionRef.current = recognition;
      setMode('listening');
      recognition.start();
    } catch {
      stopMicMeter();
      setMode('idle');
      setMicWarning(
        lang === 'ja'
          ? '音声認識を開始できませんでした。テキストで入力してください。'
          : 'Could not start voice input. Please type your request below.'
      );
    }
  }, [lang, stopAudioPlayback, stopMicMeter]);

  const handleOrbClick = () => {
    if (mode === 'listening') {
      const pending = interimText.trim() || finalTranscriptRef.current.trim();
      stopListening();
      if (pending && !wasSubmittedFromSpeechRef.current) {
        wasSubmittedFromSpeechRef.current = true;
        finalTranscriptRef.current = '';
        setInterimText('');
        void sendMessage(pending);
      } else {
        setMode('idle');
      }
      return;
    }
    if (mode === 'speaking') {
      stopAudioPlayback();
      setMode('idle');
      return;
    }
    if (mode === 'thinking') return;
    void startListening();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || mode === 'thinking') return;
    void sendMessage(inputText);
  };

  const cycleVoice = () => {
    const idx = SIRI_VOICES.indexOf(selectedVoice);
    const next = SIRI_VOICES[(idx + 1) % SIRI_VOICES.length];
    setSelectedVoice(next);
  };

  if (!open) return null;

  const suggestions =
    lang === 'ja'
      ? [
          'ライトモードに切り替えて',
          'Safariを開いて',
          '東京の今の天気は？',
          'デスクトップにProjectsフォルダを作って',
        ]
      : [
          'What can you do?',
          'Switch to Light Mode',
          'Open Safari',
          "What's the weather in Tokyo?",
          'Set a 1 minute timer',
        ];

  const statusText =
    mode === 'listening'
      ? lang === 'ja'
        ? '聞いています…'
        : 'Listening…'
      : mode === 'thinking'
      ? lang === 'ja'
        ? '考えています…'
        : 'Thinking…'
      : mode === 'speaking'
      ? lang === 'ja'
        ? 'タップして停止'
        : 'Tap wave to stop'
      : lang === 'ja'
      ? 'タップして話す'
      : 'Click wave to speak';

  return (
    <aside
      ref={panelRef}
      aria-label="Siri"
      className="fixed top-[30px] right-[12px] z-[940] w-[356px] max-w-[calc(100vw-24px)] max-h-[calc(100vh-110px)] flex flex-col rounded-[16px] bg-[rgba(22,23,31,0.82)] backdrop-blur-3xl border border-white/[0.18] shadow-[0_28px_72px_rgba(0,0,0,0.62),inset_0_0.5px_0_rgba(255,255,255,0.28)] text-white overflow-hidden animate-[mac-fade-scale_160ms_ease-out]"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/[0.08] shrink-0">
        <div className="flex items-center gap-2">
          <SiriOrbIcon size={18} />
          <span className="text-[13px] font-semibold tracking-[-0.01em] text-white/95">Siri</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={cycleVoice}
            title={lang === 'ja' ? `音声: ${selectedVoice} (クリックで切替)` : `Voice: ${selectedVoice} (click to switch)`}
            className="h-6 px-2 rounded-[6px] text-[10.5px] font-medium text-white/70 hover:text-white hover:bg-white/10 transition-colors"
          >
            {selectedVoice}
          </button>
          <button
            type="button"
            onClick={() => {
              if (voiceEnabled) stopAudioPlayback();
              setVoiceEnabled((v) => !v);
            }}
            aria-label={voiceEnabled ? 'Mute Siri voice' : 'Unmute Siri voice'}
            title={voiceEnabled ? 'Mute voice replies' : 'Enable voice replies'}
            className="w-6 h-6 flex items-center justify-center rounded-[6px] text-white/70 hover:text-white hover:bg-white/10 transition-colors"
          >
            {voiceEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5 text-rose-300" />}
          </button>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                stopAudioPlayback();
                setMessages([]);
                setMode('idle');
                setMicWarning(null);
              }}
              aria-label="Clear conversation"
              title="Clear conversation"
              className="w-6 h-6 flex items-center justify-center rounded-[6px] text-white/60 hover:text-white hover:bg-white/10 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Siri"
            className="w-6 h-6 flex items-center justify-center rounded-[6px] text-white/65 hover:text-white hover:bg-white/12 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Active Countdown Timers */}
      {timers.length > 0 && (
        <div className="px-3.5 py-2 border-b border-white/[0.08] bg-white/[0.04] space-y-1.5 shrink-0">
          {timers.map((t) => (
            <div key={t.id} className="flex items-center justify-between text-[12px]">
              <div className="flex items-center gap-2 min-w-0">
                <Clock className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                <span className="text-white/85 truncate">{t.label}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono tabular-nums text-[12.5px] font-semibold text-cyan-200">
                  {formatCountdown(t.remainingSec)}
                </span>
                <button
                  type="button"
                  onClick={() => setTimers((prev) => prev.filter((item) => item.id !== t.id))}
                  className="text-white/45 hover:text-white transition-colors"
                  aria-label="Cancel timer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Conversation Scroll Region */}
      <div
        ref={scrollRef}
        className="flex-1 min-h-[168px] max-h-[360px] overflow-y-auto mac-scrollbar px-3.5 py-3 space-y-3"
      >
        {messages.length === 0 ? (
          <div className="py-2 space-y-3">
            <p className="text-[19px] font-light tracking-[-0.02em] leading-[1.28] text-white/95">
              {lang === 'ja' ? 'どのようなご用件ですか？' : 'What can I help you with?'}
            </p>
            <div className="flex flex-col items-start gap-1.5">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void sendMessage(s)}
                  className="text-left text-[12.5px] text-white/70 hover:text-white hover:bg-white/[0.09] px-2.5 py-1.5 rounded-[8px] transition-colors"
                >
                  “{s}”
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] text-right text-[13.5px] font-light leading-[1.4] text-white/75 px-3 py-1.5 rounded-[12px] bg-white/[0.08]">
                    {msg.text}
                  </div>
                </div>
              );
            }

            if (msg.role === 'error') {
              return (
                <div
                  key={msg.id}
                  className="rounded-[10px] bg-rose-500/15 border border-rose-400/25 px-3 py-2 text-[12.5px] text-rose-100 space-y-1.5"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                    <p className="leading-[1.4]">{msg.text}</p>
                  </div>
                  {msg.retryPrompt && (
                    <button
                      type="button"
                      onClick={() => void sendMessage(msg.retryPrompt!)}
                      className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-rose-200 hover:text-white underline underline-offset-2"
                    >
                      <RotateCcw className="w-3 h-3" />
                      {lang === 'ja' ? '再試行' : 'Try again'}
                    </button>
                  )}
                </div>
              );
            }

            return (
              <div key={msg.id} className="space-y-2">
                <p className="text-[14.5px] font-normal leading-[1.46] text-white/95 whitespace-pre-wrap">
                  {msg.text}
                </p>

                {msg.actions && msg.actions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {msg.actions.map((a, idx) => (
                      <span
                        key={`${msg.id}-act-${idx}`}
                        className="inline-flex items-center gap-1.5 px-2 py-1 rounded-[7px] bg-white/[0.1] border border-white/[0.12] text-[11px] font-medium text-cyan-100"
                      >
                        {getActionIcon(a.kind)}
                        {a.label}
                      </span>
                    ))}
                  </div>
                )}

                {msg.sources && msg.sources.length > 0 && (
                  <div className="pt-1 space-y-1">
                    {msg.sources.map((src, idx) => {
                      let host = src.url;
                      try {
                        host = new URL(src.url).hostname.replace(/^www\./, '');
                      } catch {
                        // keep url
                      }
                      return (
                        <a
                          key={`${msg.id}-src-${idx}`}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[7px] bg-white/[0.06] hover:bg-white/[0.12] text-[11.5px] text-white/80 hover:text-white transition-colors"
                        >
                          <span className="truncate">{src.title || host}</span>
                          <ExternalLink className="w-3 h-3 text-white/50 shrink-0" />
                        </a>
                      );
                    })}
                  </div>
                )}

                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => void speakText(msg.text)}
                    className="inline-flex items-center gap-1 text-[10.5px] text-white/45 hover:text-white/85 transition-colors"
                  >
                    <Volume2 className="w-3 h-3" />
                    {lang === 'ja' ? '読み上げ' : 'Speak'}
                  </button>
                </div>
              </div>
            );
          })
        )}

        {interimText && (
          <div className="flex justify-end">
            <div className="max-w-[85%] text-right text-[13.5px] font-light italic text-cyan-100/90 px-3 py-1.5">
              {interimText}
            </div>
          </div>
        )}

        {micWarning && (
          <div className="rounded-[8px] bg-amber-500/15 border border-amber-300/25 px-2.5 py-1.5 text-[11.5px] text-amber-100 flex items-start gap-1.5">
            <MicOff className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-200" />
            <span>{micWarning}</span>
          </div>
        )}
      </div>

      {/* Bottom Interactive Waveform + Type to Siri */}
      <div className="px-3.5 pt-1.5 pb-3 border-t border-white/[0.08] bg-gradient-to-t from-black/35 to-transparent shrink-0 space-y-2">
        <button
          type="button"
          onClick={handleOrbClick}
          className="w-full flex flex-col items-center justify-center rounded-[12px] py-1 hover:bg-white/[0.04] transition-colors focus:outline-none"
          aria-label={mode === 'listening' ? 'Stop listening' : 'Start listening'}
        >
          <SiriWaveform mode={mode} amplitudeRef={amplitudeRef} width={280} height={48} />
          <span className="text-[10.5px] font-medium tracking-[0.02em] text-white/55 -mt-0.5">
            {statusText}
          </span>
        </button>

        <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
          <input
            ref={inputRef}
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={lang === 'ja' ? 'Siriに入力…' : 'Type to Siri…'}
            disabled={mode === 'thinking'}
            className="flex-1 h-8 px-3 rounded-[9px] bg-white/[0.1] border border-white/[0.12] text-[12.5px] text-white placeholder:text-white/40 outline-none focus:bg-white/[0.14] focus:border-cyan-300/50 transition-colors"
          />
          <button
            type="button"
            onClick={handleOrbClick}
            title={mode === 'listening' ? 'Stop listening' : 'Speak to Siri'}
            className={`w-8 h-8 rounded-[9px] flex items-center justify-center transition-colors shrink-0 ${
              mode === 'listening'
                ? 'bg-pink-500 text-white shadow-[0_0_16px_rgba(236,72,153,0.55)]'
                : 'bg-white/[0.1] text-white/80 hover:bg-white/[0.18] hover:text-white'
            }`}
          >
            <Mic className="w-3.5 h-3.5" />
          </button>
          <button
            type="submit"
            disabled={!inputText.trim() || mode === 'thinking'}
            aria-label="Send message to Siri"
            className="w-8 h-8 rounded-[9px] flex items-center justify-center bg-[var(--mac-accent)] text-white disabled:opacity-35 hover:brightness-110 transition-all shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>
    </aside>
  );
};
