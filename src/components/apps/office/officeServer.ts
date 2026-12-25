import {
  AVS_FILE_CROSSPLATFORM_PDF,
  OFFICE_DEFAULT_EXT,
  OFFICE_DEFAULT_NAME,
  OFFICE_SAVE_TYPES,
  OFFICE_X2T_BASE,
  OfficeDocType,
  getBlankTemplateBytes,
  getMimeTypeForExt,
  triggerBlobDownload,
  withExtension,
} from './officeConfig';
import { LocalMockSocket } from './officeProxies';

interface X2tConvertPayload {
  data: ArrayBuffer | null;
  fileFrom: string;
  fileTo: string;
  formatFrom?: number;
  formatTo?: number;
  media?: Record<string, Uint8Array>;
  pdfBin?: Uint8Array;
  noBase64?: boolean;
  changes?: Uint8Array;
}

interface X2tConvertResult {
  output: Uint8Array | null;
  media: Record<string, Uint8Array>;
}

/** Shared singleton Web Worker for x2t WASM conversion (lazy-initialized). */
class SharedX2tClient {
  private worker: Worker | null = null;
  private initPromise: Promise<void> | null = null;
  private nextId = 0;
  private pending = new Map<
    number,
    { resolve: (r: X2tConvertResult) => void; reject: (e: Error) => void }
  >();

  private ensureWorker(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = new Promise<void>((resolve, reject) => {
      try {
        const w = new Worker('/office/x2t.worker.js');
        w.onmessage = (e: MessageEvent) => {
          const msg = e.data || {};
          if (msg.type === 'ready') return;
          const entry = this.pending.get(msg.id);
          if (!entry) return;
          this.pending.delete(msg.id);
          if (msg.type === 'error') {
            entry.reject(new Error(msg.error || 'Document conversion error'));
          } else {
            entry.resolve(msg.payload as X2tConvertResult);
          }
        };
        w.onerror = (e: ErrorEvent) => {
          for (const [, p] of this.pending) {
            p.reject(new Error(e.message || 'Conversion worker error'));
          }
          this.pending.clear();
        };
        w.postMessage({ type: 'init', payload: { base: OFFICE_X2T_BASE } });
        this.worker = w;
        resolve();
      } catch (err) {
        this.initPromise = null;
        reject(err);
      }
    });
    return this.initPromise;
  }

  public warmup(): void {
    if (typeof Worker !== 'undefined') {
      void this.ensureWorker().catch(() => {});
    }
  }

  public async convert(payload: X2tConvertPayload): Promise<X2tConvertResult> {
    await this.ensureWorker();
    const worker = this.worker;
    if (!worker) throw new Error('Conversion worker unavailable');

    const cloneMap = (m?: Record<string, Uint8Array>) =>
      m ? Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v.slice(0)])) : undefined;

    const cloned: X2tConvertPayload = {
      ...payload,
      data: payload.data ? payload.data.slice(0) : null,
      media: cloneMap(payload.media),
      pdfBin: payload.pdfBin ? payload.pdfBin.slice(0) : undefined,
      changes: payload.changes ? payload.changes.slice(0) : undefined,
    };

    const id = ++this.nextId;
    return new Promise<X2tConvertResult>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const transfer: Transferable[] = [];
      if (cloned.data) transfer.push(cloned.data);
      worker.postMessage({ id, type: 'convert', payload: cloned }, transfer);
    });
  }
}

export const x2tClient = new SharedX2tClient();

