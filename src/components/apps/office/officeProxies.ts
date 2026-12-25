type Listener = (...args: unknown[]) => void;

class SimpleEmitter {
  private map = new Map<string, Set<Listener>>();

  on(event: string, fn: Listener): void {
    let set = this.map.get(event);
    if (!set) {
      set = new Set();
      this.map.set(event, set);
    }
    set.add(fn);
  }

  once(event: string, fn: Listener): void {
    const wrapped: Listener = (...args) => {
      this.off(event, wrapped);
      fn(...args);
    };
    this.on(event, wrapped);
  }

  off(event: string, fn?: Listener): void {
    if (!fn) {
      this.map.delete(event);
      return;
    }
    this.map.get(event)?.delete(fn);
  }

  emit(event: string, ...args: unknown[]): void {
    const set = this.map.get(event);
    if (!set) return;
    for (const fn of Array.from(set)) {
      try {
        fn(...args);
      } catch (err) {
        console.error('[office-socket] listener error:', err);
      }
    }
  }

  removeAllListeners(event?: string): void {
    if (event) this.map.delete(event);
    else this.map.clear();
  }
}

export interface SocketCallbacks {
  onConnect: (socket: LocalMockSocket) => void;
  onDisconnect: (socket: LocalMockSocket) => void;
}

/**
 * Isolated per-window Socket.IO mock so multiple Office windows (Word, Excel,
 * PowerPoint) can run simultaneously with zero cross-talk.
 */
export class LocalMockSocket {
  public active = true;
  public connected = false;
  public disconnected = true;
  public recovered = false;
  public id = '';

  public io = {
    setOpenToken: () => {},
    setSessionToken: () => {},
    on: () => {},
    reconnectionAttempts: () => {},
    reconnectionDelay: () => {},
    reconnectionDelayMax: () => {},
    timeout: () => {},
    transports: () => {},
    upgrade: () => {},
    upgradeTransport: () => {},
    upgradeTimeout: () => {},
  };

  private clientEmitter = new SimpleEmitter();
  private serverEmitter = new SimpleEmitter();
  private callbacks: SocketCallbacks;

  public server = {
    on: (event: string, listener: Listener) => {
      this.serverEmitter.on(event, listener);
    },
    off: (event: string, listener?: Listener) => {
      this.serverEmitter.off(event, listener);
    },
    emit: (event: string, ...args: unknown[]) => {
      this.clientEmitter.emit(event, ...args);
    },
  };

  constructor(callbacks: SocketCallbacks) {
    this.callbacks = callbacks;
    this.connect();
  }

  open(): this {
    return this.connect();
  }

  compress(): this {
    return this;
  }

  connect(): this {
    this.connected = true;
    this.disconnected = false;
    this.id = Math.random().toString(36).slice(2, 12);
    window.setTimeout(() => {
      if (!this.connected) return;
      this.clientEmitter.emit('connect');
      this.callbacks.onConnect(this);
    }, 0);
    return this;
  }

  disconnect(): this {
    this.connected = false;
    this.disconnected = true;
    this.clientEmitter.emit('disconnect');
    this.callbacks.onDisconnect(this);
    return this;
  }

  close(): this {
    return this.disconnect();
  }

  on(event: string, listener: Listener): this {
    this.clientEmitter.on(event, listener);
    return this;
  }

  once(event: string, listener: Listener): this {
    this.clientEmitter.once(event, listener);
    return this;
  }

  off(event: string, listener?: Listener): this {
    this.clientEmitter.off(event, listener);
    return this;
  }

  removeAllListeners(event?: string): this {
    this.clientEmitter.removeAllListeners(event);
    return this;
  }

  send(...args: unknown[]): this {
    if (!this.connected) return this;
    return this.emit('message', ...args);
  }

  emit(event: string, ...args: unknown[]): this {
    if (!this.connected) return this;
    window.setTimeout(() => {
      this.serverEmitter.emit(event, ...args);
    }, 0);
    return this;
  }
}

export type RequestMiddleware = (request: Request) => Response | null | Promise<Response | null>;

export function createFetchProxy(target: Window & typeof globalThis) {
  const middlewares: RequestMiddleware[] = [];
  const baseFetch = target.fetch.bind(target);

  const proxy = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    let request: Request;
    try {
      const base = target.document?.baseURI;
      if (base && (typeof input === 'string' || input instanceof URL)) {
        input = new URL(String(input), base).href;
      }
      request = new Request(input, init);
    } catch {
      return baseFetch(input, init);
    }

    try {
      for (const mw of middlewares) {
        const res = await mw(request.clone());
        if (res) return res;
      }
    } catch (err) {
      console.error('[office-fetch] middleware error:', err);
      return baseFetch(request);
    }
    return baseFetch(request);
  };

  return Object.assign(proxy, {
    use(mw: RequestMiddleware) {
      middlewares.push(mw);
    },
    clearMiddlewares() {
      middlewares.length = 0;
    },
  });
}

