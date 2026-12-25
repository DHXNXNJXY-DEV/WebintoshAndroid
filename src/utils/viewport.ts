export const STAGE_WIDTH = 1280;
export const STAGE_HEIGHT = 720;

let currentScale = 1;

export function setViewportScale(scale: number): void {
  currentScale = scale > 0 && Number.isFinite(scale) ? scale : 1;
}

export function getViewportScale(): number {
  return currentScale;
}

export function clientToStage(clientX: number, clientY: number): { x: number; y: number } {
  const el = typeof document !== 'undefined' ? document.getElementById('webintosh-stage') : null;
  if (!el) return { x: clientX, y: clientY };
  const rect = el.getBoundingClientRect();
  const s = currentScale || 1;
  return {
    x: (clientX - rect.left) / s,
    y: (clientY - rect.top) / s,
  };
}

export function rectToStage(rect: DOMRect): {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
} {
  const el = typeof document !== 'undefined' ? document.getElementById('webintosh-stage') : null;
  const s = currentScale || 1;
  if (!el) {
    return {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    };
  }
  const stageRect = el.getBoundingClientRect();
  const left = (rect.left - stageRect.left) / s;
  const top = (rect.top - stageRect.top) / s;
  const width = rect.width / s;
  const height = rect.height / s;
  return { left, top, right: left + width, bottom: top + height, width, height };
}
