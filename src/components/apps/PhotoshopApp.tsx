import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FileItem, FinderOpenRequest, WindowUnsavedState } from '../../types/os';
import { isImageFile, isPsdFile } from '../../utils/fileAssociations';
import { PhotoshopIcon } from '../icons/CatalinaIcons';

interface MiniPaintEmbedApi {
  ready: Promise<void>;
  on_save: ((payload: { blob: Blob; name: string }) => void | Promise<void>) | null;
  open: (source: string | Blob | File | object, options?: { name?: string }) => Promise<void>;
  export: (options?: { type?: 'PNG' | 'JPG' | 'WEBP' | 'AVIF' | 'TIFF' | 'JSON' | 'PSD'; quality?: number }) => Promise<Blob>;
  save: () => Promise<void>;
}

interface MiniPaintWindow extends Window {
  miniPaint?: MiniPaintEmbedApi;
  FileOpen?: {
    open_file?: () => Promise<void> | void;
  };
  DocumentFile?: {
    get_file?: () => { name?: string } | null;
    has_unsaved_changes?: () => boolean;
  };
  State?: {
    undo?: () => void;
    redo?: () => void;
    can_undo?: () => boolean;
    action_history?: unknown[];
  };
}

interface PhotoshopAppProps {
  files: FileItem[];
  openFileId?: string;
  openFileSeq?: number;
  onCreateFile: (parentId: string, name: string, content?: string) => void;
  onUpdateFile?: (fileId: string, patch: Partial<FileItem>) => void;
  onSaveImageFile?: (
    parentId: string,
    name: string,
    dataUrl: string,
    sizeBytes: number,
    mimeType?: string,
    isPsd?: boolean
  ) => void;
  onShowToast: (msg: string) => void;
  onOpenFinderDialog?: (req: FinderOpenRequest) => void;
  onUnsavedStateChange?: (state: WindowUnsavedState) => void;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error || new Error('Failed to read image data'));
    reader.readAsDataURL(blob);
  });
}

function createBlankCanvasBlob(width = 1280, height = 720): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    }
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not create blank canvas'));
    }, 'image/png');
  });
}