function mergeBuffers(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function startsWithText(data: Uint8Array, text: string): boolean {
  if (data.length < text.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (data[i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function isEditorBin(data: Uint8Array): boolean {
  return (
    startsWithText(data, 'DOCY') ||
    startsWithText(data, 'XLSY') ||
    startsWithText(data, 'PPTY')
  );
}

const BLOB_PREFIX_UTF16 = [..."blob:"].flatMap((c) => [c.charCodeAt(0), 0]);

function replaceBlobUrls(stream: Uint8Array, paths: Map<string, string>): Uint8Array {
  const view = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
  const parts: Uint8Array[] = [];
  let copied = 0;
  for (let i = 4; i + BLOB_PREFIX_UTF16.length <= stream.length; i++) {
    let matched = true;
    for (let j = 0; j < BLOB_PREFIX_UTF16.length; j++) {
      if (stream[i + j] !== BLOB_PREFIX_UTF16[j]) {
        matched = false;
        break;
      }
    }
    if (!matched) continue;
    const len = view.getInt32(i - 4, true);
    if (len <= 0 || len % 2 !== 0 || i + len > stream.length) continue;
    let url = '';
    for (let k = 0; k < len; k += 2) {
      url += String.fromCharCode(stream[i + k]! | (stream[i + k + 1]! << 8));
    }
    const replacementPath = paths.get(url);
    if (!replacementPath) continue;
    const rep = new Uint8Array(4 + replacementPath.length * 2);
    const repView = new DataView(rep.buffer);
    repView.setInt32(0, replacementPath.length * 2, true);
    for (let k = 0; k < replacementPath.length; k++) {
      repView.setUint16(4 + k * 2, replacementPath.charCodeAt(k), true);
    }
    parts.push(stream.subarray(copied, i - 4), rep);
    copied = i + len;
    i = copied - 1;
  }
  if (parts.length === 0) return stream;
  return mergeBuffers([...parts, stream.subarray(copied)]);
}

function makeBlobUrl(bytes: Uint8Array, mimeType = 'application/octet-stream'): string {
  return URL.createObjectURL(
    new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mimeType })
  );
}

function randomKey(): string {
  return `wb_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36)}`;
}

export interface OfficeServerSavePayload {
  name: string;
  ext: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface OfficeServerCallbacks {
  getUserName: () => string;
  onSaveDocument: (payload: OfficeServerSavePayload) => void | Promise<void>;
  onDirtyChange: (dirty: boolean) => void;
}

/**
 * Isolated per-window ONLYOFFICE DocumentServer emulation running completely
 * inside the browser. Zero backend dependency.
 */
export class OfficeServer {
  public readonly docType: OfficeDocType;
  public id = '';
  public fileType = 'docx';
  public title = 'Document1.docx';

  private buildVersion = '9.3.0';
  private buildNumber = 9;
  private sessionId = randomKey();
  private socket: LocalMockSocket | null = null;
  private fsMap = new Map<string, Uint8Array>();
  private urlsMap = new Map<string, string>();
  private syncChangesIndex = 0;
  private loadPromise: Promise<void> | null = null;
  private downloadId = '';
  private downloadParts: Uint8Array[] = [];
  private pendingPrintAt = 0;
  private pendingDownloadAt = 0;
  private currentIntent: 'save' | 'download' | 'print' = 'save';
  private printUrl: string | null = null;
  private callbacks: OfficeServerCallbacks;
  private disposed = false;

  constructor(docType: OfficeDocType, callbacks: OfficeServerCallbacks) {
    this.docType = docType;
    this.fileType = OFFICE_DEFAULT_EXT[docType];
    this.title = OFFICE_DEFAULT_NAME[docType];
    this.callbacks = callbacks;
  }

  public warmupConverter(): void {
    x2tClient.warmup();
  }

  public setTitle(newTitle: string): void {
    const cleaned = newTitle.trim();
    if (!cleaned) return;
    const ext = cleaned.includes('.') ? cleaned.split('.').pop()!.toLowerCase() : this.fileType;
    this.title = withExtension(cleaned, ext || OFFICE_DEFAULT_EXT[this.docType]);
    this.fileType = ext || this.fileType;
    this.send({ type: 'meta', messages: { title: this.title } });
  }

  public setClient(version?: string): void {
    if (version) this.buildVersion = version;
  }

  public expectPrint(): void {
    this.pendingPrintAt = Date.now();
  }

  public expectDownload(): void {
    this.pendingDownloadAt = Date.now();
  }

  public getDocument() {
    return {
      key: this.id,
      fileType: this.fileType,
      title: this.title,
      url: `/${this.id}`,
    };
  }

  public getUser() {
    return {
      id: 'webintosh-user',
      name: this.callbacks.getUserName() || 'User',
    };
  }

  public async openNew(customTitle?: string): Promise<void> {
    const ext = OFFICE_DEFAULT_EXT[this.docType];
    const cached = await getBlankTemplateBytes(this.docType);
    const bytes = cached.slice(0);
    this.id = randomKey();
    this.sessionId = randomKey();
    this.fileType = ext;
    this.title = customTitle || OFFICE_DEFAULT_NAME[this.docType];
    this.loadPromise = null;
    this.replaceDocumentData(bytes, {});
  }

  public async openBytes(bytes: ArrayBuffer, fileName: string, fileType: string): Promise<void> {
    this.id = randomKey();
    this.sessionId = randomKey();
    this.title = fileName;
    this.fileType = fileType.toLowerCase();

    const loadTask = (async () => {
      const converted = await x2tClient.convert({
        data: bytes,
        fileFrom: `doc.${this.fileType}`,
        fileTo: 'Editor.bin',
      });
      if (!converted.output) {
        throw new Error(`Could not open "${fileName}"`);
      }
      this.replaceDocumentData(converted.output, converted.media || {});
    })();

    this.loadPromise = loadTask;
    await loadTask;
    this.loadPromise = null;
  }

  private replaceDocumentData(editorBin: Uint8Array, media: Record<string, Uint8Array>): void {
    this.revokeUrls();
    this.fsMap = new Map();
    this.fsMap.set('Editor.bin', editorBin);
    this.urlsMap.set('Editor.bin', makeBlobUrl(editorBin));
    for (const name of Object.keys(media)) {
      const data = media[name]!;
      this.fsMap.set(`media/${name}`, data);
      this.urlsMap.set(`media/${name}`, makeBlobUrl(data));
    }
  }

  private revokeUrls(): void {
    for (const url of this.urlsMap.values()) {
      URL.revokeObjectURL(url);
    }
    this.urlsMap.clear();
    if (this.printUrl) {
      URL.revokeObjectURL(this.printUrl);
      this.printUrl = null;
    }
  }

  public createSocket = (): LocalMockSocket => {
    return new LocalMockSocket({
      onConnect: (s) => this.handleConnect(s),
      onDisconnect: (s) => this.handleDisconnect(s),
    });
  };

  private send = (...msgs: unknown[]): void => {
    if (!this.socket || this.disposed) return;
    this.socket.server.emit('message', ...msgs);
  };

  private handleConnect(socket: LocalMockSocket): void {
    this.socket = socket;
    const user = this.getUser();
    const participants = [
      {
        connectionId: this.sessionId,
        encrypted: false,
        id: user.id,
        idOriginal: user.id,
        indexUser: 1,
        isCloseCoAuthoring: false,
        isLiveViewer: false,
        username: user.name,
        view: false,
      },
    ];

    socket.server.on('message', (msg) => {
      void this.handleMessage(msg as Record<string, unknown>, participants);
    });

    this.send({
      maxPayload: 100000000,
      pingInterval: 25000,
      pingTimeout: 20000,
      sid: this.sessionId,
      upgrades: [],
    });

    this.send({
      type: 'license',
      license: {
        type: 3,
        buildNumber: this.buildNumber,
        buildVersion: this.buildVersion,
        light: false,
        mode: 0,
        rights: 1,
        protectionSupport: true,
        isAnonymousSupport: true,
        liveViewerSupport: true,
        branding: false,
        customization: true,
        advancedApi: false,
      },
    });
  }

  private handleDisconnect(socket: LocalMockSocket): void {
    if (this.socket === socket) this.socket = null;
  }

  private async handleMessage(
    msg: Record<string, unknown>,
    participants: Record<string, unknown>[]
  ): Promise<void> {
    if (!msg || typeof msg !== 'object') return;
    const type = msg.type as string | undefined;
    const user = this.getUser();

    switch (type) {
      case 'auth': {
        let loaded = true;
        try {
          if (this.loadPromise) await this.loadPromise;
        } catch (err) {
          console.error('[office-server] open failed:', err);
          loaded = false;
        }

        this.send({ type: 'authChanges', changes: [] });
        this.send({
          type: 'auth',
          result: 1,
          sessionId: this.sessionId,
          participants,
          locks: [],
          indexUser: 1,
          buildVersion: this.buildVersion,
          buildNumber: this.buildNumber,
          licenseType: 3,
          editorType: 2,
          mode: 'edit',
          permissions: {
            comment: true,
            chat: true,
            download: true,
            edit: true,
            fillForms: false,
            modifyFilter: true,
            protect: true,
            print: true,
            review: false,
            copy: true,
          },
        });
        this.send({
          type: 'documentOpen',
          data: {
            type: 'open',
            status: 'ok',
            data: loaded ? { ...Object.fromEntries(this.urlsMap) } : { 'Editor.bin': '' },
          },
        });
        break;
      }

      case 'rpc': {
        const data = msg.data as { type?: string; data?: string[] } | undefined;
        if (data?.type === 'pathurls') {
          this.send({
            type: 'rpc',
            responseKey: msg.responseKey,
            data: {
              status: 'ok',
              data: (data.data || []).map((p) => this.urlsMap.get(p) || p),
            },
          });
        }
        break;
      }

      case 'isSaveLock':
        this.send({ type: 'saveLock', saveLock: false });
        break;

      case 'saveChanges': {
        const endSaveChanges = msg.endSaveChanges;
        this.callbacks.onDirtyChange(true);
        if (endSaveChanges === false) {
          this.send({ type: 'savePartChanges', changesIndex: -1, syncChangesIndex: -1 });
          break;
        }
        this.send({
          type: 'unSaveLock',
          index: -1,
          syncChangesIndex: ++this.syncChangesIndex,
          time: Date.now(),
        });
        break;
      }

      case 'getLock': {
        const block = msg.block as string;
        const lockObj = { time: Date.now(), user: user.id, block };
        this.send({ type: 'getLock', locks: { [block]: lockObj } });
        this.send({ type: 'releaseLock', locks: { [block]: lockObj } });
        break;
      }

      default:
        break;
    }
  }

  private async exportPdf(
    input: Uint8Array,
    noBase64: boolean,
    fromOrigin: boolean
  ): Promise<Uint8Array | null> {
    if (startsWithText(input, '%PDF-')) return input;
    const media = Object.fromEntries(this.fsMap);
    const original = this.fsMap.get('Editor.bin');
    let result: X2tConvertResult;

    if (fromOrigin && original && startsWithText(original, '%PDF-')) {
      result = await x2tClient.convert({
        data: original.slice().buffer,
        fileFrom: 'origin.pdf',
        fileTo: 'output.pdf',
        formatTo: AVS_FILE_CROSSPLATFORM_PDF,
        media,
        noBase64,
        changes: input,
      });
    } else if (isEditorBin(input)) {
      result = await x2tClient.convert({
        data: input.slice().buffer,
        fileFrom: 'from.bin',
        fileTo: 'doc.pdf',
        formatTo: AVS_FILE_CROSSPLATFORM_PDF,
        media,
      });
    } else if (original && isEditorBin(original)) {
      const urlToPath = new Map([...this.urlsMap].map(([path, url]) => [url, path]));
      result = await x2tClient.convert({
        data: original.slice().buffer,
        fileFrom: 'output.bin',
        fileTo: 'output.pdf',
        media,
        pdfBin: replaceBlobUrls(input, urlToPath),
        noBase64,
      });
    } else {
      return null;
    }

    if (!result.output || !startsWithText(result.output, '%PDF-')) return null;
    return result.output;
  }

  public async handleRequest(req: Request): Promise<Response | null> {
    const u = new URL(req.url);

    if (u.pathname.endsWith(`/downloadas/${this.id}`)) {
      const cmd = JSON.parse(u.searchParams.get('cmd') || '{}') as {
        c?: string;
        title?: string;
        format?: string;
        outputformat?: number;
        savetype?: number;
        nobase64?: boolean;
      };
      const buffer = await req.arrayBuffer();
      const isPdfSave = cmd.c === 'savefromorigin' && cmd.format === 'pdf';
      const rawTitle = cmd.title || this.title;
      const ext = isPdfSave ? 'pdf' : (rawTitle.split('.').pop() || OFFICE_DEFAULT_EXT[this.docType]).toLowerCase();
      const fileTo = `doc.${ext}`;
      const fileName = withExtension(rawTitle, ext);

      if (cmd.savetype === OFFICE_SAVE_TYPES.PartStart || cmd.savetype === OFFICE_SAVE_TYPES.CompleteAll) {
        const now = Date.now();
        if (this.pendingPrintAt && now - this.pendingPrintAt < 5000 && ext === 'pdf') {
          this.pendingPrintAt = 0;
          this.currentIntent = 'print';
        } else if (this.pendingDownloadAt && now - this.pendingDownloadAt < 5000) {
          this.pendingDownloadAt = 0;
          this.currentIntent = 'download';
        } else {
          this.currentIntent = 'save';
        }
      }

      const executeDownload = async (): Promise<{ status: string; url?: string }> => {
        const input = mergeBuffers(this.downloadParts);
        let output: Uint8Array | null = null;

        if (ext === 'pdf') {
          output = await this.exportPdf(input, cmd.nobase64 === true, cmd.c === 'savefromorigin');
          if (this.currentIntent === 'print') {
            if (!output) return { status: 'error' };
            if (this.printUrl) URL.revokeObjectURL(this.printUrl);
            this.printUrl = makeBlobUrl(output, 'application/pdf');
            return { status: 'ok', url: this.printUrl };
          }
        } else {
          const res = await x2tClient.convert({
            data: input.slice().buffer,
            fileFrom: cmd.format === 'pdf' ? 'from.pdf' : 'from.bin',
            fileTo,
            formatTo: cmd.outputformat,
            media: Object.fromEntries(this.fsMap),
          });
          output = res.output;
        }

        if (!output) return { status: 'error' };
        const mimeType = getMimeTypeForExt(ext);

        if (this.currentIntent === 'download') {
          triggerBlobDownload(new Blob([output as Uint8Array<ArrayBuffer>], { type: mimeType }), fileName);
          return { status: 'ok' };
        }

        // Save directly back to Webintosh Finder
        this.title = fileName;
        this.fileType = ext;
        this.callbacks.onDirtyChange(false);
        await this.callbacks.onSaveDocument({ name: fileName, ext, mimeType, bytes: output });
        this.send({ type: 'meta', messages: { title: fileName } });
        return { status: 'ok' };
      };

      let result: { status: string; url?: string } = { status: 'ok' };
      switch (cmd.savetype) {
        case OFFICE_SAVE_TYPES.PartStart:
          this.downloadId = `_${Math.round(Math.random() * 10000)}`;
          this.downloadParts = [new Uint8Array(buffer)];
          break;
        case OFFICE_SAVE_TYPES.Part:
          this.downloadParts.push(new Uint8Array(buffer));
          break;
        case OFFICE_SAVE_TYPES.Complete:
          this.downloadParts.push(new Uint8Array(buffer));
          result = await executeDownload();
          this.downloadParts = [];
          break;
        case OFFICE_SAVE_TYPES.CompleteAll:
          this.downloadId = `_${Math.round(Math.random() * 10000)}`;
          this.downloadParts = [new Uint8Array(buffer)];
          result = await executeDownload();
          this.downloadParts = [];
          break;
      }

      window.setTimeout(() => {
        this.send({
          type: 'documentOpen',
          data: {
            type: cmd.c || 'save',
            status: result.status,
            data: result.url ?? 'data:,',
            filetype: ext,
          },
        });
      }, 80);

      return Response.json({ status: result.status, type: 'save', data: this.downloadId });
    }

    if (u.pathname.endsWith(`/upload/${this.id}`)) {
      const buffer = await req.arrayBuffer();
      const data = new Uint8Array(buffer);
      const filename = `${Date.now()}.png`;
      const pathname = `media/${filename}`;
      const url = makeBlobUrl(data, 'image/png');
      this.fsMap.set(pathname, data);
      this.urlsMap.set(pathname, url);
      return Response.json({ [pathname]: url });
    }

    if (u.pathname.endsWith('/plugins.json')) {
      return Response.json([]);
    }

    return null;
  }

  public dispose(): void {
    this.disposed = true;
    this.socket?.disconnect();
    this.socket = null;
    this.revokeUrls();
  }
}
