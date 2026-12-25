export type OfficeDocType = 'word' | 'cell' | 'slide';

export const OFFICE_VERSION_ROOT = '/office/v9.3.0.24-2-cf';
export const OFFICE_API_JS = `${OFFICE_VERSION_ROOT}/web-apps/apps/api/documents/api.js`;
export const OFFICE_X2T_BASE = '/office/x2t-3/';
export const OFFICE_CDN_BASE = 'https://office-editor.ziziyi.com/v9.3.0.24-1/';

export const OFFICE_BLANK_FILES: Record<OfficeDocType, string> = {
  word: '/office/blank/docx-v1.bin',
  cell: '/office/blank/xlsx-v1.bin',
  slide: '/office/blank/pptx-v1.bin',
};

export const OFFICE_MIME_TYPES: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  odt: 'application/vnd.oasis.opendocument.text',
  rtf: 'application/rtf',
  txt: 'text/plain',
  md: 'text/markdown',
  html: 'text/html',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppt: 'application/vnd.ms-powerpoint',
  odp: 'application/vnd.oasis.opendocument.presentation',
  pdf: 'application/pdf',
};

export const OFFICE_DEFAULT_EXT: Record<OfficeDocType, string> = {
  word: 'docx',
  cell: 'xlsx',
  slide: 'pptx',
};

export const OFFICE_DEFAULT_NAME: Record<OfficeDocType, string> = {
  word: 'Document1.docx',
  cell: 'Book1.xlsx',
  slide: 'Presentation1.pptx',
};

export const OFFICE_SAVE_TYPES = {
  PartStart: 0,
  Part: 1,
  Complete: 2,
  CompleteAll: 3,
} as const;

export const AVS_FILE_CROSSPLATFORM_PDF = 0x0201;
export const AVS_FILE_CROSSPLATFORM_PDFA = 0x0209;

const APP_ASSET_MAP: Record<OfficeDocType, { sdk: string; app: string; css?: string[] }> = {
  word: { sdk: 'word', app: 'documenteditor' },
  cell: { sdk: 'cell', app: 'spreadsheeteditor', css: ['sdkjs/cell/css/main.css'] },
  slide: { sdk: 'slide', app: 'presentationeditor' },
};

const blankTemplateCache = new Map<OfficeDocType, Promise<Uint8Array>>();

/**
 * Fetches and caches the pre-converted blank Editor.bin template in memory
 * so opening Word/Excel/PowerPoint or clicking New never triggers x2t.wasm
 * or a repeat network request.
 */
export function getBlankTemplateBytes(type: OfficeDocType): Promise<Uint8Array> {
  const cached = blankTemplateCache.get(type);
  if (cached) return cached;

  const task = fetch(OFFICE_BLANK_FILES[type])
    .then(async (resp) => {
      if (!resp.ok) throw new Error(`Could not load blank ${OFFICE_DEFAULT_EXT[type]} template`);
      return new Uint8Array(await resp.arrayBuffer());
    })
    .catch((err) => {
      blankTemplateCache.delete(type);
      throw err;
    });

  blankTemplateCache.set(type, task);
  return task;
}

const COMMON_FILES = [
  'web-apps/vendor/requirejs/require.js',
  'web-apps/vendor/jquery/jquery.min.js',
  'web-apps/vendor/socketio/socket.io.min.js',
  'web-apps/vendor/xregexp/xregexp-all-min.js',
  'sdkjs/common/AllFonts.js',
  'sdkjs/common/libfont/engine/fonts.js',
  'sdkjs/common/libfont/engine/fonts.wasm',
  'sdkjs/common/Charts/ChartStyles.js',
  'sdkjs/common/Images/cursors/svg.json',
  'themes.json',
];

function editorFilesFor(type: OfficeDocType): string[] {
  const cfg = APP_ASSET_MAP[type];
  const main = `web-apps/apps/${cfg.app}/main/`;
  return [
    `${main}resources/css/app.css`,
    ...(cfg.css || []),
    `${main}app.js`,
    `sdkjs/${cfg.sdk}/sdk-all-min.js`,
    `sdkjs/${cfg.sdk}/sdk-all.js`,
    `${main}code.js`,
  ];
}

let swRegisterPromise: Promise<void> | null = null;

/**
 * Registers public/sw.js (ported from baotlake/office-website) so editor CDN
 * bundles and local /office/ files load cache-first after the first visit.
 */
export function ensureOfficeWorkerReady(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return Promise.resolve();
  }
  if (swRegisterPromise) return swRegisterPromise;
  swRegisterPromise = navigator.serviceWorker
    .register('/sw.js', { scope: '/' })
    .then((reg) => {
      const target = reg.active || reg.waiting || reg.installing;
      target?.postMessage({
        type: 'keep',
        folders: ['v9.3.0.24-1', 'v9.3.0.24-2-cf', 'x2t-3'],
      });
    })
    .catch(() => {
      // SW unavailable (e.g. private iframe context): fall back to normal HTTP cache
    });
  return swRegisterPromise;
}

type FetchPriorityHint = 'high' | 'low' | 'auto';
interface DownloadEntry {
  done: Promise<void>;
  controller: AbortController;
  background: boolean;
}

const activeDownloads = new Map<string, DownloadEntry>();

