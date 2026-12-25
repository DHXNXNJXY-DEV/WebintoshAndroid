// Web Audio API synthesizer for authentic alert chimes and ambient Music/Podcasts playback

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return null;
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function playAlertSound(name: 'Glass' | 'Ping' | 'Pop' | 'Purr' | 'Tink', volume = 0.4) {
  const ctx = getCtx();
  if (!ctx || volume <= 0) return;
  const now = ctx.currentTime;
  const master = ctx.createGain();
  master.gain.setValueAtTime(Math.min(1, volume) * 0.25, now);
  master.connect(ctx.destination);

  const presets: Record<string, { freqs: number[]; dur: number; type: OscillatorType }> = {
    Glass: { freqs: [880, 1318.5, 1760], dur: 0.45, type: 'sine' },
    Ping: { freqs: [1046.5, 1568], dur: 0.32, type: 'sine' },
    Pop: { freqs: [440, 620], dur: 0.14, type: 'triangle' },
    Purr: { freqs: [180, 220, 270], dur: 0.5, type: 'sine' },
    Tink: { freqs: [1480], dur: 0.12, type: 'sine' },
  };
  const p = presets[name] || presets.Glass;

  p.freqs.forEach((f, idx) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = p.type;
    osc.frequency.setValueAtTime(f, now + idx * 0.03);
    g.gain.setValueAtTime(0.001, now + idx * 0.03);
    g.gain.exponentialRampToValueAtTime(0.4 / (idx + 1), now + idx * 0.03 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.03 + p.dur);
    osc.connect(g);
    g.connect(master);
    osc.start(now + idx * 0.03);
    osc.stop(now + idx * 0.03 + p.dur + 0.05);
  });
}

class AmbientSynthPlayer {
  private timer: number | null = null;
  private step = 0;
  private playing = false;
  private volume = 0.35;
  private chordSets: Record<string, number[][]> = {
    'pacific-breeze': [
      [261.63, 329.63, 392.0, 493.88],
      [220.0, 261.63, 329.63, 392.0],
      [174.61, 220.0, 261.63, 329.63],
      [196.0, 246.94, 293.66, 392.0],
    ],
    'catalina-sunset': [
      [293.66, 369.99, 440.0, 554.37],
      [246.94, 293.66, 369.99, 440.0],
      [196.0, 246.94, 293.66, 369.99],
      [220.0, 277.18, 329.63, 440.0],
    ],
    'avalon-nights': [
      [220.0, 261.63, 329.63, 440.0],
      [164.81, 246.94, 329.63, 392.0],
      [174.61, 220.0, 261.63, 349.23],
      [146.83, 220.0, 293.66, 349.23],
    ],
    'coastal-highway': [
      [329.63, 392.0, 493.88, 587.33],
      [261.63, 329.63, 392.0, 493.88],
      [293.66, 369.99, 440.0, 587.33],
      [246.94, 293.66, 369.99, 493.88],
    ],
  };

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
  }

  start(trackKey: string) {
    this.stop();
    this.playing = true;
    this.step = 0;
    const chords = this.chordSets[trackKey] || this.chordSets['pacific-breeze'];

    const triggerChord = () => {
      if (!this.playing) return;
      const ctx = getCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const chord = chords[this.step % chords.length];
      this.step += 1;

      chord.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(920, now);

        osc.type = i % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, now + i * 0.08);
        const targetGain = (this.volume * 0.085) / (i === 0 ? 0.9 : 1.4);
        gain.gain.setValueAtTime(0.0001, now + i * 0.08);
        gain.gain.linearRampToValueAtTime(Math.max(0.0005, targetGain), now + i * 0.08 + 0.5);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.8);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.08);
        osc.stop(now + 3.0);
      });
    };

    triggerChord();
    this.timer = window.setInterval(triggerChord, 2600);
  }

  stop() {
    this.playing = false;
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }
}

export const synthPlayer = new AmbientSynthPlayer();
