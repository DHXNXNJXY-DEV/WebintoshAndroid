/*
 * Service worker adapted from baotlake/office-website (public/sw.js).
 * Caches ONLYOFFICE editor bundles (CDN + local /office/ shell & x2t) cache-first
 * so Word, Excel, and PowerPoint open quickly after the first visit.
 */
const CDN_HOST = /(^|\.)ziziyi\.com$/;
const EDITOR_PATH = /^\/(v\d+(?:\.\d+)+-\d+)\/((?:web-apps|sdkjs|fonts|sdkjs-plugins|dictionaries)\/.*)$/;
const SITE_EDITOR_PATH = /^\/office\/(v\d+(?:\.\d+)+-\d+(?:-[a-z]{2})?)\/(.+)$/;
const X2T_PATH = /^\/office\/(x2t-\d+)\/(.+)$/;
const CACHE_PREFIX = 'editor-files:';
const OLD_CACHE_PREFIX = 'document_editor_static_';
const DEV = self.location.hostname === 'localhost' || self.location.hostname === '127.0.0.1';

function classify(request) {
  if (request.method !== 'GET' || request.headers.has('range')) return null;
  const url = new URL(request.url);
  const key = url.origin + url.pathname;

  if (url.origin === self.location.origin) {
    const x2t = X2T_PATH.exec(url.pathname);
    if (x2t) return { folder: x2t[1], key, cacheable: !DEV && !url.pathname.endsWith('.wasm'), remote: false };
    const site = SITE_EDITOR_PATH.exec(url.pathname);
    if (site) return { folder: site[1], key, cacheable: !DEV, remote: false };
    return null;
  }

  if (url.protocol !== 'https:' || !CDN_HOST.test(url.hostname)) return null;
  // Also cache office.ziziyi.com/x2t-3/* fallback if ever requested
  if (url.hostname === 'office.ziziyi.com' && /^\/(x2t-\d+)\/.+$/.test(url.pathname)) {
    const m = /^\/(x2t-\d+)\//.exec(url.pathname);
    return { folder: m[1], key, cacheable: true, remote: true };
  }
  const cdn = EDITOR_PATH.exec(url.pathname);
  if (!cdn) return null;
  return { folder: cdn[1], key, cacheable: true, remote: true };
}

let storageCheck = null;
function storageHealthy() {
  if (!storageCheck) {
    storageCheck = (self.navigator.storage?.estimate?.() ?? Promise.resolve(null))
      .then((estimate) => !estimate?.quota || (estimate.usage ?? 0) / estimate.quota < 0.8)
      .catch(() => true);
    setTimeout(() => {
      storageCheck = null;
    }, 30000);
  }
  return storageCheck;
}

async function fromCache(kind) {
  const cache = await caches.open(CACHE_PREFIX + kind.folder);
  const hit = await cache.match(kind.key);
  if (hit) return hit;
  if (await caches.has(OLD_CACHE_PREFIX + kind.folder)) {
    const old = await (await caches.open(OLD_CACHE_PREFIX + kind.folder)).match(kind.key, {
      ignoreSearch: true,
    });
    if (old) {
      cache.put(kind.key, old.clone()).catch(() => {});
      return old;
    }
  }
  return null;
}

async function fromNetwork(request, kind) {
  const response = kind.remote
    ? await fetch(request.url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' })
    : await fetch(request);

  if (
    kind.cacheable &&
    response.ok &&
    (response.type === 'basic' || response.type === 'cors') &&
    !response.redirected &&
    (await storageHealthy())
  ) {
    const copy = response.clone();
    caches
      .open(CACHE_PREFIX + kind.folder)
      .then((cache) => cache.put(kind.key, copy))
      .catch(() => {});
  }
  return response;
}

async function handle(request, kind) {
  if (kind.cacheable) {
    const cached = await fromCache(kind).catch(() => null);
    if (cached) return cached;
  }
  return fromNetwork(request, kind);
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  let kind;
  try {
    kind = classify(event.request);
  } catch {
    return;
  }
  if (!kind) return;
  event.respondWith(
    handle(event.request, kind).catch(() => fetch(event.request))
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (data?.type === 'keep' && Array.isArray(data.folders)) {
    const keep = new Set(data.folders.map(String));
    event.waitUntil(
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith(CACHE_PREFIX) || k.startsWith(OLD_CACHE_PREFIX))
            .filter(
              (k) =>
                !keep.has(
                  k.slice(k.startsWith(CACHE_PREFIX) ? CACHE_PREFIX.length : OLD_CACHE_PREFIX.length)
                )
            )
            .map((k) => caches.delete(k))
        )
      )
    );
  }
});