export const PhotoshopApp: React.FC<PhotoshopAppProps> = ({
  files,
  openFileId,
  openFileSeq,
  onCreateFile,
  onUpdateFile,
  onSaveImageFile,
  onShowToast,
  onOpenFinderDialog,
  onUnsavedStateChange,
}) => {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const openedFileIdRef = useRef<string | undefined>(undefined);
  const pendingFileRef = useRef<FileItem | null>(null);
  const nativeOpenFileRef = useRef<(() => Promise<void> | void) | null>(null);
  const lastSeqRef = useRef<number>(0);

  const [ready, setReady] = useState(false);
  const [docName, setDocName] = useState('Untitled-1.png');
  const [isDirty, setIsDirty] = useState(false);
  const [dropActive, setDropActive] = useState(false);

  const getMiniWindow = useCallback((): MiniPaintWindow | null => {
    try {
      return (iframeRef.current?.contentWindow as MiniPaintWindow | null) || null;
    } catch {
      return null;
    }
  }, []);

  const getApi = useCallback((): MiniPaintEmbedApi | null => {
    return getMiniWindow()?.miniPaint || null;
  }, [getMiniWindow]);

  const persistBlobToFinder = useCallback(
    async (blob: Blob, rawName: string, forceNew = false) => {
      const miniWin = getMiniWindow();
      const activeDocName = miniWin?.DocumentFile?.get_file?.()?.name;
      const cleanName = (rawName || activeDocName || docName || 'Untitled-1.png').trim();
      const isPsd = /\.(psd|psb)$/i.test(cleanName);
      const isJson = /\.json$/i.test(cleanName);
      const mime =
        blob.type ||
        (isPsd
          ? 'image/vnd.adobe.photoshop'
          : isJson
            ? 'application/json'
            : /\.jpe?g$/i.test(cleanName)
              ? 'image/jpeg'
              : /\.webp$/i.test(cleanName)
                ? 'image/webp'
                : 'image/png');

      if (isJson) {
        const text = await blob.text();
        if (!forceNew && openedFileIdRef.current && onUpdateFile) {
          onUpdateFile(openedFileIdRef.current, {
            content: text,
            mimeType: 'application/json',
            size: `${Math.max(1, Math.round(blob.size / 1024))} KB`,
            sizeBytes: blob.size,
            modified: 'Just now',
          });
          setIsDirty(false);
          onShowToast(`Saved ${cleanName}`);
          return;
        }
        onCreateFile('pictures', cleanName, text);
        setDocName(cleanName);
        setIsDirty(false);
        onShowToast(`Saved ${cleanName} to Pictures`);
        return;
      }

      const dataUrl = await blobToDataUrl(blob);
      const sizeText = `${Math.max(1, Math.round(blob.size / 1024))} KB`;

      if (!forceNew && openedFileIdRef.current && onUpdateFile) {
        onUpdateFile(openedFileIdRef.current, {
          name: cleanName,
          imageSrc: isPsd ? undefined : dataUrl,
          mediaUrl: isPsd ? dataUrl : undefined,
          mimeType: mime,
          size: sizeText,
          sizeBytes: blob.size,
          modified: 'Just now',
        });
        setDocName(cleanName);
        setIsDirty(false);
        onShowToast(`Saved ${cleanName}`);
        return;
      }

      if (onSaveImageFile) {
        onSaveImageFile('pictures', cleanName, dataUrl, blob.size, mime, isPsd);
      } else {
        onCreateFile('pictures', cleanName, dataUrl);
      }
      setDocName(cleanName);
      setIsDirty(false);
      onShowToast(`Saved ${cleanName} to Pictures`);
    },
    [docName, getMiniWindow, onCreateFile, onSaveImageFile, onShowToast, onUpdateFile]
  );

  const persistRef = useRef(persistBlobToFinder);
  persistRef.current = persistBlobToFinder;

  const openFinderFile = useCallback(
    async (file: FileItem) => {
      const api = getApi();
      if (!api) {
        pendingFileRef.current = file;
        return;
      }
      try {
        await api.ready;
        if (file.imageSrc) {
          if (file.imageSrc.startsWith('data:')) {
            await api.open(file.imageSrc, { name: file.name });
          } else {
            const resp = await fetch(file.imageSrc);
            const blob = await resp.blob();
            await api.open(blob, { name: file.name });
          }
        } else if (file.mediaUrl) {
          const resp = await fetch(file.mediaUrl);
          const blob = await resp.blob();
          await api.open(blob, { name: file.name });
        } else if (file.content) {
          const blob = new Blob([file.content], {
            type: file.mimeType || (/\.json$/i.test(file.name) ? 'application/json' : 'image/svg+xml'),
          });
          await api.open(blob, { name: file.name });
        } else {
          onShowToast(`"${file.name}" has no readable image data.`);
          return;
        }
        openedFileIdRef.current = file.id;
        setDocName(file.name);
        setIsDirty(false);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to open file in Photoshop';
        onShowToast(msg);
      }
    },
    [getApi, onShowToast]
  );

  const openBrowserFile = useCallback(
    async (file: File) => {
      const api = getApi();
      if (!api) return;
      try {
        await api.ready;
        await api.open(file, { name: file.name });
        openedFileIdRef.current = undefined;
        setDocName(file.name);
        setIsDirty(false);
        onShowToast(`Opened ${file.name}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unsupported image file';
        onShowToast(msg);
      }
    },
    [getApi, onShowToast]
  );

  const handleOpenDialog = useCallback(() => {
    if (!onOpenFinderDialog) {
      void nativeOpenFileRef.current?.();
      return;
    }
    onOpenFinderDialog({
      title: 'Open in Adobe Photoshop',
      initialFolder: 'pictures',
      accept: 'image/*,.psd,.psb,.json',
      filterLabel: 'Images, PSD & Layered JSON',
      fileFilter: (f) => isImageFile(f) || isPsdFile(f) || /\.json$/i.test(f.name),
      onSelectFinderFile: (file) => {
        void openFinderFile(file);
      },
      onSelectComputerFiles: (picked) => {
        if (picked[0]) void openBrowserFile(picked[0]);
      },
    });
  }, [onOpenFinderDialog, openBrowserFile, openFinderFile]);

  const handleSave = useCallback(async () => {
    const api = getApi();
    if (!api) return;
    try {
      await api.save();
    } catch {
      const blob = await api.export({ type: 'PNG' });
      await persistBlobToFinder(blob, docName, false);
    }
  }, [docName, getApi, persistBlobToFinder]);

  const openDialogRef = useRef(handleOpenDialog);
  openDialogRef.current = handleOpenDialog;

  const saveRef = useRef(handleSave);
  saveRef.current = handleSave;

  const handleOpenFromComputer = useCallback(() => {
    if (nativeOpenFileRef.current) {
      openedFileIdRef.current = undefined;
      void nativeOpenFileRef.current();
    } else {
      openDialogRef.current();
    }
  }, []);

  const openComputerRef = useRef(handleOpenFromComputer);
  openComputerRef.current = handleOpenFromComputer;

  const attachInFlightRef = useRef(false);
  const attachAttachedRef = useRef(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const handleIframeLoad = useCallback(() => {
    if (attachInFlightRef.current || attachAttachedRef.current) return;
    attachInFlightRef.current = true;
    setLoadFailed(false);
    let attempts = 0;
    const attach = async () => {
      const miniWin = getMiniWindow();
      const api = miniWin?.miniPaint;
      if (!api || !miniWin) {
        if (attempts < 200) {
          attempts += 1;
          window.setTimeout(attach, 50);
        } else {
          attachInFlightRef.current = false;
          setLoadFailed(true);
        }
        return;
      }

      await api.ready;

      // Integrate Save directly with Finder via miniPaint's Embed property
      api.on_save = async ({ blob, name }) => {
        await persistRef.current(blob, name, false);
      };

      // Integrate FileOpen.open_file property so miniPaint's native File -> Open File and Ctrl+O
      // launch Webintosh's Finder + Computer open dialog, while keeping the original native picker
      if (miniWin.FileOpen?.open_file && !nativeOpenFileRef.current) {
        nativeOpenFileRef.current = miniWin.FileOpen.open_file.bind(miniWin.FileOpen);
      }
      if (miniWin.FileOpen) {
        miniWin.FileOpen.open_file = async () => {
          openDialogRef.current();
        };
      }

      // Wire the buttons inside miniPaint's own menu bar
      const doc = miniWin.document;
      const finderBtn = doc.getElementById('wb_open_finder');
      const computerBtn = doc.getElementById('wb_open_computer');
      const saveBtn = doc.getElementById('wb_save_finder');
      if (finderBtn) finderBtn.onclick = () => openDialogRef.current();
      if (computerBtn) computerBtn.onclick = () => openComputerRef.current();
      if (saveBtn) saveBtn.onclick = () => void saveRef.current();

      attachAttachedRef.current = true;
      attachInFlightRef.current = false;
      setReady(true);

      if (pendingFileRef.current) {
        const pending = pendingFileRef.current;
        pendingFileRef.current = null;
        await openFinderFile(pending);
      }
    };
    void attach();
  }, [getMiniWindow, openFinderFile]);

  useEffect(() => {
    if (ready) return;
    const win = getMiniWindow();
    if (win?.document?.readyState === 'complete' && win.miniPaint) {
      handleIframeLoad();
    }
  }, [getMiniWindow, handleIframeLoad, ready]);

  // Open requested Finder file when launched or dispatched via Dock/Finder
  useEffect(() => {
    if (!openFileId) return;
    const seq = openFileSeq || 1;
    if (seq === lastSeqRef.current) return;
    const file = files.find((f) => f.id === openFileId);
    if (!file) return;
    lastSeqRef.current = seq;
    if (ready) {
      void openFinderFile(file);
    } else {
      pendingFileRef.current = file;
    }
  }, [files, openFileId, openFileSeq, openFinderFile, ready]);

  // Poll miniPaint undo/document state lightly so Close Without Saving prompts only when edits exist
  useEffect(() => {
    if (!ready) return;
    const id = window.setInterval(() => {
      try {
        const win = getMiniWindow();
        const hasHistory =
          Boolean(win?.State?.can_undo?.()) ||
          (Array.isArray(win?.State?.action_history) && win.State.action_history.length > 0);
        const hasUnsaved = win?.DocumentFile?.has_unsaved_changes?.();
        if (hasHistory && hasUnsaved !== false) {
          setIsDirty(true);
        }
      } catch {
        // ignore cross-frame timing errors
      }
    }, 1200);
    return () => window.clearInterval(id);
  }, [getMiniWindow, ready]);

  useEffect(() => {
    onUnsavedStateChange?.(
      isDirty
        ? {
            dirty: true,
            docName,
            onSave: () => saveRef.current(),
          }
        : { dirty: false }
    );
  }, [docName, isDirty, onUnsavedStateChange]);

  const handleNewCanvas = useCallback(async () => {
    const api = getApi();
    if (!api) return;
    try {
      const blank = await createBlankCanvasBlob(1280, 720);
      await api.open(blank, { name: 'Untitled-1.png' });
      openedFileIdRef.current = undefined;
      setDocName('Untitled-1.png');
      setIsDirty(false);
      onShowToast('Created new 1280×720 canvas');
    } catch {
      onShowToast('Could not create canvas');
    }
  }, [getApi, onShowToast]);

  const handleUndoRedo = useCallback(
    (dir: 'undo' | 'redo') => {
      try {
        const win = getMiniWindow();
        if (dir === 'undo') win?.State?.undo?.();
        else win?.State?.redo?.();
      } catch {
        // ignore
      }
    },
    [getMiniWindow]
  );

  // Listen to macOS top MenuBar actions for Photoshop
  useEffect(() => {
    const onMenuAction = (e: Event) => {
      const detail = (e as CustomEvent<{ action: string }>).detail;
      if (!detail) return;
      switch (detail.action) {
        case 'new':
          void handleNewCanvas();
          break;
        case 'open':
          openDialogRef.current();
          break;
        case 'save':
          void saveRef.current();
          break;
        case 'undo':
          handleUndoRedo('undo');
          break;
        case 'redo':
          handleUndoRedo('redo');
          break;
      }
    };
    window.addEventListener('photoshop-menu-action', onMenuAction);
    return () => window.removeEventListener('photoshop-menu-action', onMenuAction);
  }, [handleNewCanvas, handleUndoRedo]);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDropActive(false);

      const finderJson = e.dataTransfer.getData('application/x-webintosh-file-ids');
      if (finderJson) {
        try {
          const ids = JSON.parse(finderJson) as string[];
          const file = files.find((f) => ids.includes(f.id));
          if (file) {
            if (isImageFile(file) || isPsdFile(file) || /\.json$/i.test(file.name)) {
              void openFinderFile(file);
            } else {
              onShowToast(`Adobe Photoshop cannot open "${file.name}".`);
            }
          }
          return;
        } catch {
          // fall through
        }
      }

      const dropped = Array.from(e.dataTransfer.files || []);
      if (dropped.length > 0) {
        void openBrowserFile(dropped[0]);
      }
    },
    [files, onShowToast, openBrowserFile, openFinderFile]
  );

  return (
    <div
      className="w-full h-full bg-[#2b2d31] select-none relative overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        if (!dropActive) setDropActive(true);
      }}
      onDragLeave={() => setDropActive(false)}
      onDrop={handleDrop}
    >
      {!ready && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#232529] text-neutral-300 gap-2.5">
          <PhotoshopIcon size={44} className="shadow-lg" />
          <div className="text-[12.5px] font-medium text-neutral-200">
            {loadFailed ? 'Adobe Photoshop could not initialize.' : 'Starting Adobe Photoshop…'}
          </div>
          {loadFailed && (
            <button
              type="button"
              onClick={() => {
                attachInFlightRef.current = false;
                attachAttachedRef.current = false;
                setLoadFailed(false);
                if (iframeRef.current) {
                  iframeRef.current.src = '/minipaint/index.html';
                }
              }}
              className="px-3 py-1 rounded bg-[#0066cc] text-white text-[12px] font-medium hover:bg-[#0b76e0]"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {dropActive && (
        <div className="absolute inset-0 z-30 bg-[#001e36]/70 border-2 border-dashed border-[#31a8ff] flex items-center justify-center pointer-events-none">
          <div className="px-4 py-2 rounded-[8px] bg-[#1a1c20]/95 border border-[#31a8ff]/50 text-[13px] font-medium text-white shadow-lg">
            Drop image or PSD file to open in Photoshop
          </div>
        </div>
      )}

      <iframe
        ref={iframeRef}
        src="/minipaint/index.html"
        title="Adobe Photoshop"
        onLoad={handleIframeLoad}
        className="w-full h-full border-0 block bg-[#2b2d31]"
      />
    </div>
  );
};
