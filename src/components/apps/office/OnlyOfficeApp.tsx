import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Download, FilePlus2, FolderOpen, Save } from 'lucide-react';
import { FileItem, FinderOpenRequest, WindowUnsavedState } from '../../../types/os';
import {
  DocsEditorInstance,
  OFFICE_DEFAULT_EXT,
  OFFICE_DEFAULT_NAME,
  OFFICE_VERSION_ROOT,
  OfficeDocType,
  bytesToDataUrl,
  ensureOfficeWorkerReady,
  getFileExt,
  loadDocsApi,
  releaseEditorDownloads,
  resolveSupportedExt,
  warmEditor,
  withExtension,
} from './officeConfig';
import { EditorSkeleton } from './EditorSkeleton';
import { createFetchProxy, createXHRProxy, patchDownload, patchPrint } from './officeProxies';
import { OfficeServer, OfficeServerSavePayload } from './officeServer';

export interface OfficeAppProps {
  files?: FileItem[];
  openFileId?: string;
  openFileSeq?: number;
  onCreateFile: (parentId: string, name: string, content?: string) => void;
  onUpdateFile?: (fileId: string, patch: Partial<FileItem>) => void;
  onSaveOfficeFile?: (
    parentId: string,
    name: string,
    dataUrl: string,
    sizeBytes: number,
    mimeType: string
  ) => string;
  onShowToast?: (msg: string) => void;
  onOpenFinderDialog?: (req: FinderOpenRequest) => void;
  onUnsavedStateChange?: (state: WindowUnsavedState) => void;
}

interface OnlyOfficeAppProps extends OfficeAppProps {
  appId: 'word' | 'excel' | 'powerpoint';
  docType: OfficeDocType;
  appLabel: string;
  accentClass: string;
  accentHoverClass: string;
  accentBorderClass: string;
  accentSpinnerClass: string;
  accept: string;
  filterLabel: string;
  fileFilter: (file: FileItem) => boolean;
}

type EditorFrameWindow = Window &
  typeof globalThis & {
    Asc?: {
      editor?: {
        asc_DownloadAs?: (opts: unknown) => void;
        asc_Print?: () => void;
        Undo?: () => void;
        Redo?: () => void;
        asc_Undo?: () => void;
        asc_Redo?: () => void;
      };
      asc_CDownloadOptions?: new (fileType: number) => unknown;
      c_oAscFileType?: Record<string, number>;
    };
  };

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function scheduleIdle(fn: () => void, fallbackMs = 1200): () => void {
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (typeof win.requestIdleCallback === 'function') {
    const id = win.requestIdleCallback(fn, { timeout: fallbackMs + 800 });
    return () => win.cancelIdleCallback?.(id);
  }
  const timer = window.setTimeout(fn, fallbackMs);
  return () => window.clearTimeout(timer);
}

