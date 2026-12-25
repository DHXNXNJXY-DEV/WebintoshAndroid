import React, { useState } from 'react';
import { FileItem } from '../../types/os';

interface AudacityAppProps {
  files: FileItem[];
  openFileId?: string;
  openFileSeq?: number;
  volume?: number;
  onSaveFile?: (parentId: string, name: string, dataUrl: string, sizeBytes: number) => void;
  onShowToast?: (msg: string) => void;
}

/**
 * Embedded Soundscaper (Audacity 4 web reimplementation) extracted from
 * https://github.com/mindscaper-org/Soundscaper into /public/soundscaper/.
 * Runs in pure editor-only mode (no landing page, header, or footer).
 */
export const AudacityApp: React.FC<AudacityAppProps> = () => {
  const [loaded, setLoaded] = useState(false);

  return (
    <div className="relative h-full w-full bg-[#1b1d24] overflow-hidden select-none">
      {!loaded && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#1b1d24] text-white/75 z-10 pointer-events-none">
          <div className="w-6 h-6 rounded-full border-2 border-white/20 border-t-[#3b82f6] animate-spin" />
          <span className="text-[12.5px] font-medium tracking-[-0.01em]">
            Loading Audacity…
          </span>
        </div>
      )}
      <iframe
        src="/soundscaper/index.html"
        title="Audacity Audio Editor"
        onLoad={() => setLoaded(true)}
        allow="microphone; autoplay; clipboard-read; clipboard-write; display-capture; speaker-selection"
        className="w-full h-full border-0 block bg-[#1b1d24]"
      />
    </div>
  );
};