function downloadToCache(url: string, priority: FetchPriorityHint, background: boolean): Promise<void> {
  const existing = activeDownloads.get(url);
  if (existing) {
    if (!background) existing.background = false;
    return existing.done;
  }

  const controller = new AbortController();
  const forget = () => {
    if (activeDownloads.get(url)?.controller === controller) {
      activeDownloads.delete(url);
    }
  };
  controller.signal.addEventListener('abort', forget, { once: true });

  const done = fetch(url, {
    mode: url.startsWith(window.location.origin) ? 'same-origin' : 'cors',
    credentials: 'omit',
    priority,
    signal: controller.signal,
  } as RequestInit)
    .then((res) => (res.ok ? res.arrayBuffer() : undefined))
    .then(() => undefined, forget);

  activeDownloads.set(url, { done, controller, background });
  return done;
}

/**
 * Port of baotlake/office-website's warmEditor(): fetches the editor's
 * sequential asset chain all at once in parallel into browser cache.
 * When opening an editor (`background: false`), any background downloads for
 * other editors are aborted so they don't compete for bandwidth.
 */
export function warmEditor(
  type: OfficeDocType,
  options: { priority?: FetchPriorityHint; background?: boolean } = {}
): Promise<void> {
  const { priority = 'high', background = false } = options;
  const files = [...editorFilesFor(type), ...COMMON_FILES].map((f) => `${OFFICE_CDN_BASE}${f}`);
  const apiAbs = new URL(OFFICE_API_JS, window.location.href).href;

  if (!background) {
    const needed = new Set<string>([...files, apiAbs]);
    for (const [url, entry] of activeDownloads) {
      if (entry.background && !needed.has(url)) {
        entry.controller.abort();
      }
    }
  }

  return Promise.all([
    downloadToCache(apiAbs, priority, background),
    getBlankTemplateBytes(type).then(() => undefined, () => undefined),
    ...files.map((url) => downloadToCache(url, priority, background)),
  ]).then(() => undefined);
}

export function releaseEditorDownloads(): void {
  for (const entry of activeDownloads.values()) {
    entry.background = true;
  }
}

export function prefetchOfficeApp(type: OfficeDocType): void {
  void ensureOfficeWorkerReady();
  void warmEditor(type, { priority: 'low', background: true });
}

export function getFileExt(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot < 0 || dot === name.length - 1) return '';
  return name.slice(dot + 1).toLowerCase();
}

export function withExtension(name: string, ext: string): string {
  const base = name.replace(/\.[^.]*$/, '').trim() || 'Document';
  return `${base}.${ext.replace(/^\./, '')}`;
}

export function getMimeTypeForExt(ext: string): string {
  return OFFICE_MIME_TYPES[ext.toLowerCase()] || 'application/octet-stream';
}

export function resolveSupportedExt(name: string, docType: OfficeDocType): string {
  const ext = getFileExt(name);
  if (docType === 'word') {
    if (['docx', 'doc', 'odt', 'rtf', 'txt', 'md', 'html', 'htm', 'docm', 'dotx'].includes(ext)) {
      return ext === 'md' ? 'txt' : ext === 'htm' ? 'html' : ext;
    }
    return 'docx';
  }
  if (docType === 'cell') {
    if (['xlsx', 'xls', 'ods', 'csv', 'tsv', 'xlsm', 'xltx', 'xlsb'].includes(ext)) {
      return ext === 'tsv' ? 'csv' : ext;
    }
    return 'xlsx';
  }
  if (['pptx', 'ppt', 'odp', 'ppsx', 'pptm', 'potx'].includes(ext)) {
    return ext;
  }
  return 'pptx';
}

export interface DocsEditorInstance {
  destroyEditor?: (cmd?: string) => void;
  downloadAs?: (data: unknown) => void;
  serviceCommand?: (command: string, data: unknown) => void;
  showMessage?: (title: string, msg: string) => void;
}

export interface DocsApiGlobal {
  DocEditor: {
    new (placeholderId: string, config: Record<string, unknown>): DocsEditorInstance;
    version: () => string;
  };
}

let apiLoadPromise: Promise<DocsApiGlobal> | null = null;

export function loadDocsApi(): Promise<DocsApiGlobal> {
  const win = window as Window & { DocsAPI?: DocsApiGlobal };
  if (win.DocsAPI?.DocEditor) {
    return Promise.resolve(win.DocsAPI);
  }
  if (apiLoadPromise) return apiLoadPromise;

  apiLoadPromise = new Promise<DocsApiGlobal>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${OFFICE_API_JS}"]`);
    const onLoad = () => {
      if (win.DocsAPI?.DocEditor) resolve(win.DocsAPI);
      else {
        apiLoadPromise = null;
        reject(new Error('DocsAPI did not initialize'));
      }
    };
    const onError = () => {
      apiLoadPromise = null;
      reject(new Error('Failed to load Office editor runtime'));
    };

    if (existing) {
      existing.addEventListener('load', onLoad, { once: true });
      existing.addEventListener('error', onError, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = OFFICE_API_JS;
    script.async = true;
    script.addEventListener('load', onLoad, { once: true });
    script.addEventListener('error', onError, { once: true });
    document.head.appendChild(script);
  });

  return apiLoadPromise;
}

export function bytesToDataUrl(bytes: Uint8Array, mimeType: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mimeType });
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error || new Error('Failed to encode document'));
    reader.readAsDataURL(blob);
  });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
