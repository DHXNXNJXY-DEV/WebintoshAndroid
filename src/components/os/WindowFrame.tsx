import React, { useCallback, useEffect, useRef, useState } from 'react';
import { WindowState } from '../../types/os';
import { getViewportScale, rectToStage, STAGE_HEIGHT, STAGE_WIDTH } from '../../utils/viewport';

interface WindowFrameProps {
  win: WindowState;
  isActive: boolean;
  hideTitleText?: boolean;
  overlayTitleBar?: boolean;
  resizable?: boolean;
  onFocus: () => void;
  onClose: () => void;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onUpdateBounds: (bounds: { x?: number; y?: number; width?: number; height?: number }) => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  minWidth: number;
  minHeight: number;
  children: React.ReactNode;
}

type VisualPhase = 'idle' | 'opening' | 'minimizing' | 'minimized' | 'restoring' | 'closing';

const GENIE_MINIMIZE_MS = 400;
const GENIE_RESTORE_MS = 400;
const OPEN_MS = 270;
const CLOSE_MS = 200;
const ZOOM_MS = 300;

interface DockTarget {
  dx: number;
  dy: number;
  anchorPct: number;
  skewDeg: number;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function buildGenieFrames(target: DockTarget): Keyframe[] {
  const { dx, dy, anchorPct, skewDeg } = target;
  const b1L = clamp(anchorPct - 20, 2, 92).toFixed(2);
  const b1R = clamp(anchorPct + 20, 8, 98).toFixed(2);
  const b2L = clamp(anchorPct - 9, 2, 96).toFixed(2);
  const b2R = clamp(anchorPct + 9, 4, 98).toFixed(2);
  const b3L = clamp(anchorPct - 4, 2, 96).toFixed(2);
  const b3R = clamp(anchorPct + 4, 4, 98).toFixed(2);

  // Curved hourglass waist pulled horizontally toward the Dock icon
  const w1L = clamp(anchorPct * 0.34 + 6, 4, 46).toFixed(2);
  const w1R = clamp(100 - ((100 - anchorPct) * 0.34 + 6), 54, 96).toFixed(2);
  const w2L = clamp(anchorPct * 0.68 + 6, 8, 66).toFixed(2);
  const w2R = clamp(100 - ((100 - anchorPct) * 0.68 + 6), 34, 92).toFixed(2);

  const t2L = clamp(anchorPct * 0.24, 0, 32).toFixed(2);
  const t2R = clamp(100 - (100 - anchorPct) * 0.24, 68, 100).toFixed(2);

  // Pure 2D GPU-composited transforms (no 3D perspective inside scaled stage => zero flicker/clipping)
  return [
    {
      offset: 0,
      opacity: 1,
      transform: 'translate3d(0px, 0px, 0px) scale(1, 1) skewX(0deg)',
      clipPath: 'polygon(0% 0%, 100% 0%, 100% 45%, 100% 78%, 100% 100%, 0% 100%, 0% 78%, 0% 45%)',
      easing: 'cubic-bezier(0.35, 0, 0.25, 1)',
    },
    {
      offset: 0.3,
      opacity: 0.96,
      transform: `translate3d(${Math.round(dx * 0.14)}px, ${Math.round(dy * 0.16)}px, 0px) scale(0.92, 0.94) skewX(${(skewDeg * 0.35).toFixed(2)}deg)`,
      clipPath: `polygon(0% 0%, 100% 0%, 95% 42%, ${w1R}% 74%, ${b1R}% 100%, ${b1L}% 100%, ${w1L}% 74%, 5% 42%)`,
      easing: 'cubic-bezier(0.4, 0, 0.3, 1)',
    },
    {
      offset: 0.66,
      opacity: 0.82,
      transform: `translate3d(${Math.round(dx * 0.58)}px, ${Math.round(dy * 0.62)}px, 0px) scale(0.4, 0.52) skewX(${(skewDeg * 0.8).toFixed(2)}deg)`,
      clipPath: `polygon(${t2L}% 0%, ${t2R}% 0%, ${w2R}% 46%, ${b2R}% 78%, ${b3R}% 100%, ${b3L}% 100%, ${b2L}% 78%, ${w2L}% 46%)`,
      easing: 'cubic-bezier(0.42, 0, 1, 1)',
    },
    {
      offset: 1,
      opacity: 0,
      transform: `translate3d(${dx}px, ${dy}px, 0px) scale(0.06, 0.04) skewX(${skewDeg.toFixed(2)}deg)`,
      clipPath: `polygon(${b2L}% 0%, ${b2R}% 0%, ${b3R}% 45%, ${b3R}% 78%, ${b3R}% 100%, ${b3L}% 100%, ${b3L}% 78%, ${b3L}% 45%)`,
    },
  ];
}

export const WindowFrame: React.FC<WindowFrameProps> = ({
  win,
  isActive,
  hideTitleText = false,
  overlayTitleBar = false,
  resizable = true,
  onFocus,
  onClose,
  onMinimize,
  onToggleMaximize,
  onUpdateBounds,
  onContextMenu,
  minWidth,
  minHeight,
  children,
}) => {
  const [hoverLights, setHoverLights] = useState(false);
  const [isInteracting, setIsInteracting] = useState(false);
  const [phase, setPhase] = useState<VisualPhase>(win.minimized ? 'minimized' : 'idle');

  const frameRef = useRef<HTMLDivElement>(null);
  const prevMinimizedRef = useRef(win.minimized);
  const prevClosingRef = useRef(Boolean(win.closing));
  const animRef = useRef<Animation | null>(null);
  const mountedRef = useRef(false);

  const stopAnim = useCallback(() => {
    if (animRef.current) {
      const a = animRef.current;
      animRef.current = null;
      a.onfinish = null;
      a.cancel();
    }
  }, []);

  const computeDockTarget = useCallback((): DockTarget => {
    const winLeft = win.maximized ? 0 : win.x;
    const winTop = win.maximized ? 23 : win.y;
    const winWidth = win.maximized ? STAGE_WIDTH : win.width;
    const winHeight = win.maximized ? STAGE_HEIGHT - 23 : win.height;
    const winCx = winLeft + winWidth / 2;
    const winCy = winTop + winHeight / 2;

    // Prefer the minimized Dock thumbnail slot if present, otherwise the app's Dock icon
    const dockEl =
      document.querySelector<HTMLElement>(`[data-dock-min-win-id="${win.id}"]`) ||
      document.querySelector<HTMLElement>(`[data-dock-app-id="${win.appId}"]`);

    let dockCx = STAGE_WIDTH / 2;
    let dockCy = STAGE_HEIGHT - 28;
    if (dockEl) {
      const r = rectToStage(dockEl.getBoundingClientRect());
      dockCx = r.left + r.width / 2;
      dockCy = r.top + r.height / 2;
    }

    const dx = Math.round(dockCx - winCx);
    const dy = Math.round(dockCy - winCy);
    const anchorPct = clamp(((dockCx - winLeft) / Math.max(1, winWidth)) * 100, 8, 92);
    const skewDeg = clamp(dx * 0.02, -10, 10);
    return { dx, dy, anchorPct, skewDeg };
  }, [win.appId, win.height, win.id, win.maximized, win.width, win.x, win.y]);

  // Smooth macOS opening animation via Web Animations API (immune to StrictMode double-effects)
  useEffect(() => {
    if (mountedRef.current) return;
    mountedRef.current = true;
    if (win.minimized) return;

    const el = frameRef.current;
    if (!el || typeof el.animate !== 'function') return;

    const target = computeDockTarget();
    stopAnim();
    setPhase('opening');
    const anim = el.animate(
      [
        {
          offset: 0,
          opacity: 0,
          transform: `translate3d(${Math.round(target.dx * 0.42)}px, ${Math.round(target.dy * 0.42)}px, 0px) scale(0.38)`,
        },
        {
          offset: 0.72,
          opacity: 1,
          transform: 'translate3d(0px, -2px, 0px) scale(1.012)',
        },
        {
          offset: 1,
          opacity: 1,
          transform: 'translate3d(0px, 0px, 0px) scale(1)',
        },
      ],
      {
        duration: OPEN_MS,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
      }
    );
    animRef.current = anim;
    anim.onfinish = () => {
      if (animRef.current === anim) animRef.current = null;
      setPhase('idle');
    };
  }, [computeDockTarget, stopAnim, win.minimized]);

  // Smooth macOS close shrink-and-fade animation (holds final frame until unmounted — zero snap-back!)
  useEffect(() => {
    const isClosing = Boolean(win.closing);
    if (isClosing === prevClosingRef.current) return;
    prevClosingRef.current = isClosing;
    if (!isClosing) return;

    const el = frameRef.current;
    stopAnim();
    setPhase('closing');
    if (el && typeof el.animate === 'function') {
      const anim = el.animate(
        [
          {
            offset: 0,
            opacity: 1,
            transform: 'translate3d(0px, 0px, 0px) scale(1)',
          },
          {
            offset: 1,
            opacity: 0,
            transform: 'translate3d(0px, 14px, 0px) scale(0.86)',
          },
        ],
        {
          duration: CLOSE_MS,
          easing: 'cubic-bezier(0.32, 0, 0.67, 0)',
          fill: 'forwards',
        }
      );
      animRef.current = anim;
    }
  }, [stopAnim, win.closing]);

  // Rock-solid macOS Genie minimize / restore (zero flash on finish, preserves mounted app state!)
  useEffect(() => {
    const wasMin = prevMinimizedRef.current;
    prevMinimizedRef.current = win.minimized;
    if (wasMin === win.minimized || win.closing) return;

    const el = frameRef.current;
    const target = computeDockTarget();
    const genieFrames = buildGenieFrames(target);
    stopAnim();

    if (win.minimized) {
      setPhase('minimizing');
      if (el && typeof el.animate === 'function') {
        el.style.visibility = 'visible';
        const anim = el.animate(genieFrames, {
          duration: GENIE_MINIMIZE_MS,
          easing: 'linear',
          fill: 'forwards',
        });
        animRef.current = anim;
        anim.onfinish = () => {
          if (animRef.current !== anim) return;
          // Hide element synchronously BEFORE cancelling fill-forwards animation => zero flash!
          el.style.visibility = 'hidden';
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          animRef.current = null;
          anim.cancel();
          setPhase('minimized');
        };
      } else {
        setPhase('minimized');
      }
    } else {
      setPhase('restoring');
      if (el && typeof el.animate === 'function') {
        // Restore element cleanly to visible state first while frame 0 starts collapsed at Dock
        el.style.visibility = 'visible';
        el.style.opacity = '1';
        el.style.pointerEvents = 'auto';
        const reverseFrames: Keyframe[] = [
          {
            ...genieFrames[3],
            offset: 0,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          },
          {
            ...genieFrames[2],
            offset: 0.34,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          },
          {
            ...genieFrames[1],
            offset: 0.7,
            easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
          },
          {
            ...genieFrames[0],
            offset: 1,
          },
        ];
        const anim = el.animate(reverseFrames, {
          duration: GENIE_RESTORE_MS,
          easing: 'linear',
          fill: 'forwards',
        });
        animRef.current = anim;
        anim.onfinish = () => {
          if (animRef.current !== anim) return;
          // Final frame matches resting inline style identically => zero flicker when releasing!
          animRef.current = null;
          anim.cancel();
          setPhase('idle');
        };
      } else {
        setPhase('idle');
      }
    }
  }, [computeDockTarget, stopAnim, win.closing, win.minimized]);

  useEffect(() => stopAnim, [stopAnim]);

  const beginDrag = (
    startX: number,
    startY: number,
    target: HTMLElement | null,
    touchId?: number
  ) => {
    if (target?.closest('button, input, select, textarea, a, label')) return;
    if (win.maximized || win.closing) return;
    onFocus();
    setIsInteracting(true);
    const initX = win.x;
    const initY = win.y;

    const applyMove = (cx: number, cy: number) => {
      const s = getViewportScale();
      const nx = Math.max(-win.width + 120, Math.min(STAGE_WIDTH - 120, initX + (cx - startX) / s));
      const ny = Math.max(23, Math.min(STAGE_HEIGHT - 60, initY + (cy - startY) / s));
      onUpdateBounds({ x: nx, y: ny });
    };

    if (touchId !== undefined) {
      const findTouch = (list: TouchList): Touch | null => {
        for (let i = 0; i < list.length; i += 1) {
          if (list[i].identifier === touchId) return list[i];
        }
        return null;
      };
      const onTouchMove = (ev: TouchEvent) => {
        const t = findTouch(ev.touches);
        if (!t) return;
        ev.preventDefault();
        applyMove(t.clientX, t.clientY);
      };
      const onTouchEnd = (ev: TouchEvent) => {
        if (ev.touches.length > 0 && findTouch(ev.touches)) return;
        setIsInteracting(false);
        window.removeEventListener('touchmove', onTouchMove);
        window.removeEventListener('touchend', onTouchEnd);
        window.removeEventListener('touchcancel', onTouchEnd);
      };
      window.addEventListener('touchmove', onTouchMove, { passive: false });
      window.addEventListener('touchend', onTouchEnd);
      window.addEventListener('touchcancel', onTouchEnd);
      return;
    }

    const onMove = (ev: MouseEvent) => applyMove(ev.clientX, ev.clientY);
    const onUp = () => {
      setIsInteracting(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startDrag = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button, input, select, textarea, a, label')) return;
    if (win.maximized || win.closing) return;
    e.preventDefault();
    e.stopPropagation();
    beginDrag(e.clientX, e.clientY, e.target as HTMLElement);
  };

  const startDragTouch = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    const target = e.target as HTMLElement;
    if (target.closest('button, input, select, textarea, a, label')) return;
    if (win.maximized || win.closing) return;
    const t = e.touches[0];
    e.stopPropagation();
    beginDrag(t.clientX, t.clientY, target, t.identifier);
  };

  const beginResize = (dir: string, startX: number, startY: number, touchId?: number) => {
    if (!resizable || win.maximized || win.closing) return;
    onFocus();
    setIsInteracting(true);
    const { x, y, width, height } = win;

    const applyResize = (cx: number, cy: number) => {
      const s = getViewportScale();
      const dx = (cx - startX) / s;
      const dy = (cy - startY) / s;
      let nx = x;
      let ny = y;
      let nw = width;
      let nh = height;

      if (dir.includes('e')) nw = Math.max(minWidth, width + dx);
      if (dir.includes('s')) nh = Math.max(minHeight, height + dy);
      if (dir.includes('w')) {
        const candidate = width - dx;
        if (candidate >= minWidth) {
          nw = candidate;
          nx = x + dx;
        }
      }
      if (dir.includes('n')) {
        const candidate = height - dy;
        if (candidate >= minHeight && y + dy >= 23) {
          nh = candidate;
          ny = y + dy;
        }
      }
      onUpdateBounds({ x: nx, y: ny, width: nw, height: nh });
    };

    if (touchId !== undefined) {
      const findTouch = (list: TouchList): Touch | null => {
        for (let i = 0; i < list.length; i += 1) {
          if (list[i].identifier === touchId) return list[i];
        }
        return null;
      };
      const onTouchMove = (ev: TouchEvent) => {
        const t = findTouch(ev.touches);
        if (!t) return;
        ev.preventDefault();
        applyResize(t.clientX, t.clientY);
      };
      const onTouchEnd = (ev: TouchEvent) => {
        if (ev.touches.length > 0 && findTouch(ev.touches)) return;
        setIsInteracting(false);
        window.removeEventListener('touchmove', onTouchMove);
        window.removeEventListener('touchend', onTouchEnd);
        window.removeEventListener('touchcancel', onTouchEnd);
      };
      window.addEventListener('touchmove', onTouchMove, { passive: false });
      window.addEventListener('touchend', onTouchEnd);
      window.addEventListener('touchcancel', onTouchEnd);
      return;
    }

    const onMove = (ev: MouseEvent) => applyResize(ev.clientX, ev.clientY);
    const onUp = () => {
      setIsInteracting(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startResize = (dir: string) => (e: React.MouseEvent) => {
    if (!resizable || win.maximized || win.closing) return;
    e.preventDefault();
    e.stopPropagation();
    beginResize(dir, e.clientX, e.clientY);
  };

  const startResizeTouch = (dir: string) => (e: React.TouchEvent) => {
    if (!resizable || win.maximized || win.closing || e.touches.length !== 1) return;
    const t = e.touches[0];
    e.stopPropagation();
    beginResize(dir, t.clientX, t.clientY, t.identifier);
  };

  const isHidden = phase === 'minimized';
  const isClosing = Boolean(win.closing);
  const isAnimating = phase !== 'idle';

  // Exact numeric pixels guarantee smooth 60fps maximize/unmaximize interpolation
  const style: React.CSSProperties = {
    left: win.maximized ? 0 : win.x,
    top: win.maximized ? 23 : win.y,
    width: win.maximized ? STAGE_WIDTH : win.width,
    height: win.maximized ? STAGE_HEIGHT - 23 : win.height,
    borderRadius: win.maximized ? 0 : 6,
    zIndex: isHidden ? -1 : win.zIndex,
    visibility: isHidden ? 'hidden' : 'visible',
    opacity: isHidden ? 0 : 1,
    transformOrigin: 'center center',
    transition:
      isInteracting || isAnimating || isClosing
        ? 'none'
        : `left ${ZOOM_MS}ms cubic-bezier(0.22, 1, 0.36, 1), top ${ZOOM_MS}ms cubic-bezier(0.22, 1, 0.36, 1), width ${ZOOM_MS}ms cubic-bezier(0.22, 1, 0.36, 1), height ${ZOOM_MS}ms cubic-bezier(0.22, 1, 0.36, 1), border-radius ${ZOOM_MS}ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow ${ZOOM_MS}ms ease`,
    willChange: isAnimating || isClosing ? 'transform, opacity, clip-path' : undefined,
    pointerEvents: isHidden || isClosing || phase === 'minimizing' ? 'none' : 'auto',
  };

  const isTerminal = win.appId === 'terminal';

  return (
    <div
      ref={frameRef}
      onMouseDown={(e) => {
        if (isClosing) return;
        e.stopPropagation();
        onFocus();
      }}
      onTouchStart={(e) => {
        if (isClosing) return;
        e.stopPropagation();
        onFocus();
      }}
      onContextMenu={(e) => {
        if (isClosing) return;
        e.preventDefault();
        e.stopPropagation();
        onFocus();
        onContextMenu?.(e);
      }}
      aria-hidden={isHidden || isClosing || undefined}
      style={style}
      className={`mac-window-frame fixed flex flex-col overflow-hidden ${
        isActive && !isHidden && !isClosing ? 'mac-window-shadow' : 'mac-window-shadow-inactive'
      } ${isTerminal ? 'bg-[#1a1b1e]' : 'bg-white dark:bg-[#1e1e20]'}`}
    >
      {overlayTitleBar ? (
        <>
          {/* Overlaid macOS Traffic Lights embedded in app's unified titlebar */}
          <div
            className="absolute top-[13px] left-[14px] flex items-center gap-[8px] z-30"
            onMouseEnter={() => setHoverLights(true)}
            onMouseLeave={() => setHoverLights(false)}
          >
            <button
              type="button"
              aria-label="Close window"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              className={`w-[12px] h-[12px] rounded-full flex items-center justify-center border ${
                isActive || hoverLights
                  ? 'bg-[#ff5f57] border-[#e0443e]'
                  : 'bg-white/30 border-black/15'
              }`}
            >
              {hoverLights && (
                <svg width="6" height="6" viewBox="0 0 8 8" stroke="#5b0d09" strokeWidth="1.5" strokeLinecap="round">
                  <line x1="1.5" y1="1.5" x2="6.5" y2="6.5" />
                  <line x1="6.5" y1="1.5" x2="1.5" y2="6.5" />
                </svg>
              )}
            </button>

            <button
              type="button"
              aria-label="Minimize window"
              onClick={(e) => {
                e.stopPropagation();
                onMinimize();
              }}
              className={`w-[12px] h-[12px] rounded-full flex items-center justify-center border ${
                isActive || hoverLights
                  ? 'bg-[#febc2e] border-[#d89e24]'
                  : 'bg-white/30 border-black/15'
              }`}
            >
              {hoverLights && (
                <svg width="6" height="6" viewBox="0 0 8 8" stroke="#6f4e04" strokeWidth="1.5" strokeLinecap="round">
                  <line x1="1.2" y1="4" x2="6.8" y2="4" />
                </svg>
              )}
            </button>

            <button
              type="button"
              aria-label="Zoom window"
              disabled={!resizable}
              onClick={(e) => {
                e.stopPropagation();
                if (resizable) onToggleMaximize();
              }}
              className={`w-[12px] h-[12px] rounded-full flex items-center justify-center border ${
                !resizable
                  ? 'bg-white/25 border-black/10 opacity-70 cursor-default'
                  : isActive || hoverLights
                    ? 'bg-[#28c840] border-[#1aab29]'
                    : 'bg-white/30 border-black/15'
              }`}
            >
              {hoverLights && resizable && (
                <svg width="6" height="6" viewBox="0 0 8 8" fill="#0d5b14">
                  <polygon points="1,1 5,1 1,5" />
                  <polygon points="7,7 3,7 7,3" />
                </svg>
              )}
            </button>
          </div>

          <div
            className={`flex-1 min-h-0 flex flex-col overflow-hidden ${isInteracting ? 'pointer-events-none select-none' : ''}`}
            onMouseDown={(e) => {
              if ((e.target as HTMLElement).closest('[data-window-drag-handle]')) {
                startDrag(e);
              }
            }}
            onTouchStart={(e) => {
              if (e.touches.length !== 1) return;
              const target = e.target as HTMLElement;
              if (target.closest('[data-window-drag-handle]') && !target.closest('button, input, select, textarea, a, label')) {
                startDragTouch(e);
              }
            }}
            onDoubleClick={(e) => {
              if (!resizable || isClosing) return;
              const target = e.target as HTMLElement;
              if (target.closest('[data-window-drag-handle]') && !target.closest('button, input, select, textarea, a, label')) {
                onToggleMaximize();
              }
            }}
          >
            {children}
          </div>
        </>
      ) : (
        <>
          {/* Titlebar */}
          <div
            onMouseDown={startDrag}
            onTouchStart={startDragTouch}
            onDoubleClick={() => resizable && !isClosing && onToggleMaximize()}
            className={`relative h-[28px] shrink-0 flex items-center px-3 cursor-default touch-none ${
              isActive ? 'mac-titlebar-active' : 'mac-titlebar-inactive'
            }`}
          >
            {/* Traffic light window buttons */}
            <div
              className="flex items-center gap-[8px] z-10"
              onMouseEnter={() => setHoverLights(true)}
              onMouseLeave={() => setHoverLights(false)}
            >
              <button
                type="button"
                aria-label="Close window"
                onClick={(e) => {
                  e.stopPropagation();
                  onClose();
                }}
                className={`w-[12px] h-[12px] rounded-full flex items-center justify-center border ${
                  isActive || hoverLights
                    ? 'bg-[#ff5f57] border-[#e0443e]'
                    : 'bg-[#d1d1d4] dark:bg-[#525255] border-black/10'
                }`}
              >
                {hoverLights && (
                  <svg width="6" height="6" viewBox="0 0 8 8" stroke="#5b0d09" strokeWidth="1.5" strokeLinecap="round">
                    <line x1="1.5" y1="1.5" x2="6.5" y2="6.5" />
                    <line x1="6.5" y1="1.5" x2="1.5" y2="6.5" />
                  </svg>
                )}
              </button>

              <button
                type="button"
                aria-label="Minimize window"
                onClick={(e) => {
                  e.stopPropagation();
                  onMinimize();
                }}
                className={`w-[12px] h-[12px] rounded-full flex items-center justify-center border ${
                  isActive || hoverLights
                    ? 'bg-[#febc2e] border-[#d89e24]'
                    : 'bg-[#d1d1d4] dark:bg-[#525255] border-black/10'
                }`}
              >
                {hoverLights && (
                  <svg width="6" height="6" viewBox="0 0 8 8" stroke="#6f4e04" strokeWidth="1.5" strokeLinecap="round">
                    <line x1="1.2" y1="4" x2="6.8" y2="4" />
                  </svg>
                )}
              </button>

              <button
                type="button"
                aria-label="Zoom window"
                disabled={!resizable}
                onClick={(e) => {
                  e.stopPropagation();
                  if (resizable) onToggleMaximize();
                }}
                className={`w-[12px] h-[12px] rounded-full flex items-center justify-center border ${
                  !resizable
                    ? 'bg-[#d1d1d4] dark:bg-[#525255] border-black/10 opacity-70 cursor-default'
                    : isActive || hoverLights
                      ? 'bg-[#28c840] border-[#1aab29]'
                      : 'bg-[#d1d1d4] dark:bg-[#525255] border-black/10'
                }`}
              >
                {hoverLights && resizable && (
                  <svg width="6" height="6" viewBox="0 0 8 8" fill="#0d5b14">
                    <polygon points="1,1 5,1 1,5" />
                    <polygon points="7,7 3,7 7,3" />
                  </svg>
                )}
              </button>
            </div>

            {/* Centered Title */}
            {!hideTitleText && (
              <div
                className={`absolute inset-x-0 text-center text-[12.5px] font-medium pointer-events-none truncate px-20 ${
                  isActive ? 'text-neutral-800 dark:text-neutral-100' : 'text-neutral-400 dark:text-neutral-500'
                }`}
              >
                {win.title}
              </div>
            )}
          </div>

          {/* Content */}
          <div className={`flex-1 min-h-0 flex flex-col overflow-hidden ${isInteracting ? 'pointer-events-none select-none' : ''}`}>{children}</div>
        </>
      )}

      {/* Resize Handles */}
      {resizable && !win.maximized && (
        <>
          <div onMouseDown={startResize('e')} onTouchStart={startResizeTouch('e')} className="absolute top-2 bottom-2 right-0 w-3 cursor-ew-resize touch-none" />
          <div onMouseDown={startResize('w')} onTouchStart={startResizeTouch('w')} className="absolute top-2 bottom-2 left-0 w-3 cursor-ew-resize touch-none" />
          <div onMouseDown={startResize('s')} onTouchStart={startResizeTouch('s')} className="absolute left-2 right-2 bottom-0 h-3 cursor-ns-resize touch-none" />
          <div onMouseDown={startResize('se')} onTouchStart={startResizeTouch('se')} className="absolute bottom-0 right-0 w-5 h-5 cursor-nwse-resize touch-none" />
          <div onMouseDown={startResize('sw')} onTouchStart={startResizeTouch('sw')} className="absolute bottom-0 left-0 w-5 h-5 cursor-nesw-resize touch-none" />
          <div onMouseDown={startResize('ne')} onTouchStart={startResizeTouch('ne')} className="absolute top-0 right-0 w-5 h-5 cursor-nesw-resize touch-none" />
          <div onMouseDown={startResize('nw')} onTouchStart={startResizeTouch('nw')} className="absolute top-0 left-0 w-5 h-5 cursor-nwse-resize touch-none" />
        </>
      )}
    </div>
  );
};
