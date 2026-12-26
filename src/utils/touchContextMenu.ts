let initialized = false;

export function initTouchContextMenu(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  const HOLD_MS = 480;
  const MOVE_CANCEL_PX = 10;

  let pending: {
    id: number;
    startX: number;
    startY: number;
    screenX: number;
    screenY: number;
    target: HTMLElement;
    timer: number;
  } | null = null;

  let lastTrigger = { x: 0, y: 0, time: 0 };
  let suppressClickUntil = 0;

  const cancelPending = () => {
    if (!pending) return;
    window.clearTimeout(pending.timer);
    pending = null;
  };

  const isEditableOrMenuTarget = (el: HTMLElement | null): boolean => {
    if (!el) return false;
    if (el.closest('[role="menu"]')) return true;
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.isContentEditable || el.closest('[contenteditable="true"]')) return true;
    return false;
  };

  window.addEventListener(
    'touchstart',
    (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        cancelPending();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (!target || isEditableOrMenuTarget(target)) {
        cancelPending();
        return;
      }

      cancelPending();
      const t = e.touches[0];
      const startX = t.clientX;
      const startY = t.clientY;
      const screenX = t.screenX;
      const screenY = t.screenY;

      const timer = window.setTimeout(() => {
        const cur = pending;
        pending = null;
        if (!cur) return;

        lastTrigger = { x: cur.startX, y: cur.startY, time: Date.now() };
        suppressClickUntil = Date.now() + 600;

        try {
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate(12);
          }
        } catch {
          // ignore vibration restrictions
        }

        const evt = new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX: cur.startX,
          clientY: cur.startY,
          screenX: cur.screenX,
          screenY: cur.screenY,
          button: 2,
          buttons: 2,
        });
        cur.target.dispatchEvent(evt);
      }, HOLD_MS);

      pending = {
        id: t.identifier,
        startX,
        startY,
        screenX,
        screenY,
        target,
        timer,
      };
    },
    { capture: true, passive: true }
  );

  window.addEventListener(
    'touchmove',
    (e: TouchEvent) => {
      if (!pending) return;
      if (e.touches.length !== 1) {
        cancelPending();
        return;
      }
      const t = Array.from(e.touches).find((item) => item.identifier === pending?.id);
      if (!t) {
        cancelPending();
        return;
      }
      if (Math.hypot(t.clientX - pending.startX, t.clientY - pending.startY) > MOVE_CANCEL_PX) {
        cancelPending();
      }
    },
    { capture: true, passive: true }
  );

  const onTouchRelease = (e: TouchEvent) => {
    cancelPending();
    if (Date.now() < suppressClickUntil && e.cancelable) {
      e.preventDefault();
    }
  };

  window.addEventListener('touchend', onTouchRelease, { capture: true, passive: false });
  window.addEventListener('touchcancel', cancelPending, { capture: true, passive: true });
  window.addEventListener('scroll', cancelPending, { capture: true, passive: true });

  window.addEventListener(
    'click',
    (e: MouseEvent) => {
      if (Date.now() < suppressClickUntil) {
        suppressClickUntil = 0;
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true
  );

  window.addEventListener(
    'contextmenu',
    (e: MouseEvent) => {
      const now = Date.now();
      if (e.isTrusted) {
        if (
          now - lastTrigger.time < 750 &&
          Math.hypot(e.clientX - lastTrigger.x, e.clientY - lastTrigger.y) < 32
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
        cancelPending();
        lastTrigger = { x: e.clientX, y: e.clientY, time: now };
        suppressClickUntil = now + 600;
      }
    },
    true
  );
}
