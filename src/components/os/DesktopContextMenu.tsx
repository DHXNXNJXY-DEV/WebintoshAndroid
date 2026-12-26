import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { getViewportScale, STAGE_HEIGHT, STAGE_WIDTH } from '../../utils/viewport';

export interface ContextMenuItem {
  label?: string;
  shortcut?: string;
  icon?: React.ReactNode;
  checked?: boolean;
  disabled?: boolean;
  divider?: boolean;
  action?: () => void;
  submenu?: ContextMenuItem[];
}

interface DesktopContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

interface SubmenuPanelProps {
  items: ContextMenuItem[];
  parentRect: { left: number; right: number; top: number; bottom: number };
  onCloseAll: () => void;
}

const SubmenuPanel: React.FC<SubmenuPanelProps> = ({ items, parentRect, onCloseAll }) => {
  const subRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ left: number; top: number; ready: boolean }>({
    left: parentRect.right - 2,
    top: parentRect.top - 4,
    ready: false,
  });

  useLayoutEffect(() => {
    const el = subRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const s = getViewportScale();
    const subW = rect.width / s;
    const subH = rect.height / s;
    let nextLeft = parentRect.right - 2;
    if (nextLeft + subW > STAGE_WIDTH - 8) {
      nextLeft = Math.max(8, parentRect.left - subW + 2);
    }
    let nextTop = parentRect.top - 4;
    const minTop = 28;
    const maxTop = Math.max(minTop, STAGE_HEIGHT - subH - 10);
    nextTop = Math.min(Math.max(minTop, nextTop), maxTop);
    setCoords({ left: nextLeft, top: nextTop, ready: true });
  }, [parentRect, items]);

  const hasCheckmark = items.some((it) => it.checked !== undefined);

  return (
    <div
      ref={subRef}
      role="menu"
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      className={`mac-popover fixed z-[995] min-w-[208px] max-w-[270px] rounded-[7px] p-1 text-[13px] leading-[18px] text-neutral-900 dark:text-neutral-100 select-none transition-opacity duration-75 ${
        coords.ready ? 'opacity-100' : 'opacity-0'
      }`}
      style={{ left: coords.left, top: coords.top }}
    >
      {items.map((sub, i) =>
        sub.divider ? (
          <div key={i} className="mx-2.5 my-[5px] border-t border-black/10 dark:border-white/15" />
        ) : (
          <button
            key={i}
            type="button"
            role="menuitem"
            disabled={sub.disabled}
            onClick={(e) => {
              e.stopPropagation();
              if (sub.disabled) return;
              onCloseAll();
              sub.action?.();
            }}
            className={`group w-full flex items-center justify-between gap-3 px-2.5 py-[4px] rounded-[4px] text-left whitespace-nowrap cursor-default transition-colors ${
              sub.disabled
                ? 'opacity-40'
                : 'hover:bg-[var(--mac-accent)] hover:text-white active:bg-[var(--mac-accent-hover)]'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0 truncate">
              {hasCheckmark && (
                <span className="w-3.5 h-3.5 shrink-0 flex items-center justify-center">
                  {sub.checked && <Check className="w-3 h-3" strokeWidth={2.5} />}
                </span>
              )}
              {sub.icon && <span className="shrink-0 flex items-center justify-center">{sub.icon}</span>}
              <span className="truncate">{sub.label}</span>
            </span>
            {sub.shortcut && (
              <span className="text-[11px] opacity-55 group-hover:opacity-90 shrink-0 tracking-tight">
                {sub.shortcut}
              </span>
            )}
          </button>
        )
      )}
    </div>
  );
};

export const DesktopContextMenu: React.FC<DesktopContextMenuProps> = ({ x, y, items, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: x,
    top: y,
    ready: false,
  });
  const [openSub, setOpenSub] = useState<{
    index: number;
    rect: { left: number; right: number; top: number; bottom: number };
  } | null>(null);
  const subCloseTimerRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const s = getViewportScale();
    const menuW = rect.width / s;
    const menuH = rect.height / s;
    const minTop = 28; // clear the 23px menu bar
    const maxTop = Math.max(minTop, STAGE_HEIGHT - menuH - 10);
    const maxLeft = Math.max(8, STAGE_WIDTH - menuW - 8);
    const nextLeft = Math.min(Math.max(8, x), maxLeft);
    const nextTop = Math.min(Math.max(minTop, y), maxTop);
    setPos({ left: nextLeft, top: nextTop, ready: true });
    setOpenSub(null);
  }, [x, y, items]);

  useEffect(() => {
    const handleOutside = (e: Event) => {
      const target = e.target as Node | null;
      if (ref.current && target && ref.current.contains(target)) return;
      onCloseRef.current();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    const initialWidth = window.innerWidth;
    const onResize = () => {
      const ae = document.activeElement as HTMLElement | null;
      const isEditable =
        ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable);
      if (isEditable && Math.abs(window.innerWidth - initialWidth) < 4) return;
      onCloseRef.current();
    };
    const onWindowChange = () => onCloseRef.current();

    // Capture phase ensures closing even when WindowFrame or apps call stopPropagation()
    window.addEventListener('mousedown', handleOutside, true);
    window.addEventListener('touchstart', handleOutside, true);
    window.addEventListener('wheel', handleOutside, { capture: true, passive: true });
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('blur', onWindowChange);
    return () => {
      if (subCloseTimerRef.current) window.clearTimeout(subCloseTimerRef.current);
      window.removeEventListener('mousedown', handleOutside, true);
      window.removeEventListener('touchstart', handleOutside, true);
      window.removeEventListener('wheel', handleOutside, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('blur', onWindowChange);
    };
  }, []);

  const hasCheckmark = items.some((it) => it.checked !== undefined);

  const openSubmenuForRow = (index: number, el: HTMLElement) => {
    if (subCloseTimerRef.current) {
      window.clearTimeout(subCloseTimerRef.current);
      subCloseTimerRef.current = null;
    }
    const stageEl = document.getElementById('webintosh-stage');
    const stageRect = stageEl ? stageEl.getBoundingClientRect() : { left: 0, top: 0 };
    const s = getViewportScale();
    const r = el.getBoundingClientRect();
    setOpenSub({
      index,
      rect: {
        left: (r.left - stageRect.left) / s,
        right: (r.right - stageRect.left) / s,
        top: (r.top - stageRect.top) / s,
        bottom: (r.bottom - stageRect.top) / s,
      },
    });
  };

  const scheduleCloseSub = () => {
    if (subCloseTimerRef.current) window.clearTimeout(subCloseTimerRef.current);
    subCloseTimerRef.current = window.setTimeout(() => setOpenSub(null), 130);
  };

  return (
    <div ref={ref} onMouseDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()}>
      <div
        ref={menuRef}
        role="menu"
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        className={`mac-popover fixed z-[990] min-w-[224px] max-w-[280px] rounded-[7px] p-1 text-[13px] leading-[18px] text-neutral-900 dark:text-neutral-100 select-none transition-opacity duration-75 ${
          pos.ready ? 'opacity-100' : 'opacity-0'
        }`}
        style={{ left: pos.left, top: pos.top }}
      >
        {items.map((item, i) => {
          if (item.divider) {
            return <div key={i} className="mx-2.5 my-[5px] border-t border-black/10 dark:border-white/15" />;
          }
          const hasSub = Boolean(item.submenu && item.submenu.length > 0);
          const isSubOpen = hasSub && openSub?.index === i;
          return (
            <button
              key={i}
              type="button"
              role="menuitem"
              aria-haspopup={hasSub || undefined}
              aria-expanded={hasSub ? isSubOpen : undefined}
              disabled={item.disabled}
              onMouseEnter={(e) => {
                if (hasSub && !item.disabled) {
                  openSubmenuForRow(i, e.currentTarget);
                } else {
                  scheduleCloseSub();
                }
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (item.disabled) return;
                if (hasSub) {
                  openSubmenuForRow(i, e.currentTarget);
                  return;
                }
                onCloseRef.current();
                item.action?.();
              }}
              className={`group w-full flex items-center justify-between gap-4 px-2.5 py-[4px] rounded-[4px] text-left whitespace-nowrap cursor-default transition-colors ${
                item.disabled
                  ? 'opacity-40'
                  : isSubOpen
                  ? 'bg-[var(--mac-accent)] text-white'
                  : 'hover:bg-[var(--mac-accent)] hover:text-white active:bg-[var(--mac-accent-hover)]'
              }`}
            >
              <span className="flex items-center gap-1.5 min-w-0 truncate">
                {hasCheckmark && (
                  <span className="w-3.5 h-3.5 shrink-0 flex items-center justify-center">
                    {item.checked && <Check className="w-3 h-3" strokeWidth={2.5} />}
                  </span>
                )}
                {item.icon && <span className="shrink-0 flex items-center justify-center">{item.icon}</span>}
                <span className="truncate">{item.label}</span>
              </span>
              {hasSub ? (
                <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70 group-hover:opacity-100" />
              ) : (
                item.shortcut && (
                  <span className="text-[11.5px] opacity-55 group-hover:opacity-90 shrink-0 tracking-tight">
                    {item.shortcut}
                  </span>
                )
              )}
            </button>
          );
        })}
      </div>

      {openSub && items[openSub.index]?.submenu && (
        <div
          onMouseEnter={() => {
            if (subCloseTimerRef.current) {
              window.clearTimeout(subCloseTimerRef.current);
              subCloseTimerRef.current = null;
            }
          }}
        >
          <SubmenuPanel
            items={items[openSub.index].submenu!}
            parentRect={openSub.rect}
            onCloseAll={() => onCloseRef.current()}
          />
        </div>
      )}
    </div>
  );
};
