import React, { useState } from 'react';
import { FileItem } from '../../types/os';

interface KubeezCutAppProps {
  files: FileItem[];
  openFileId?: string;
  openFileSeq?: number;
  onShowToast?: (msg: string) => void;
}

/**
 * Embedded KubeezCut (open-source browser video editor) fetched from
 * https://github.com/KubeezMedia/KubeezCut into /public/kubeezcut/
 * by scripts/fetch-kubeezcut.py during the GitHub Actions build workflow.
 */
export const KubeezCutApp: React.FC<KubeezCutAppProps> = () => {
  const [loaded, setLoaded] = useState(false);

  return (
    <div className="relative h-full w-full bg-[#09090b] overflow-hidden select-none">
      {!loaded && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#09090b] text-white/75 z-10 pointer-events-none">
          <div className="w-6 h-6 rounded-full border-2 border-white/20 border-t-[#6366f1] animate-spin" />
          <span className="text-[12.5px] font-medium tracking-[-0.01em]">
            Loading KubeezCut…
          </span>
        </div>
      )}
      <iframe
        src="/kubeezcut/index.html#/projects"
        title="KubeezCut Video Editor"
        onLoad={() => setLoaded(true)}
        allow="camera; microphone; autoplay; clipboard-read; clipboard-write; display-capture; fullscreen"
        className="w-full h-full border-0 block bg-[#09090b]"
      />
    </div>
  );
};
