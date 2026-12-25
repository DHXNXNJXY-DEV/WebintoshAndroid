import React, { useEffect, useRef } from 'react';
import siriIconLarge from '../../assets/icons/apps/siri.png';
import siriIconSmall from '../../assets/icons/apps/siri-sm.png';

export type SiriMode = 'idle' | 'listening' | 'thinking' | 'speaking' | 'error';

interface SiriOrbIconProps {
  size?: number;
  className?: string;
}

/**
 * Authentic macOS Catalina Siri icon extracted from YaxinCheng/macOS10icons (Siri.icns).
 */
export const SiriOrbIcon: React.FC<SiriOrbIconProps> = ({ size = 16, className = '' }) => (
  <img
    src={size <= 24 ? siriIconSmall : siriIconLarge}
    alt=""
    width={size}
    height={size}
    draggable={false}
    aria-hidden="true"
    className={`object-contain select-none pointer-events-none shrink-0 rounded-full ${className}`}
  />
);

interface SiriWaveformProps {
  mode: SiriMode;
  amplitudeRef: React.MutableRefObject<number>;
  width?: number;
  height?: number;
}

/**
 * Live animated macOS Siri silk sine-wave visualizer reacting to mic/TTS amplitude.
 */
export const SiriWaveform: React.FC<SiriWaveformProps> = ({
  mode,
  amplitudeRef,
  width = 240,
  height = 54,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef<SiriMode>(mode);
  modeRef.current = mode;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let rafId = 0;
    let phase = 0;
    let smoothAmp = 0.08;

    const curves = [
      { color: 'rgba(34, 211, 238, 0.9)', freq: 2.1, speed: 0.055, scale: 1.0, phaseOffset: 0 },
      { color: 'rgba(236, 72, 153, 0.85)', freq: 2.6, speed: 0.045, scale: 0.88, phaseOffset: 1.8 },
      { color: 'rgba(52, 211, 153, 0.8)', freq: 1.7, speed: 0.038, scale: 0.72, phaseOffset: 3.1 },
      { color: 'rgba(139, 92, 246, 0.88)', freq: 3.1, speed: 0.062, scale: 0.82, phaseOffset: 4.5 },
      { color: 'rgba(255, 255, 255, 0.72)', freq: 2.0, speed: 0.05, scale: 0.36, phaseOffset: 0.9 },
    ];

    const render = () => {
      const m = modeRef.current;
      const midY = height / 2;
      const now = performance.now() / 1000;

      let targetAmp = 0.09;
      let speedMul = 0.7;

      if (m === 'listening') {
        targetAmp = Math.max(0.24, Math.min(1, amplitudeRef.current * 1.45 + 0.16 * Math.sin(now * 6.5) * 0.3 + 0.14));
        speedMul = 1.65;
      } else if (m === 'speaking') {
        const organic =
          0.32 +
          0.18 * Math.sin(now * 9.2) +
          0.14 * Math.sin(now * 14.7 + 1.3);
        targetAmp = Math.max(amplitudeRef.current * 1.35, organic);
        speedMul = 2.05;
      } else if (m === 'thinking') {
        targetAmp = 0.28 + 0.1 * Math.sin(now * 5.2);
        speedMul = 2.2;
      } else if (m === 'error') {
        targetAmp = 0.14;
        speedMul = 0.4;
      }

      smoothAmp += (targetAmp - smoothAmp) * 0.18;
      phase += 0.065 * speedMul;

      ctx.clearRect(0, 0, width, height);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Soft ambient glow behind the wave center
      const glowRadius = 26 + smoothAmp * 34;
      const glow = ctx.createRadialGradient(width / 2, midY, 2, width / 2, midY, glowRadius * 2.2);
      if (m === 'error') {
        glow.addColorStop(0, 'rgba(244, 63, 94, 0.36)');
        glow.addColorStop(1, 'rgba(244, 63, 94, 0)');
      } else {
        glow.addColorStop(0, `rgba(99, 102, 241, ${0.18 + smoothAmp * 0.26})`);
        glow.addColorStop(0.5, `rgba(34, 211, 238, ${0.1 + smoothAmp * 0.16})`);
        glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      }
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      // Draw each silk sine-wave ribbon
      const step = 3;
      const maxAmpPx = height * 0.43;

      for (const c of curves) {
        const strokeColor =
          m === 'error' ? 'rgba(251, 113, 133, 0.65)' : c.color;
        ctx.beginPath();
        ctx.moveTo(0, midY);

        for (let x = 0; x <= width; x += step) {
          const norm = x / width; // 0..1
          // Smooth bell taper so waves converge cleanly to a bright hairline at edges
          const envelope = Math.pow(Math.sin(Math.PI * norm), 1.85);
          const waveY =
            Math.sin(norm * Math.PI * 2 * c.freq + phase * (c.speed * 18) + c.phaseOffset) *
            envelope *
            maxAmpPx *
            smoothAmp *
            c.scale;
          ctx.lineTo(x, midY + waveY);
        }

        for (let x = width; x >= 0; x -= step) {
          const norm = x / width;
          const envelope = Math.pow(Math.sin(Math.PI * norm), 1.85);
          const waveY =
            Math.sin(norm * Math.PI * 2 * c.freq + phase * (c.speed * 18) + c.phaseOffset) *
            envelope *
            maxAmpPx *
            smoothAmp *
            c.scale *
            -0.78;
          ctx.lineTo(x, midY + waveY);
        }

        ctx.closePath();
        const grad = ctx.createLinearGradient(0, 0, width, 0);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(0.22, strokeColor);
        grad.addColorStop(0.5, strokeColor);
        grad.addColorStop(0.78, strokeColor);
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.fill();
      }

      // Crisp horizontal core filament like Catalina Siri
      const coreGrad = ctx.createLinearGradient(0, 0, width, 0);
      coreGrad.addColorStop(0, 'rgba(255,255,255,0)');
      coreGrad.addColorStop(0.3, `rgba(255,255,255,${0.32 + smoothAmp * 0.4})`);
      coreGrad.addColorStop(0.5, `rgba(255,255,255,${0.72 + smoothAmp * 0.25})`);
      coreGrad.addColorStop(0.7, `rgba(255,255,255,${0.32 + smoothAmp * 0.4})`);
      coreGrad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = coreGrad;
      ctx.fillRect(0, midY - 0.65, width, 1.3);

      ctx.restore();
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [amplitudeRef, height, width]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width, height }}
      className="block select-none pointer-events-none"
      aria-hidden="true"
    />
  );
};