export function createXHRProxy(
  BaseXHR: typeof XMLHttpRequest,
  getBaseURI: () => string
) {
  return class ProxyXMLHttpRequest extends BaseXHR {
    private static _middlewares: RequestMiddleware[] = [];
    private _isMocked = false;
    private _async = true;
    private _requestMethod = 'GET';
    private _requestUrl = '';
    private _requestHeaders = new Headers();
    private _requestBody: Document | XMLHttpRequestBodyInit | null = null;

    static use(mw: RequestMiddleware) {
      this._middlewares.push(mw);
    }

    static clearMiddlewares() {
      this._middlewares = [];
    }

    override open(
      method: string,
      url: string | URL,
      async = true,
      username?: string | null,
      password?: string | null
    ): void {
      this._async = async;
      this._requestMethod = method;
      this._requestUrl = url.toString();
      this._requestHeaders = new Headers();
      this._isMocked = false;
      super.open(method, url, async, username ?? undefined, password ?? undefined);
    }

    override setRequestHeader(name: string, value: string): void {
      this._requestHeaders.append(name, value);
      if (!this._isMocked) {
        super.setRequestHeader(name, value);
      }
    }

    override send(body?: Document | XMLHttpRequestBodyInit | null): void {
      this._requestBody = body ?? null;
      if (!this._async || ProxyXMLHttpRequest._middlewares.length === 0) {
        super.send(body);
        return;
      }
      this._tryMiddlewares()
        .then((handled) => {
          if (!handled) {
            super.send(body);
          }
        })
        .catch(() => {
          super.send(body);
        });
    }

    private async _tryMiddlewares(): Promise<boolean> {
      let request: Request;
      try {
        const init: RequestInit = {
          method: this._requestMethod,
          headers: this._requestHeaders,
          body: this._requestBody as BodyInit | null,
          mode: 'cors',
        };
        if (this.withCredentials) init.credentials = 'include';
        const url = new URL(this._requestUrl, getBaseURI()).href;
        request = new Request(url, init);
      } catch {
        return false;
      }

      for (const mw of ProxyXMLHttpRequest._middlewares) {
        const response = await mw(request.clone());
        if (response) {
          this._isMocked = true;
          await this._handleMockResponse(response);
          return true;
        }
      }
      return false;
    }

    private async _handleMockResponse(response: Response): Promise<void> {
      this.dispatchEvent(new ProgressEvent('loadstart'));

      Object.defineProperty(this, 'readyState', { value: 2, writable: false, configurable: true });
      this.dispatchEvent(new Event('readystatechange'));

      Object.defineProperty(this, 'readyState', { value: 3, writable: false, configurable: true });
      this.dispatchEvent(new Event('readystatechange'));

      try {
        let data: unknown;
        if (this.responseType === 'json') data = await response.json();
        else if (this.responseType === 'arraybuffer') data = await response.arrayBuffer();
        else if (this.responseType === 'blob') data = await response.blob();
        else if (this.responseType === 'document') {
          const text = await response.text();
          data = new DOMParser().parseFromString(text, 'text/xml');
        } else {
          data = await response.text();
        }

        Object.defineProperty(this, 'status', { value: response.status, writable: false, configurable: true });
        Object.defineProperty(this, 'statusText', { value: response.statusText, writable: false, configurable: true });
        Object.defineProperty(this, 'response', { value: data, writable: false, configurable: true });
        if (this.responseType === '' || this.responseType === 'text') {
          Object.defineProperty(this, 'responseText', {
            value: typeof data === 'string' ? data : '',
            writable: false,
            configurable: true,
          });
        }
        Object.defineProperty(this, 'responseURL', { value: response.url, writable: false, configurable: true });

        this.dispatchEvent(
          new ProgressEvent('progress', { lengthComputable: true, loaded: 100, total: 100 })
        );
        Object.defineProperty(this, 'readyState', { value: 4, writable: false, configurable: true });
        this.dispatchEvent(new Event('readystatechange'));
        this.dispatchEvent(new ProgressEvent('load'));
        this.dispatchEvent(new ProgressEvent('loadend'));
      } catch {
        Object.defineProperty(this, 'readyState', { value: 4, writable: false, configurable: true });
        this.dispatchEvent(new Event('readystatechange'));
        this.dispatchEvent(new ProgressEvent('error'));
        this.dispatchEvent(new ProgressEvent('loadend'));
      }
    }
  };
}

type AnyMethod = (...args: unknown[]) => unknown;
type PatchedEditorWindow = Window & {
  Asc?: { editor?: Record<string, AnyMethod | undefined> };
  [key: symbol]: boolean | undefined;
};

function wrapEditorMethods(win: Window, flag: symbol, names: string[], onCall: () => void): boolean {
  const w = win as PatchedEditorWindow;
  const api = w.Asc?.editor;
  const targets = names.filter((n) => typeof api?.[n] === 'function');
  if (!api || targets.length === 0) return false;
  if (w[flag]) return true;
  for (const name of targets) {
    const orig = api[name]!;
    api[name] = function (this: unknown, ...args: unknown[]) {
      onCall();
      return orig.apply(this, args);
    };
  }
  w[flag] = true;
  return true;
}

export function patchPrint(win: Window, onPrint: () => void): boolean {
  return wrapEditorMethods(win, Symbol.for('webintosh.office.print'), ['asc_Print'], onPrint);
}

export function patchDownload(win: Window, onDownload: () => void): boolean {
  return wrapEditorMethods(
    win,
    Symbol.for('webintosh.office.download'),
    ['asc_DownloadAs', 'asc_DownloadOrigin'],
    onDownload
  );
}