export const OnlyOfficeApp: React.FC<OnlyOfficeAppProps> = ({
  appId,
  docType,
  appLabel,
  accentClass,
  accentHoverClass,
  accentBorderClass,
  accentSpinnerClass,
  accept,
  filterLabel,
  fileFilter,
  files = [],
  openFileId,
  openFileSeq,
  onCreateFile,
  onUpdateFile,
  onSaveOfficeFile,
  onShowToast,
  onOpenFinderDialog,
  onUnsavedStateChange,
}) => {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const placeholderId = `onlyoffice-${appId}-${reactId}`;

  const containerRef = useRef<HTMLDivElement>(null);
  const serverRef = useRef<OfficeServer | null>(null);
  const editorRef = useRef<DocsEditorInstance | null>(null);
  const openedFileIdRef = useRef<string | undefined>(undefined);
  const lastSeqRef = useRef<number>(0);
  const initStartedRef = useRef(false);
  const mountedRef = useRef(true);
  const idleCancelRef = useRef<(() => void) | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [docName, setDocName] = useState(OFFICE_DEFAULT_NAME[docType]);
  const [isDirty, setIsDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dropActive, setDropActive] = useState(false);

  const getEditorFrame = useCallback((): HTMLIFrameElement | null => {
    return containerRef.current?.querySelector<HTMLIFrameElement>('iframe') || null;
  }, []);

  const persistSavedPayload = useCallback(
    async (payload: OfficeServerSavePayload) => {
      const dataUrl = await bytesToDataUrl(payload.bytes, payload.mimeType);
      const sizeStr = formatFileSize(payload.bytes.length);

      if (openedFileIdRef.current && onUpdateFile) {
        onUpdateFile(openedFileIdRef.current, {
          name: payload.name,
          mediaUrl: dataUrl,
          mimeType: payload.mimeType,
          size: sizeStr,
          sizeBytes: payload.bytes.length,
          modified: 'Just now',
          content: undefined,
        });
        setDocName(payload.name);
        setIsDirty(false);
        onShowToast?.(`Saved ${payload.name}`);
        return;
      }

      if (onSaveOfficeFile) {
        const newId = onSaveOfficeFile(
          'documents',
          payload.name,
          dataUrl,
          payload.bytes.length,
          payload.mimeType
        );
        openedFileIdRef.current = newId;
      } else {
        onCreateFile('documents', payload.name, '');
      }
      setDocName(payload.name);
      setIsDirty(false);
      onShowToast?.(`Saved ${payload.name} to Documents`);
    },
    [onCreateFile, onSaveOfficeFile, onShowToast, onUpdateFile]
  );

  const persistRef = useRef(persistSavedPayload);
  persistRef.current = persistSavedPayload;

  const toastRef = useRef(onShowToast);
  toastRef.current = onShowToast;

  const destroyCurrentEditor = useCallback(() => {
    idleCancelRef.current?.();
    idleCancelRef.current = null;
    try {
      editorRef.current?.destroyEditor?.();
    } catch {
      // ignore teardown errors
    }
    editorRef.current = null;
    // Container has no React children so imperative placeholder reset is safe
    const host = containerRef.current;
    if (host) {
      host.replaceChildren();
      const target = document.createElement('div');
      target.id = placeholderId;
      target.className = 'w-full h-full';
      host.appendChild(target);
    }
  }, [placeholderId]);

  const mountEditor = useCallback(
    async (loader: (server: OfficeServer) => Promise<void>, deferFrame = false) => {
      setLoading(true);
      setErrorMsg(null);

      destroyCurrentEditor();
      serverRef.current?.dispose();

      const server = new OfficeServer(docType, {
        getUserName: () => 'User',
        onSaveDocument: async (payload) => {
          await persistRef.current(payload);
        },
        onDirtyChange: (dirty) => {
          if (mountedRef.current) setIsDirty(dirty);
        },
      });
      serverRef.current = server;

      try {
        // Start SW cache + parallel asset chain warm (non-blocking) alongside template/file prep and DocsAPI
        void ensureOfficeWorkerReady();
        void warmEditor(docType, { priority: 'high' });
        await Promise.all([loader(server), loadDocsApi()]);
        if (deferFrame) {
          // Let the macOS window opening frame paint cleanly before mounting the heavy iframe
          await new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          });
        }

        const DocsAPI = (window as Window & { DocsAPI?: Awaited<ReturnType<typeof loadDocsApi>> }).DocsAPI;
        if (!mountedRef.current || !DocsAPI?.DocEditor || serverRef.current !== server) return;

        const doc = server.getDocument();
        setDocName(doc.title);
        server.setClient(DocsAPI.DocEditor.version());

        const attachFrameProxies = () => {
          const frame = getEditorFrame();
          const win = frame?.contentWindow as EditorFrameWindow | null;
          if (!win || !frame?.contentDocument) return;

          const xhrProxy = createXHRProxy(win.XMLHttpRequest, () => win.document.baseURI);
          xhrProxy.use((req) => server.handleRequest(req));

          const fetchProxy = createFetchProxy(win);
          fetchProxy.use((req) => server.handleRequest(req));

          const NativeWorker = win.Worker;
          const WrappedWorker = function (url: string | URL, options?: WorkerOptions) {
            const resolved = new URL(url, win.document.baseURI);
            if (resolved.origin !== window.location.origin) {
              const at = resolved.pathname.search(/\/(sdkjs|web-apps)\//);
              const localPath =
                at >= 0 ? `${OFFICE_VERSION_ROOT}${resolved.pathname.slice(at)}` : resolved.pathname;
              return new NativeWorker(`${window.location.origin}${localPath}${resolved.search}`, options);
            }
            return new NativeWorker(resolved.href, options);
          } as unknown as typeof Worker;

          Object.assign(win, {
            io: server.createSocket,
            XMLHttpRequest: xhrProxy,
            fetch: fetchProxy,
            Worker: WrappedWorker,
          });
        };

        editorRef.current = new DocsAPI.DocEditor(placeholderId, {
          documentType: docType,
          document: {
            fileType: doc.fileType,
            key: doc.key,
            title: doc.title,
            url: doc.url,
            permissions: {
              edit: true,
              chat: false,
              comment: true,
              rename: true,
              protect: true,
              review: true,
              print: true,
              download: true,
              copy: true,
            },
          },
          editorConfig: {
            lang: 'en',
            coEditing: { mode: 'fast', change: false },
            user: server.getUser(),
            customization: {
              uiTheme: 'theme-light',
              about: false,
              feedback: false,
              help: false,
              compactToolbar: false,
              compactHeader: true,
              toolbarHideFileName: true,
              forcesave: true,
              logo: { visible: false },
              layout: {
                header: {
                  users: false,
                  editMode: false,
                  user: false,
                  save: true,
                },
              },
              features: {
                spellcheck: { change: false },
              },
            },
          },
          events: {
            onAppReady: () => {
              attachFrameProxies();
            },
            onDocumentReady: () => {
              const frame = getEditorFrame();
              if (frame?.contentWindow) {
                patchPrint(frame.contentWindow, () => server.expectPrint());
                patchDownload(frame.contentWindow, () => server.expectDownload());
              }
              if (mountedRef.current) setLoading(false);
              // Lazily warm x2t.wasm during idle time after editor is interactive
              idleCancelRef.current?.();
              idleCancelRef.current = scheduleIdle(() => {
                if (mountedRef.current && serverRef.current === server) {
                  server.warmupConverter();
                }
              }, 1200);
            },
            onDocumentStateChange: (e: { data: boolean }) => {
              if (mountedRef.current && e?.data) setIsDirty(true);
            },
            onRequestRename: (e: { data?: string }) => {
              const nextName = e?.data?.trim();
              if (!nextName) return;
              server.setTitle(nextName);
              if (mountedRef.current) {
                setDocName(server.title);
                setIsDirty(true);
              }
            },
            onError: (e: { data?: { errorDescription?: string } }) => {
              const desc = e?.data?.errorDescription || `Could not initialize ${appLabel}`;
              if (mountedRef.current) {
                setErrorMsg(desc);
                setLoading(false);
              }
            },
          },
          type: 'desktop',
          width: '100%',
          height: '100%',
        });
      } catch (err) {
        if (!mountedRef.current || serverRef.current !== server) return;
        const msg = err instanceof Error ? err.message : `Failed to load ${appLabel}`;
        setErrorMsg(msg);
        setLoading(false);
      }
    },
    [appLabel, destroyCurrentEditor, docType, getEditorFrame, placeholderId]
  );

  const handleNewDocument = useCallback(() => {
    openedFileIdRef.current = undefined;
    setIsDirty(false);
    void mountEditor(async (server) => {
      await server.openNew();
    });
  }, [mountEditor]);

  const openFinderFile = useCallback(
    async (file: FileItem, deferFrame = false) => {
      try {
        let bytes: ArrayBuffer;
        if (file.mediaUrl) {
          const resp = await fetch(file.mediaUrl);
          bytes = await resp.arrayBuffer();
        } else if (typeof file.content === 'string') {
          bytes = new TextEncoder().encode(file.content).buffer;
        } else {
          onShowToast?.(`"${file.name}" has no readable content.`);
          return;
        }
        const ext = resolveSupportedExt(file.name, docType);
        openedFileIdRef.current = file.id;
        setIsDirty(false);
        await mountEditor(async (server) => {
          await server.openBytes(bytes, file.name, ext);
        }, deferFrame);
      } catch (err) {
        toastRef.current?.(
          err instanceof Error ? err.message : `Unable to open "${file.name}" in ${appLabel}`
        );
      }
    },
    [appLabel, docType, mountEditor, onShowToast]
  );

  const openComputerFile = useCallback(
    async (file: File) => {
      try {
        const bytes = await file.arrayBuffer();
        const ext = resolveSupportedExt(file.name, docType);
        openedFileIdRef.current = undefined;
        setIsDirty(false);
        await mountEditor(async (server) => {
          await server.openBytes(bytes, file.name, ext);
        });
        toastRef.current?.(`Opened ${file.name}`);
      } catch (err) {
        toastRef.current?.(err instanceof Error ? err.message : `Unable to open "${file.name}"`);
      }
    },
    [docType, mountEditor]
  );

  const triggerExport = useCallback(
    (mode: 'save' | 'download') => {
      const server = serverRef.current;
      const win = getEditorFrame()?.contentWindow as EditorFrameWindow | null;
      const asc = win?.Asc;
      const formatKey = docType === 'word' ? 'DOCX' : docType === 'cell' ? 'XLSX' : 'PPTX';
      const fileTypeCode = asc?.c_oAscFileType?.[formatKey];
      if (!server || !asc?.editor?.asc_DownloadAs || !asc.asc_CDownloadOptions || fileTypeCode === undefined) {
        toastRef.current?.('Editor is still loading…');
        return;
      }
      if (mode === 'download') server.expectDownload();
      asc.editor.asc_DownloadAs(new asc.asc_CDownloadOptions(fileTypeCode));
    },
    [docType, getEditorFrame]
  );

  const triggerPrint = useCallback(() => {
    const server = serverRef.current;
    const win = getEditorFrame()?.contentWindow as EditorFrameWindow | null;
    if (!server || !win?.Asc?.editor?.asc_Print) return;
    server.expectPrint();
    win.Asc.editor.asc_Print();
  }, [getEditorFrame]);

  const handleOpenDialog = useCallback(() => {
    if (!onOpenFinderDialog) {
      fileInputRef.current?.click();
      return;
    }
    onOpenFinderDialog({
      title: `Open in ${appLabel}`,
      initialFolder: 'documents',
      accept,
      filterLabel,
      fileFilter,
      onSelectFinderFile: (file) => {
        void openFinderFile(file);
      },
      onSelectComputerFiles: (picked) => {
        if (picked[0]) void openComputerFile(picked[0]);
      },
    });
  }, [accept, appLabel, fileFilter, filterLabel, onOpenFinderDialog, openComputerFile, openFinderFile]);

  // Initial launch
  useEffect(() => {
    mountedRef.current = true;
    if (!initStartedRef.current) {
      initStartedRef.current = true;

      if (openFileId) {
        const target = files.find((f) => f.id === openFileId);
        if (target) {
          lastSeqRef.current = openFileSeq || 1;
          void openFinderFile(target, true);
        } else {
          void mountEditor(async (server) => {
            await server.openNew();
          }, true);
        }
      } else {
        void mountEditor(async (server) => {
          await server.openNew();
        }, true);
      }
    }

    return () => {
      mountedRef.current = false;
      releaseEditorDownloads();
      destroyCurrentEditor();
      serverRef.current?.dispose();
      serverRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Subsequent Finder opens while window is already open
  useEffect(() => {
    if (!initStartedRef.current || !openFileId) return;
    const seq = openFileSeq || 1;
    if (seq === lastSeqRef.current) return;
    const target = files.find((f) => f.id === openFileId);
    if (!target) return;
    lastSeqRef.current = seq;
    void openFinderFile(target);
  }, [files, openFileId, openFileSeq, openFinderFile]);

  // Wire Webintosh "Close without saving?" prompt
  useEffect(() => {
    onUnsavedStateChange?.(
      isDirty
        ? {
            dirty: true,
            docName,
            onSave: () => triggerExport('save'),
          }
        : { dirty: false }
    );
  }, [docName, isDirty, onUnsavedStateChange, triggerExport]);

  // Wire macOS top MenuBar actions
  useEffect(() => {
    const onMenuAction = (e: Event) => {
      const detail = (e as CustomEvent<{ appId?: string; action?: string }>).detail;
      if (!detail || detail.appId !== appId) return;
      const win = getEditorFrame()?.contentWindow as EditorFrameWindow | null;
      switch (detail.action) {
        case 'new':
          handleNewDocument();
          break;
        case 'open':
          handleOpenDialog();
          break;
        case 'save':
          triggerExport('save');
          break;
        case 'export':
          triggerExport('download');
          break;
        case 'print':
          triggerPrint();
          break;
        case 'undo':
          (win?.Asc?.editor?.Undo ?? win?.Asc?.editor?.asc_Undo)?.();
          break;
        case 'redo':
          (win?.Asc?.editor?.Redo ?? win?.Asc?.editor?.asc_Redo)?.();
          break;
      }
    };
    window.addEventListener('office-menu-action', onMenuAction);
    return () => window.removeEventListener('office-menu-action', onMenuAction);
  }, [appId, getEditorFrame, handleNewDocument, handleOpenDialog, triggerExport, triggerPrint]);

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
            if (fileFilter(file)) void openFinderFile(file);
            else toastRef.current?.(`${appLabel} cannot open "${file.name}".`);
          }
          return;
        } catch {
          // fall through to external files
        }
      }

      const dropped = Array.from(e.dataTransfer.files || []);
      if (dropped[0]) {
        const ext = getFileExt(dropped[0].name);
        if (!ext) {
          void openComputerFile(
            new File([dropped[0]], withExtension(dropped[0].name, OFFICE_DEFAULT_EXT[docType]))
          );
        } else {
          void openComputerFile(dropped[0]);
        }
      }
    },
    [appLabel, docType, fileFilter, files, openComputerFile, openFinderFile]
  );

  return (
    <div
      className="w-full h-full flex flex-col bg-[#f3f3f3] select-none relative overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        if (!dropActive) setDropActive(true);
      }}
      onDragLeave={() => setDropActive(false)}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          if (picked) void openComputerFile(picked);
          e.target.value = '';
        }}
      />

      {/* Unified macOS Office 38px titlebar: leaves space for traffic lights, supports dragging & double-click zoom */}
      <div
        data-window-drag-handle
        className={`h-[38px] shrink-0 grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 text-white border-b border-black/15 cursor-default ${accentClass}`}
      >
        {/* Left quick-access actions (64px + 12px padding = 76px clearance past traffic lights at x=66px) */}
        <div className="flex items-center gap-0.5 min-w-0 pl-[64px]">
          <button
            type="button"
            onClick={handleNewDocument}
            className="h-6 px-2 rounded text-[11.5px] font-medium flex items-center gap-1 whitespace-nowrap shrink-0 hover:bg-white/15 active:bg-white/25 transition-colors cursor-pointer"
            title="New document"
          >
            <FilePlus2 className="w-3.5 h-3.5 shrink-0" />
            <span>New</span>
          </button>
          <button
            type="button"
            onClick={handleOpenDialog}
            className="h-6 px-2 rounded text-[11.5px] font-medium flex items-center gap-1 whitespace-nowrap shrink-0 hover:bg-white/15 active:bg-white/25 transition-colors cursor-pointer"
            title="Open from Finder or Computer"
          >
            <FolderOpen className="w-3.5 h-3.5 shrink-0" />
            <span>Open</span>
          </button>
          <button
            type="button"
            onClick={() => triggerExport('save')}
            className="h-6 px-2 rounded text-[11.5px] font-medium flex items-center gap-1 whitespace-nowrap shrink-0 hover:bg-white/15 active:bg-white/25 transition-colors cursor-pointer"
            title="Save to Finder"
          >
            <Save className="w-3.5 h-3.5 shrink-0" />
            <span>Save</span>
          </button>
          <button
            type="button"
            onClick={() => triggerExport('download')}
            className="h-6 px-1.5 rounded text-[11.5px] font-medium flex items-center gap-1 whitespace-nowrap shrink-0 hover:bg-white/15 active:bg-white/25 transition-colors cursor-pointer"
            title="Download file to Computer"
            aria-label="Download file to Computer"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>

        {/* Centered window document title */}
        <div
          data-window-drag-handle
          className="text-[12.5px] font-medium text-white/95 truncate max-w-[360px] text-center tracking-[-0.01em]"
        >
          {docName}
          {isDirty ? ' — Edited' : ''}
        </div>

        {/* Right spacer balances the grid so title stays dead-center */}
        <div
          data-window-drag-handle
          className="flex items-center justify-end min-w-0 text-[11px] text-white/65 truncate"
        >
          {appLabel}
        </div>
      </div>

      {/* Editor Host: EditorSkeleton sits below the transparent iframe so ONLYOFFICE paints right over it */}
      <div className="flex-1 min-h-0 relative bg-[#f3f3f3]">
        {loading && !errorMsg && <EditorSkeleton label={appLabel} />}
        <div ref={containerRef} className="w-full h-full relative z-10" />

        {errorMsg && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#f3f3f3] text-neutral-800 gap-3 px-6 text-center">
            <div className="text-[13px] font-semibold">{appLabel} couldn’t load</div>
            <div className="text-[12px] text-neutral-600 max-w-sm">{errorMsg}</div>
            <button
              type="button"
              onClick={handleNewDocument}
              className={`px-3.5 py-1.5 rounded text-[12px] font-medium text-white transition-colors cursor-pointer ${accentClass} ${accentHoverClass}`}
            >
              Retry
            </button>
          </div>
        )}

        {dropActive && (
          <div
            className={`absolute inset-0 z-30 flex items-center justify-center pointer-events-none border-2 border-dashed bg-white/80 ${accentBorderClass}`}
          >
            <div
              className={`px-4 py-2 rounded-md text-[13px] font-medium text-white shadow-md ${accentClass}`}
            >
              Drop file to open in {appLabel}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
