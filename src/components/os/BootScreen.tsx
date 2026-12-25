import React, { useEffect, useRef, useState } from 'react';
import { AppleLogo } from '../icons/CatalinaIcons';

interface BootScreenProps {
  visible: boolean;
  onComplete: () => void;
}

type BootStage = 'verbose' | 'handoff' | 'apple';

interface VerboseEntry {
  delay: number;
  text: string;
}

const VERBOSE_LOG: VerboseEntry[] = [
  { delay: 40, text: 'Webintosh EFI Boot Loader (x86_64) — boot-args="-v debug=0x100"' },
  { delay: 110, text: 'PMAP: PCID enabled · NX/XD enabled · SMEP/SMAP initialized' },
  { delay: 180, text: 'Darwin Kernel Version 19.6.0: Webintosh XNU-6153.141.2~1/RELEASE_X86_64' },
  { delay: 250, text: 'vm_page_bootstrap: 4194304 free pages and 163840 wired pages' },
  { delay: 320, text: 'kext submap [0xffffff7f80a00000 - 0xffffff8000000000], kernel text [0xffffff8000200000 - 0xffffff8000c00000]' },
  { delay: 390, text: 'zone leak detection disabled · standard timeslicing quantum is 10000 us' },
  { delay: 460, text: 'ACPI: RSDP 0x00000000E00F0000 000024 (v02 WEBNTSH)' },
  { delay: 540, text: 'AppleACPICPU: ProcessorId=0..7 LocalApicId=0..7 Enabled' },
  { delay: 620, text: 'calling mpo_policy_init for Sandbox · AMFI: boot-args allow unsigned kexts' },
  { delay: 710, text: 'IOAPIC: Version 0x20 Vectors 64:87 · IOPCIFamily: 16 virtual bridges' },
  { delay: 800, text: 'AppleNVMeController: Link width x4 Gen3, controller ready (4096B sector)' },
  { delay: 900, text: 'apfs_vfsop_mount: mounted volume "Macintosh HD" (Catalina 10.15.7 19H2, rw)' },
  { delay: 1000, text: 'apfs_vfsop_mount: mounted volume "Macintosh HD - Data" (firmlinked)' },
  { delay: 1110, text: 'BSD root: disk1s5, major 1, minor 6 · /sbin/launchd[1] started' },
  { delay: 1220, text: 'CoreAudio: WebAudio HAL driver attached (48000Hz stereo output)' },
  { delay: 1330, text: 'IOGraphics: CoreDisplay framebuffer initialized 1280x720@60Hz RGBA8' },
  { delay: 1440, text: 'IOConsoleUsers: time(0) 0->0, lin 0, llk 1, gIOScreenLockState 3, hs 0, bs 0' },
  { delay: 1550, text: 'com.apple.xpc.launchd[1]: bootstrap system domain · starting WindowServer[142]' },
  { delay: 1670, text: 'WindowServer[142]: CoreDisplay_Init: virtual GPU compositor online' },
  { delay: 1790, text: 'loginwindow[168]: Aqua graphics handoff ready -> switching to Apple boot framebuffer...' },
];

export const BootScreen: React.FC<BootScreenProps> = ({ visible, onComplete }) => {
  const [stage, setStage] = useState<BootStage>('verbose');
  const [visibleLines, setVisibleLines] = useState<string[]>([]);
  const [progress, setProgress] = useState(0);
  const [fading, setFading] = useState(false);
  const logContainerRef = useRef<HTMLDivElement>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!visible) {
      setStage('verbose');
      setVisibleLines([]);
      setProgress(0);
      setFading(false);
      return;
    }

    setStage('verbose');
    setVisibleLines([]);
    setProgress(0);
    setFading(false);

    const timers: number[] = [];

    // Phase 1: macOS verbose (-v) kernel & launchd boot log
    VERBOSE_LOG.forEach(({ delay, text }) => {
      timers.push(
        window.setTimeout(() => {
          setVisibleLines((prev) => [...prev, text]);
        }, delay)
      );
    });

    // Brief black modeset handoff (as on real Mac GPU switch) -> Phase 2: Apple logo + progress bar
    const handoffAt = 1980;
    const appleStartAt = 2120;

    timers.push(window.setTimeout(() => setStage('handoff'), handoffAt));
    timers.push(window.setTimeout(() => setStage('apple'), appleStartAt));

    // Phase 2: Authentic macOS boot progress curve
    const progressSteps: Array<{ delay: number; value: number }> = [
      { delay: appleStartAt + 140, value: 12 },
      { delay: appleStartAt + 420, value: 26 },
      { delay: appleStartAt + 780, value: 44 },
      { delay: appleStartAt + 1140, value: 64 },
      { delay: appleStartAt + 1500, value: 82 },
      { delay: appleStartAt + 1840, value: 94 },
      { delay: appleStartAt + 2140, value: 100 },
    ];

    progressSteps.forEach(({ delay, value }) => {
      timers.push(window.setTimeout(() => setProgress(value), delay));
    });

    timers.push(window.setTimeout(() => setFading(true), appleStartAt + 2400));
    timers.push(window.setTimeout(() => onCompleteRef.current(), appleStartAt + 2720));

    return () => {
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [visible]);

  useEffect(() => {
    const el = logContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [visibleLines]);

  if (!visible) return null;

  return (
    <div
      aria-label="Booting Webintosh"
      className="fixed inset-0 z-[1400] bg-black select-none overflow-hidden"
    >
      {stage === 'verbose' && (
        <div
          ref={logContainerRef}
          className="w-full h-full px-5 py-4 overflow-hidden font-mono text-[11.5px] leading-[17px] text-[#e6e6e6] tracking-[-0.01em]"
        >
          {visibleLines.map((line, idx) => (
            <div key={idx} className="whitespace-pre-wrap break-all">
              {line}
            </div>
          ))}
          <div className="inline-block w-[7px] h-[13px] bg-[#e6e6e6] align-middle mt-0.5 animate-pulse" />
        </div>
      )}

      {stage === 'apple' && (
        <div className="w-full h-full flex flex-col items-center justify-center">
          <div
            className={`flex flex-col items-center -mt-4 transition-opacity duration-300 ${
              fading ? 'opacity-0' : 'opacity-100'
            }`}
          >
            <AppleLogo className="w-[72px] h-[88px] text-white" />
            <div className="mt-14 w-[212px] h-[5px] rounded-full bg-white/25 overflow-hidden">
              <div
                className="h-full rounded-full bg-white transition-[width] duration-300 ease-out"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
