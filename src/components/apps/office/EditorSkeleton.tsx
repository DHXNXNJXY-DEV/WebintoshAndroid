import React from 'react';

const TOOLBAR_GROUPS = ['w-[63px]', 'w-[234px]', 'w-[189px]'];
const PAGE_LINES = 18;

/**
 * Authentic editor skeleton adapted from baotlake/office-website
 * (src/components/editor/editor-skeleton.tsx). Renders immediately under the
 * editor iframe so the window never flashes blank while ONLYOFFICE boots.
 */
export const EditorSkeleton: React.FC<{ label?: string }> = ({ label }) => (
  <div
    aria-hidden="true"
    className="absolute inset-0 flex flex-col overflow-hidden bg-[#f3f3f3]"
  >
    {/* Tab strip */}
    <div className="flex h-10 shrink-0 items-center justify-between gap-5 px-5 border-b border-black/5">
      <div className="flex items-center gap-5">
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className="h-2.5 w-[48px] rounded-[2px] bg-[#e5e5e5] animate-pulse" />
        ))}
      </div>
      {label && (
        <span className="text-[11px] font-medium text-neutral-500">
          Loading {label}…
        </span>
      )}
    </div>

    {/* Ribbon toolbar */}
    <div className="shrink-0 px-2.5 pt-1.5">
      <div className="flex h-[84px] items-center gap-3 rounded-lg bg-white px-2.5 shadow-[0_1px_3px_0_rgba(0,0,0,0.08),0_1px_2px_0_rgba(0,0,0,0.05)]">
        {TOOLBAR_GROUPS.map((widthClass) => (
          <div key={widthClass} className={`flex shrink-0 flex-col gap-[6px] ${widthClass}`}>
            <span className="h-5 rounded-[3px] bg-[#f4f4f4]" />
            <span className="h-5 rounded-[3px] bg-[#f4f4f4]" />
          </div>
        ))}
        <span className="h-11 min-w-0 flex-1 rounded-[3px] bg-[#f4f4f4]" />
      </div>
    </div>

    {/* Document page canvas */}
    <div className="min-h-0 flex-1 overflow-hidden px-4">
      <div className="mx-auto mt-8 flex w-full max-w-[794px] flex-col gap-6 rounded-[2px] border border-[#dde0e5] bg-white px-16 pt-14 pb-10 shadow-[0_1px_4px_rgba(0,0,0,0.04)]">
        {Array.from({ length: PAGE_LINES }, (_, i) => (
          <span
            key={i}
            className={`h-3 rounded-[2px] bg-black/[0.045] ${i % 5 === 4 ? 'w-3/5' : 'w-full'}`}
          />
        ))}
      </div>
    </div>
  </div>
);
