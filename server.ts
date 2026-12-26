import 'dotenv/config';
import express, { Request, Response } from 'express';
import dns from 'dns/promises';
import net from 'net';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

let aiClient: GoogleGenAI | null = null;
let audioAiClient: GoogleGenAI | null = null;

function getAi(): GoogleGenAI {
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return aiClient;
}

function getAudioAi(): GoogleGenAI {
  if (!audioAiClient) {
    audioAiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return audioAiClient;
}

const SIRI_APP_IDS = [
  'finder',
  'launchpad',
  'safari',
  'terminal',
  'monitor',
  'vscode',
  'devtools',
  'word',
  'excel',
  'powerpoint',
  'gimp',
  'photoshop',
  'acrobat',
  'vlc',
  'music',
  'facetime',
  'photos',
  'audacity',
  'settings',
] as const;

const SIRI_FOLDERS = ['desktop', 'documents', 'downloads', 'pictures', 'music', 'recents', 'applications', 'trash'] as const;

const SIRI_ACCENTS = ['blue', 'purple', 'pink', 'red', 'orange', 'yellow', 'green', 'graphite'] as const;

const SIRI_VOICES = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);

const SIRI_TOOLS: Array<Record<string, unknown>> = [
  {
    type: 'function',
    name: 'web_search',
    description: 'Search the live web (Wikipedia and DuckDuckGo) to answer current facts, news, people, places, or general knowledge questions.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Concise search query.' },
      },
      required: ['query'],
    },
  },
  {
    type: 'function',
    name: 'get_weather',
    description: 'Get live real-time weather conditions and temperature for any city or location.',
    parameters: {
      type: 'object',
      properties: {
        location: { type: 'string', description: 'City or place name, e.g. Tokyo, London, New York.' },
      },
      required: ['location'],
    },
  },
  {
    type: 'function',
    name: 'open_app',
    description: 'Open or focus a built-in macOS application on the user desktop.',
    parameters: {
      type: 'object',
      properties: {
        appId: {
          type: 'string',
          enum: [...SIRI_APP_IDS],
          description: 'The ID of the macOS app to open.',
        },
        folder: {
          type: 'string',
          enum: [...SIRI_FOLDERS],
          description: 'Optional folder to open when appId is finder.',
        },
        pane: {
          type: 'string',
          description: 'Optional preferences pane when appId is settings (e.g. general, desktop, dock, language, sound, users).',
        },
      },
      required: ['appId'],
    },
  },
  {
    type: 'function',
    name: 'close_active_window',
    description: 'Close the currently focused window.',
    parameters: { type: 'object', properties: {} },
  },
  {
    type: 'function',
    name: 'minimize_active_window',
    description: 'Minimize the currently focused window to the Dock.',
    parameters: { type: 'object', properties: {} },
  },
  {
    type: 'function',
    name: 'open_mission_control',
    description: 'Toggle Mission Control to show all open windows.',
    parameters: { type: 'object', properties: {} },
  },
  {
    type: 'function',
    name: 'lock_screen',
    description: 'Lock the macOS screen immediately.',
    parameters: { type: 'object', properties: {} },
  },
  {
    type: 'function',
    name: 'sleep_mac',
    description: 'Put the macOS display to sleep.',
    parameters: { type: 'object', properties: {} },
  },
  {
    type: 'function',
    name: 'restart_mac',
    description: 'Restart the macOS desktop session.',
    parameters: { type: 'object', properties: {} },
  },
  {
    type: 'function',
    name: 'open_about',
    description: 'Open the About This Mac window.',
    parameters: { type: 'object', properties: {} },
  },
  {
    type: 'function',
    name: 'set_theme',
    description: 'Switch macOS appearance between light mode and dark mode.',
    parameters: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['light', 'dark'] },
      },
      required: ['mode'],
    },
  },
  {
    type: 'function',
    name: 'set_accent_color',
    description: 'Change the macOS system accent color.',
    parameters: {
      type: 'object',
      properties: {
        color: { type: 'string', enum: [...SIRI_ACCENTS] },
      },
      required: ['color'],
    },
  },
  {
    type: 'function',
    name: 'set_volume',
    description: 'Set the system sound output volume from 0 (muted) to 100 (max).',
    parameters: {
      type: 'object',
      properties: {
        level: { type: 'number', description: 'Volume percentage 0 to 100.' },
      },
      required: ['level'],
    },
  },
  {
    type: 'function',
    name: 'toggle_desktop_icons',
    description: 'Show or hide icons on the desktop.',
    parameters: {
      type: 'object',
      properties: {
        visible: { type: 'boolean' },
      },
      required: ['visible'],
    },
  },
  {
    type: 'function',
    name: 'set_dock_option',
    description: 'Change Dock preferences such as auto-hide or magnification.',
    parameters: {
      type: 'object',
      properties: {
        autoHide: { type: 'boolean' },
        magnification: { type: 'boolean' },
      },
    },
  },
  {
    type: 'function',
    name: 'set_language',
    description: 'Switch the macOS interface language between English (en) and Japanese (ja).',
    parameters: {
      type: 'object',
      properties: {
        code: { type: 'string', enum: ['en', 'ja'] },
      },
      required: ['code'],
    },
  },
  {
    type: 'function',
    name: 'create_folder',
    description: 'Create a new folder in Finder.',
    parameters: {
      type: 'object',
      properties: {
        parentId: {
          type: 'string',
          enum: ['desktop', 'documents', 'downloads', 'pictures', 'music'],
          description: 'Destination folder.',
        },
        name: { type: 'string', description: 'Name of the new folder.' },
      },
      required: ['parentId', 'name'],
    },
  },
  {
    type: 'function',
    name: 'create_file',
    description: 'Create a new text or code file in Finder with the provided content.',
    parameters: {
      type: 'object',
      properties: {
        parentId: {
          type: 'string',
          enum: ['desktop', 'documents', 'downloads', 'pictures', 'music'],
        },
        name: { type: 'string', description: 'Filename with extension, e.g. notes.txt' },
        content: { type: 'string', description: 'Text content of the file.' },
      },
      required: ['parentId', 'name', 'content'],
    },
  },
  {
    type: 'function',
    name: 'search_web',
    description: 'Open Safari and run a web search for the given query when the user asks to browse or search in Safari.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query.' },
      },
      required: ['query'],
    },
  },
  {
    type: 'function',
    name: 'open_url',
    description: 'Open a specific website URL in Safari.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Full http/https URL or domain name.' },
      },
      required: ['url'],
    },
  },
  {
    type: 'function',
    name: 'set_timer',
    description: 'Start a live countdown timer with an alert when it completes.',
    parameters: {
      type: 'object',
      properties: {
        seconds: { type: 'number', description: 'Duration in seconds (1 to 86400).' },
        label: { type: 'string', description: 'Short label for the timer.' },
      },
      required: ['seconds'],
    },
  },
  {
    type: 'function',
    name: 'create_notification',
    description: 'Post a reminder or custom notification to macOS Notification Center.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        body: { type: 'string' },
      },
      required: ['title', 'body'],
    },
  },
];

function extractGeminiError(err: unknown): { status: number; message: string } {
  const anyErr = err as { status?: number; code?: number; message?: string; error?: { message?: string; code?: number } };
  const rawStatus = Number(anyErr?.status ?? anyErr?.code ?? anyErr?.error?.code ?? 500);
  const msg = String(anyErr?.error?.message ?? anyErr?.message ?? 'Siri could not reach the assistant service.');
  if (rawStatus === 429 || /quota|rate limit/i.test(msg)) {
    return { status: 429, message: 'Siri is receiving too many requests right now. Please try again in a moment.' };
  }
  if (rawStatus === 401 || rawStatus === 403 || /api key/i.test(msg)) {
    return { status: 500, message: 'Server assistant API key is missing or unauthorized.' };
  }
  if (rawStatus >= 400 && rawStatus < 600) {
    return { status: rawStatus, message: msg.slice(0, 260) };
  }
  return { status: 500, message: msg.slice(0, 260) };
}

function extractSourcesFromInteraction(interaction: unknown): Array<{ title?: string; url: string }> {
  const sources: Array<{ title?: string; url: string }> = [];
  const seen = new Set<string>();
  const outputs = (interaction as { outputs?: Array<Record<string, unknown>> })?.outputs;
  if (!Array.isArray(outputs)) return sources;
  for (const out of outputs) {
    if (out?.type !== 'model_output') continue;
    const content = out.content as Array<Record<string, unknown>> | undefined;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      const annotations = part?.annotations as Array<Record<string, unknown>> | undefined;
      if (!Array.isArray(annotations)) continue;
      for (const ann of annotations) {
        if (ann?.type === 'url_citation' && typeof ann.url === 'string' && /^https?:\/\//i.test(ann.url)) {
          if (seen.has(ann.url)) continue;
          seen.add(ann.url);
          sources.push({
            url: ann.url,
            title: typeof ann.title === 'string' && ann.title.trim() ? ann.title.trim() : undefined,
          });
        }
      }
    }
  }
  return sources.slice(0, 6);
}

async function runSiriWebSearch(query: string): Promise<{
  results: Array<{ title: string; snippet: string; url: string }>;
}> {
  const results: Array<{ title: string; snippet: string; url: string }> = [];
  const q = query.trim();
  if (!q) return { results };

  const wikiTask = (async () => {
    try {
      const r = await fetch(
        `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&utf8=&format=json&origin=*&srlimit=4`,
        { headers: { 'User-Agent': 'WebintoshSiri/1.0' } }
      );
      if (!r.ok) return;
      const d = (await r.json()) as {
        query?: { search?: Array<{ title: string; snippet: string }> };
      };
      for (const item of d.query?.search || []) {
        results.push({
          title: item.title,
          snippet: item.snippet.replace(/<[^>]+>/g, '').slice(0, 260),
          url: `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, '_'))}`,
        });
      }
    } catch {
      // ignore wiki failure
    }
  })();

  const ddgTask = (async () => {
    try {
      const r = await fetch(
        `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`,
        { headers: { 'User-Agent': 'WebintoshSiri/1.0' } }
      );
      if (!r.ok) return;
      const d = (await r.json()) as {
        Heading?: string;
        AbstractText?: string;
        AbstractURL?: string;
        RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
      };
      if (d.AbstractText && d.AbstractURL && /^https?:\/\//i.test(d.AbstractURL)) {
        results.unshift({
          title: d.Heading || q,
          snippet: d.AbstractText.slice(0, 320),
          url: d.AbstractURL,
        });
      }
      for (const topic of (d.RelatedTopics || []).slice(0, 3)) {
        if (topic.Text && topic.FirstURL && /^https?:\/\//i.test(topic.FirstURL)) {
          results.push({
            title: topic.Text.split(' - ')[0]?.slice(0, 80) || q,
            snippet: topic.Text.slice(0, 240),
            url: topic.FirstURL,
          });
        }
      }
    } catch {
      // ignore ddg failure
    }
  })();

  await Promise.all([wikiTask, ddgTask]);
  const seen = new Set<string>();
  return {
    results: results
      .filter((r) => {
        if (seen.has(r.url)) return false;
        seen.add(r.url);
        return true;
      })
      .slice(0, 5),
  };
}

const WMO_WEATHER_LABELS: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Foggy',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  71: 'Slight snow',
  73: 'Moderate snow',
  75: 'Heavy snow',
  80: 'Rain showers',
  81: 'Moderate rain showers',
  82: 'Heavy rain showers',
  95: 'Thunderstorm',
};

async function runSiriWeather(location: string): Promise<Record<string, unknown>> {
  const q = location.trim();
  if (!q) return { error: 'Missing location' };
  const geoRes = await fetch(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&language=en&format=json`
  );
  if (!geoRes.ok) return { error: 'Could not geocode location.' };
  const geoData = (await geoRes.json()) as {
    results?: Array<{ name: string; country?: string; admin1?: string; latitude: number; longitude: number }>;
  };
  const place = geoData.results?.[0];
  if (!place) return { error: `Location "${q}" not found.` };

  const wxRes = await fetch(
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`
  );
  if (!wxRes.ok) return { error: 'Could not fetch live weather.' };
  const wx = (await wxRes.json()) as {
    current?: {
      temperature_2m?: number;
      apparent_temperature?: number;
      relative_humidity_2m?: number;
      wind_speed_10m?: number;
      weather_code?: number;
    };
    daily?: { temperature_2m_max?: number[]; temperature_2m_min?: number[] };
  };
  const cur = wx.current || {};
  const tempC = typeof cur.temperature_2m === 'number' ? Math.round(cur.temperature_2m) : null;
  const tempF = tempC !== null ? Math.round((tempC * 9) / 5 + 32) : null;
  const code = typeof cur.weather_code === 'number' ? cur.weather_code : -1;
  return {
    location: [place.name, place.admin1, place.country].filter(Boolean).join(', '),
    condition: WMO_WEATHER_LABELS[code] || 'Clear',
    temperatureC: tempC,
    temperatureF: tempF,
    humidityPercent: cur.relative_humidity_2m ?? null,
    windKmh: cur.wind_speed_10m ?? null,
    highC: wx.daily?.temperature_2m_max?.[0] !== undefined ? Math.round(wx.daily.temperature_2m_max[0]) : null,
    lowC: wx.daily?.temperature_2m_min?.[0] !== undefined ? Math.round(wx.daily.temperature_2m_min[0]) : null,
    sourceUrl: `https://open-meteo.com/`,
  };
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const FETCH_TIMEOUT_MS = 10_000;
const MAX_HTML_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_ASSET_BYTES = 8 * 1024 * 1024; // 8 MB
const MAX_CSS_BYTES = 1 * 1024 * 1024; // 1 MB per stylesheet
const MAX_REDIRECTS = 5;
const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 127) return true; // Loopback
  if (a === 169 && b === 254) return true; // Link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmark
  if (a === 198 && b === 51 && parts[2] === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && parts[2] === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isBlockedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase();
  const ver = net.isIP(ip);
  if (ver === 4) return isBlockedIpv4(ip);
  if (ver === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // ULA fc00::/7
    if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
      return true; // Link-local fe80::/10
    }
    if (ip.startsWith('ff')) return true; // Multicast
    if (ip.startsWith('::ffff:')) {
      const mapped = ip.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) return isBlockedIpv4(mapped);
    }
    return false;
  }
  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are allowed.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Access to local or internal hosts is blocked.');
  }

  const strippedHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (net.isIP(strippedHost)) {
    if (isBlockedIp(strippedHost)) {
      throw new Error('Access to private or loopback IP addresses is blocked.');
    }
    return parsed;
  }

  const lookups = await dns.lookup(strippedHost, { all: true });
  if (!lookups || lookups.length === 0) {
    throw new Error('Unable to resolve domain name.');
  }
  for (const entry of lookups) {
    if (isBlockedIp(entry.address)) {
      throw new Error('Domain resolves to a private or restricted IP address.');
    }
  }
  return parsed;
}

async function readBodyWithLimit(res: globalThis.Response, maxBytes: number): Promise<Buffer> {
  const clHeader = res.headers.get('content-length');
  if (clHeader && Number(clHeader) > maxBytes) {
    throw new Error('Remote response exceeds maximum allowed size.');
  }
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error('Remote response exceeds maximum allowed size.');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

async function safeFetch(
  initialUrl: string,
  accept: string,
  maxBytes: number,
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<{ finalUrl: string; response: globalThis.Response; buffer: Buffer }> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const validated = await assertSafePublicUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: globalThis.Response;
    try {
      response = await fetch(validated.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: accept,
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const loc = response.headers.get('location');
      if (!loc) throw new Error('Redirect response missing Location header.');
      if (hop === MAX_REDIRECTS) throw new Error('Too many redirects.');
      currentUrl = new URL(loc, validated).toString();
      continue;
    }

    const buffer = await readBodyWithLimit(response, maxBytes);
    return { finalUrl: validated.toString(), response, buffer };
  }
  throw new Error('Too many redirects.');
}

function resolveHttpUrl(raw: string, baseUrl: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('#')) return null;
  if (/^(javascript|vbscript|file|blob):/i.test(trimmed)) return null;
  if (/^data:/i.test(trimmed)) {
    if (/^data:image\/(png|jpe?g|gif|webp|avif|svg\+xml);/i.test(trimmed)) return trimmed;
    return null;
  }
  try {
    const u = new URL(trimmed, baseUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.toString();
  } catch {
    return null;
  }
}

function toAssetProxyUrl(raw: string, baseUrl: string): string {
  if (/^data:image\/(png|jpe?g|gif|webp|avif);/i.test(raw.trim())) {
    return raw.trim();
  }
  const resolved = resolveHttpUrl(raw, baseUrl);
  if (!resolved) return '';
  return `/api/asset?url=${encodeURIComponent(resolved)}`;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function escapeAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function rewriteCssUrls(css: string, baseUrl: string): string {
  // Strip @import rules referencing untrusted schemes and rewrite safe url(...) references
  let out = css
    .replace(/expression\s*\([^)]*\)/gi, '')
    .replace(/@import\s+(?:url\()?["']?([^"')]+)["']?\)?[^;]*;/gi, '');

  out = out.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (_, _q, target: string) => {
    const t = target.trim();
    if (!t || t.startsWith('#')) return `url("${t}")`;
    if (/^data:image\//i.test(t) || /^data:font\//i.test(t)) return `url("${t}")`;
    const proxied = toAssetProxyUrl(t, baseUrl);
    return proxied ? `url("${proxied}")` : 'none';
  });

  // Scope document-level selectors cleanly for Shadow DOM isolation
  out = out
    .replace(/(^|[\s,}])html(?=\s*[{,.:#\[>]|$)/gi, '$1:host')
    .replace(/(^|[\s,}])body(?=\s*[{,.:#\[>]|$)/gi, '$1.safari-doc-body')
    .replace(/:root\b/gi, ':host');

  return out;
}

function sanitizeSvg(rawSvg: string): string {
  return rawSvg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|xlink:href)\s*=\s*(?:"javascript:[^"]*"|'javascript:[^']*')/gi, '');
}

function sanitizeAndRewriteHtml(rawHtml: string, baseUrl: string): {
  title: string;
  description: string;
  styles: string[];
  stylesheetUrls: string[];
  bodyHtml: string;
  readerHtml: string;
} {
  const titleMatch = rawHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, '').trim()) : '';

  const descMatch = rawHtml.match(
    /<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["'][^>]*>/i
  ) || rawHtml.match(
    /<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["'][^>]*>/i
  );
  const description = descMatch ? decodeHtmlEntities(descMatch[1].trim()) : '';

  // Collect inline <style> blocks
  const styles: string[] = [];
  rawHtml.replace(/<style[^>]*>([\s\S]*?)<\/style>/gi, (_, cssContent: string) => {
    const trimmed = cssContent.trim();
    if (trimmed) styles.push(rewriteCssUrls(trimmed, baseUrl));
    return '';
  });

  // Collect external stylesheets (cap at 5 to keep page loads snappy)
  const stylesheetUrls: string[] = [];
  const linkRe = /<link\b[^>]*>/gi;
  let linkMatch: RegExpExecArray | null;
  while ((linkMatch = linkRe.exec(rawHtml)) !== null && stylesheetUrls.length < 5) {
    const tag = linkMatch[0];
    if (!/\brel\s*=\s*["']?[^"'>]*stylesheet/i.test(tag)) continue;
    const hrefMatch = tag.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const href = hrefMatch ? decodeHtmlEntities(hrefMatch[1] || hrefMatch[2] || hrefMatch[3] || '') : '';
    const resolved = resolveHttpUrl(href, baseUrl);
    if (resolved && !stylesheetUrls.includes(resolved)) {
      stylesheetUrls.push(resolved);
    }
  }

  // Extract body inner HTML
  const bodyMatch = rawHtml.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  let working = bodyMatch ? bodyMatch[1] : rawHtml;

  // Strip dangerous / executable / non-renderable tags
  const dropBlockTags = [
    'script',
    'style',
    'iframe',
    'object',
    'embed',
    'applet',
    'frame',
    'frameset',
    'noscript',
    'template',
    'textarea',
    'noembed',
  ];
  for (const tag of dropBlockTags) {
    const re = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi');
    working = working.replace(re, '');
    const selfRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
    working = working.replace(selfRe, '');
  }
  working = working
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(base|meta|link|param|track)\b[^>]*\/?>/gi, '');

  // Rewrite attributes safely
  working = working.replace(/<([a-zA-Z][a-zA-Z0-9:-]*)\b([^>]*)>/g, (full, tagRaw: string, attrsRaw: string) => {
    const tag = tagRaw.toLowerCase();
    const isSelfClosing = attrsRaw.trim().endsWith('/');
    const cleanedAttrs = attrsRaw.replace(/\/\s*$/, '');

    // Parse attributes with regex
    const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    const outAttrs: string[] = [];
    let resolvedSrc: string | null = null;
    let lazySrc: string | null = null;
    let m: RegExpExecArray | null;

    while ((m = attrRe.exec(cleanedAttrs)) !== null) {
      const name = m[1].toLowerCase();
      const rawVal = decodeHtmlEntities(m[2] ?? m[3] ?? m[4] ?? '');

      // Strip all event handlers and dangerous attributes
      if (name.startsWith('on')) continue;
      if (
        name === 'srcdoc' ||
        name === 'formaction' ||
        name === 'xlink:href' ||
        name === 'integrity' ||
        name === 'crossorigin' ||
        name === 'nonce' ||
        name === 'ping' ||
        name === 'target'
      ) {
        continue;
      }

      if (tag === 'img' && (name === 'data-src' || name === 'data-original' || name === 'data-lazy-src')) {
        if (!lazySrc && rawVal) lazySrc = rawVal;
        continue;
      }

      if (name === 'href' && tag === 'a') {
        if (rawVal.startsWith('#')) {
          outAttrs.push(`href="${escapeAttr(rawVal)}"`);
          continue;
        }
        const resolved = resolveHttpUrl(rawVal, baseUrl);
        if (resolved) {
          outAttrs.push(`href="${escapeAttr(resolved)}"`);
          outAttrs.push(`data-safari-href="${escapeAttr(resolved)}"`);
        }
        continue;
      }

      if (name === 'action' && tag === 'form') {
        const resolved = resolveHttpUrl(rawVal || baseUrl, baseUrl);
        if (resolved) {
          outAttrs.push(`action="${escapeAttr(resolved)}"`);
          outAttrs.push(`data-safari-action="${escapeAttr(resolved)}"`);
        }
        continue;
      }

      if ((name === 'src' || name === 'poster') && ['img', 'source', 'video', 'audio', 'picture'].includes(tag)) {
        const proxied = toAssetProxyUrl(rawVal, baseUrl);
        if (proxied) {
          if (name === 'src') resolvedSrc = proxied;
          outAttrs.push(`${name}="${escapeAttr(proxied)}"`);
        }
        continue;
      }

      if (name === 'srcset') {
        const rewritten = rawVal
          .split(',')
          .map((part) => {
            const pieces = part.trim().split(/\s+/);
            if (!pieces[0]) return '';
            const proxied = toAssetProxyUrl(pieces[0], baseUrl);
            if (!proxied) return '';
            return pieces.length > 1 ? `${proxied} ${pieces.slice(1).join(' ')}` : proxied;
          })
          .filter(Boolean)
          .join(', ');
        if (rewritten) outAttrs.push(`srcset="${escapeAttr(rewritten)}"`);
        continue;
      }

      if (name === 'style') {
        const safeStyle = rewriteCssUrls(rawVal, baseUrl);
        if (safeStyle) outAttrs.push(`style="${escapeAttr(safeStyle)}"`);
        continue;
      }

      // Guard any remaining URL-like attribute against javascript: / vbscript:
      if (/^(javascript|vbscript):/i.test(rawVal.trim())) continue;

      if (m[2] !== undefined || m[3] !== undefined || m[4] !== undefined) {
        outAttrs.push(`${name}="${escapeAttr(rawVal)}"`);
      } else {
        outAttrs.push(name);
      }
    }

    if (tag === 'img' && !resolvedSrc && lazySrc) {
      const proxied = toAssetProxyUrl(lazySrc, baseUrl);
      if (proxied) outAttrs.push(`src="${escapeAttr(proxied)}"`);
    }
    if (tag === 'img') {
      outAttrs.push('loading="lazy"');
      outAttrs.push('referrerpolicy="no-referrer"');
    }

    return `<${tag}${outAttrs.length ? ' ' + outAttrs.join(' ') : ''}${isSelfClosing ? ' /' : ''}>`;
  });

  // Build Reader Mode HTML cleanly from article/main or working HTML
  const articleMatch =
    working.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i) ||
    working.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  const readerSource = (articleMatch ? articleMatch[1] : working)
    .replace(/<(nav|aside|footer|header|form|button|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, '');

  const readerBlocks: string[] = [];
  const blockRe = /<(h[1-4]|p|blockquote|pre|ul|ol|figure)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let bMatch: RegExpExecArray | null;
  while ((bMatch = blockRe.exec(readerSource)) !== null && readerBlocks.length < 180) {
    const tag = bMatch[1].toLowerCase();
    const inner = bMatch[2].trim();
    const textOnly = inner.replace(/<[^>]+>/g, '').trim();
    if (!textOnly && !/<img\b/i.test(inner)) continue;
    if (tag === 'p' && textOnly.length < 18 && !/<img\b/i.test(inner)) continue;
    // Strip inline style/class attributes for serene reader typography
    const cleanInner = inner.replace(/\s+(style|class|id|width|height)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    readerBlocks.push(`<${tag}>${cleanInner}</${tag}>`);
  }

  let hostLabel = baseUrl;
  try {
    hostLabel = new URL(baseUrl).hostname.replace(/^www\./, '');
  } catch {
    // ignore
  }

  const readerHtml = `
    <article class="reader-article">
      <header class="reader-header">
        <div class="reader-domain">${escapeAttr(hostLabel)}</div>
        <h1>${escapeAttr(title || hostLabel)}</h1>
        ${description ? `<p class="reader-lead">${escapeAttr(description)}</p>` : ''}
      </header>
      <div class="reader-content">
        ${readerBlocks.length > 0 ? readerBlocks.join('\n') : `<p>Switch to Full Page view to inspect this website.</p>`}
      </div>
    </article>
  `;

  return {
    title: title || hostLabel,
    description,
    styles,
    stylesheetUrls,
    bodyHtml: working,
    readerHtml,
  };
}

function escapeHtmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  const resolveEmbeddedDir = (name: string) => {
    const pubDir = path.resolve(__dirname, 'public', name);
    if (fs.existsSync(pubDir)) return pubDir;
    return path.resolve(__dirname, 'dist', name);
  };

  // Serve extracted Soundscaper (Audacity 4) audio editor bundle directly with scoped isolation headers
  app.use(
    '/soundscaper',
    express.static(resolveEmbeddedDir('soundscaper'), {
      index: 'index.html',
      maxAge: '1h',
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.wasm')) {
          res.setHeader('Content-Type', 'application/wasm');
        }
        if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache');
          res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
          res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        }
      },
    })
  );

  // Serve built KubeezCut video editor and miniPaint bundles directly
  app.use(
    '/kubeezcut',
    express.static(resolveEmbeddedDir('kubeezcut'), {
      index: 'index.html',
      maxAge: '1h',
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.wasm')) {
          res.setHeader('Content-Type', 'application/wasm');
        }
        if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    })
  );

  app.use(
    '/minipaint',
    express.static(resolveEmbeddedDir('minipaint'), {
      index: 'index.html',
      maxAge: '1h',
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    })
  );

  // Serve ONLYOFFICE & static public assets directly in Express so large binary/HTML trees bypass Vite middleware
  app.use(
    '/office',
    express.static(resolveEmbeddedDir('office'), {
      maxAge: '1h',
      setHeaders: (res, filePath) => {
        if (filePath.endsWith(`${path.sep}x2t.wasm`) || filePath.endsWith('/x2t.wasm')) {
          res.setHeader('Content-Encoding', 'br');
          res.setHeader('Content-Type', 'application/wasm');
          res.setHeader('Cache-Control', 'public, max-age=31556952, immutable');
        } else if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    })
  );

  app.use('/assets', express.static(resolveEmbeddedDir('assets'), { maxAge: '1h' }));

  app.get('/sw.js', (_req, res, next) => {
    const swPath = path.resolve(__dirname, 'public', 'sw.js');
    if (fs.existsSync(swPath)) {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(swPath);
      return;
    }
    next();
  });

  // Never fall back to Webintosh index.html for missing embedded app subpaths
  app.use(['/kubeezcut', '/soundscaper', '/minipaint', '/office'], (_req, res) => {
    res.status(404).type('text/plain').send('Embedded app asset not found');
  });

  // Live iframe-free web engine: fetch, sanitize, and rewrite external pages server-side
  app.get('/api/browse', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Missing url query parameter.' });
      return;
    }

    try {
      const { finalUrl, response, buffer } = await safeFetch(
        rawUrl,
        'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,image/*;q=0.7,*/*;q=0.5',
        MAX_HTML_BYTES
      );

      const contentType = (response.headers.get('content-type') || 'text/html').toLowerCase();

      if (contentType.startsWith('image/')) {
        const proxied = `/api/asset?url=${encodeURIComponent(finalUrl)}`;
        res.json({
          url: rawUrl,
          finalUrl,
          title: new URL(finalUrl).pathname.split('/').pop() || 'Image',
          description: '',
          contentType,
          status: response.status,
          byteLength: buffer.byteLength,
          styles: [],
          html: `<div style="display:flex;align-items:center;justify-content:center;min-height:80vh;background:#111;padding:24px;"><img src="${escapeAttr(proxied)}" alt="Image" style="max-width:100%;max-height:85vh;object-fit:contain;border-radius:6px;" /></div>`,
          readerHtml: `<div style="text-align:center;padding:32px;"><img src="${escapeAttr(proxied)}" alt="Image" style="max-width:100%;border-radius:8px;" /></div>`,
          isImage: true,
        });
        return;
      }

      const rawText = buffer.toString('utf-8');

      if (!contentType.includes('html') && !contentType.includes('xml')) {
        const safeText = escapeHtmlText(rawText.slice(0, 200_000));
        res.json({
          url: rawUrl,
          finalUrl,
          title: new URL(finalUrl).hostname,
          description: '',
          contentType,
          status: response.status,
          byteLength: buffer.byteLength,
          styles: [],
          html: `<pre style="padding:20px;font-family:ui-monospace,monospace;font-size:12.5px;white-space:pre-wrap;word-break:break-word;">${safeText}</pre>`,
          readerHtml: `<pre style="padding:20px;font-family:ui-monospace,monospace;font-size:12.5px;white-space:pre-wrap;word-break:break-word;">${safeText}</pre>`,
          isText: true,
        });
        return;
      }

      const parsed = sanitizeAndRewriteHtml(rawText, finalUrl);

      // Fetch linked external stylesheets server-side in parallel (short timeout)
      const fetchedStyles = await Promise.all(
        parsed.stylesheetUrls.map(async (cssUrl) => {
          try {
            const fetched = await safeFetch(cssUrl, 'text/css,*/*;q=0.1', MAX_CSS_BYTES, 4500);
            const ct = (fetched.response.headers.get('content-type') || '').toLowerCase();
            if (!fetched.response.ok) return '';
            if (ct.includes('html')) return '';
            return rewriteCssUrls(fetched.buffer.toString('utf-8'), fetched.finalUrl);
          } catch {
            return '';
          }
        })
      );

      res.json({
        url: rawUrl,
        finalUrl,
        title: parsed.title,
        description: parsed.description,
        contentType,
        status: response.status,
        byteLength: buffer.byteLength,
        styles: [...fetchedStyles.filter(Boolean), ...parsed.styles],
        html: parsed.bodyHtml,
        readerHtml: parsed.readerHtml,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load website.';
      const statusCode =
        msg.includes('blocked') || msg.includes('Only http') || msg.includes('Invalid URL')
          ? 400
          : 502;
      res.status(statusCode).json({ error: msg });
    }
  });

  // Safe asset proxy for images, fonts, CSS, and sanitized SVGs (zero CORS blocking)
  app.get('/api/asset', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).send('Missing url');
      return;
    }

    try {
      const { finalUrl, response, buffer } = await safeFetch(
        rawUrl,
        'image/avif,image/webp,image/png,image/jpeg,image/svg+xml,image/*,text/css,font/*,*/*;q=0.5',
        MAX_ASSET_BYTES
      );
      if (!response.ok) {
        res.status(response.status).send('Asset fetch failed');
        return;
      }

      const rawCt = (response.headers.get('content-type') || 'application/octet-stream').toLowerCase();
      if (rawCt.includes('text/html') || rawCt.includes('application/xhtml')) {
        res.status(415).send('Blocked HTML response from asset endpoint');
        return;
      }

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=300');

      if (rawCt.includes('text/css')) {
        res.setHeader('Content-Type', 'text/css; charset=utf-8');
        res.send(rewriteCssUrls(buffer.toString('utf-8'), finalUrl));
        return;
      }

      if (rawCt.includes('image/svg+xml')) {
        res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
        res.send(sanitizeSvg(buffer.toString('utf-8')));
        return;
      }

      res.setHeader('Content-Type', rawCt.split(';')[0] || 'application/octet-stream');
      res.send(buffer);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Asset blocked';
      res.status(msg.includes('blocked') || msg.includes('Invalid URL') ? 400 : 502).send(msg);
    }
  });

  // Live server-side web search (Wikipedia + DuckDuckGo instant answers, zero CORS)
  app.get('/api/search', async (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 200) : '';
    if (!q) {
      res.json({ query: '', results: [] });
      return;
    }

    type SearchHit = { title: string; snippet: string; url: string; source: string };
    const results: SearchHit[] = [];

    const wikiTask = (async () => {
      try {
        const apiUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&format=json&srlimit=10`;
        const { response, buffer } = await safeFetch(apiUrl, 'application/json', 1024 * 1024, 6000);
        if (!response.ok) return;
        const data = JSON.parse(buffer.toString('utf-8')) as {
          query?: { search?: { title: string; snippet: string }[] };
        };
        for (const item of data?.query?.search || []) {
          results.push({
            title: item.title,
            snippet: decodeHtmlEntities(item.snippet.replace(/<[^>]+>/g, '')),
            url: `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, '_'))}`,
            source: 'Wikipedia',
          });
        }
      } catch {
        // ignore search source failure
      }
    })();

    const ddgTask = (async () => {
      try {
        const apiUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`;
        const { response, buffer } = await safeFetch(apiUrl, 'application/json', 1024 * 1024, 5000);
        if (!response.ok) return;
        const data = JSON.parse(buffer.toString('utf-8')) as {
          Heading?: string;
          AbstractText?: string;
          AbstractURL?: string;
          RelatedTopics?: { Text?: string; FirstURL?: string }[];
        };
        if (data.AbstractText && data.AbstractURL && /^https?:\/\//i.test(data.AbstractURL)) {
          results.unshift({
            title: data.Heading || q,
            snippet: data.AbstractText,
            url: data.AbstractURL,
            source: 'Web',
          });
        }
        for (const topic of (data.RelatedTopics || []).slice(0, 4)) {
          if (topic.Text && topic.FirstURL && /^https?:\/\//i.test(topic.FirstURL)) {
            results.push({
              title: topic.Text.split(' - ')[0]?.slice(0, 80) || q,
              snippet: topic.Text,
              url: topic.FirstURL,
              source: 'DuckDuckGo',
            });
          }
        }
      } catch {
        // ignore search source failure
      }
    })();

    await Promise.all([wikiTask, ddgTask]);

    // Deduplicate by URL
    const seen = new Set<string>();
    const unique = results.filter((r) => {
      if (seen.has(r.url)) return false;
      seen.add(r.url);
      return true;
    });

    res.json({ query: q, results: unique });
  });

  // Lightweight same-origin FaceTime signaling relay (instant ring, accept, decline, and room sync)
  const facetimeSsePeers = new Map<string, Set<Response>>();
  const isValidFtPeerId = (id: string) => /^[a-zA-Z0-9_-]{3,80}$/.test(id);

  app.get('/api/facetime/events', (req: Request, res: Response) => {
    const peerId = typeof req.query.peerId === 'string' ? req.query.peerId.trim() : '';
    if (!isValidFtPeerId(peerId)) {
      res.status(400).json({ error: 'Invalid peerId' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(`event: ready\ndata: ${JSON.stringify({ peerId })}\n\n`);

    let listeners = facetimeSsePeers.get(peerId);
    if (!listeners) {
      listeners = new Set<Response>();
      facetimeSsePeers.set(peerId, listeners);
    }
    listeners.add(res);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        // ignore
      }
    }, 20_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      const set = facetimeSsePeers.get(peerId);
      if (set) {
        set.delete(res);
        if (set.size === 0) facetimeSsePeers.delete(peerId);
      }
    });
  });

  app.post('/api/facetime/signal', (req: Request, res: Response) => {
    const body = req.body as { toPeerId?: unknown; fromPeerId?: unknown; signal?: unknown };
    const toPeerId = typeof body?.toPeerId === 'string' ? body.toPeerId.trim() : '';
    const fromPeerId = typeof body?.fromPeerId === 'string' ? body.fromPeerId.trim() : '';
    if (!isValidFtPeerId(toPeerId) || !isValidFtPeerId(fromPeerId) || !body?.signal || typeof body.signal !== 'object') {
      res.status(400).json({ error: 'Invalid signal payload' });
      return;
    }

    const targets = facetimeSsePeers.get(toPeerId);
    if (!targets || targets.size === 0) {
      res.json({ ok: true, delivered: false });
      return;
    }

    const payload = `data: ${JSON.stringify({ fromPeerId, signal: body.signal })}\n\n`;
    let deliveredCount = 0;
    targets.forEach((clientRes) => {
      try {
        clientRes.write(payload);
        deliveredCount += 1;
      } catch {
        // ignore dead socket
      }
    });
    res.json({ ok: true, delivered: deliveredCount > 0 });
  });

  // Siri assistant powered by Gemini Interactions API (gemini-helium + Google Search + macOS actions)
  app.post('/api/siri', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    const body = req.body as {
      message?: unknown;
      history?: Array<{ role?: string; text?: string }>;
      context?: {
        theme?: string;
        volume?: number;
        lang?: string;
        username?: string;
        openApps?: string[];
        desktopIcons?: boolean;
        screenSize?: string;
        cpuCores?: number;
        fileCount?: number;
        fileNames?: string[];
        currentTime?: string;
      };
    };

    const message = typeof body?.message === 'string' ? body.message.trim() : '';
    if (!message) {
      res.status(400).json({ error: 'Message is required.' });
      return;
    }
    if (message.length > 2000) {
      res.status(400).json({ error: 'Message is too long (max 2000 characters).' });
      return;
    }

    const ctx = body.context || {};
    const safeHistory = Array.isArray(body.history)
      ? body.history
          .filter(
            (h) =>
              h &&
              (h.role === 'user' || h.role === 'assistant') &&
              typeof h.text === 'string' &&
              h.text.trim().length > 0
          )
          .slice(-8)
          .map((h) => ({
            role: h.role === 'assistant' ? 'assistant' : 'user',
            text: String(h.text).slice(0, 600),
          }))
      : [];

    const historyBlock =
      safeHistory.length > 0
        ? safeHistory
            .map((h) => `${h.role === 'user' ? 'User' : 'Siri'}: ${h.text}`)
            .join('\n')
        : '';

    const systemInstruction = [
      'You are Siri, the intelligent voice assistant built into macOS Catalina (Webintosh 10.15).',
      'Speak in a natural, crisp, warm, slightly witty macOS Siri voice. Keep replies concise (1 to 3 short sentences) and easy to read aloud—no markdown headings, no bullet spam, no asterisks, no code blocks unless explicitly asked to write code.',
      'You can control this Mac directly by calling the provided tools whenever the user wants to open/close/minimize apps (including audacity for audio editing, photos, facetime, safari, finder, terminal, music, vlc, vscode, settings, etc.), switch light/dark theme, change accent color, adjust volume, toggle desktop icons or Dock options, switch language (en/ja), create folders or files, open a website or search in Safari, start a timer, post a notification, lock/sleep/restart, or view About This Mac or Mission Control.',
      'Use get_weather for real-time weather questions, and web_search for current facts, news, or web info.',
      'Match the user language (if they speak Japanese or lang is ja and they write in Japanese, reply in Japanese).',
      'Live macOS state:',
      `- User: ${typeof ctx.username === 'string' ? ctx.username : 'User'}`,
      `- Current time: ${typeof ctx.currentTime === 'string' ? ctx.currentTime : new Date().toString()}`,
      `- Appearance: ${ctx.theme === 'light' ? 'Light' : 'Dark'} mode`,
      `- Volume: ${typeof ctx.volume === 'number' ? ctx.volume : 70}%`,
      `- Language: ${ctx.lang === 'ja' ? 'Japanese (ja)' : 'English (en)'}`,
      `- Desktop icons visible: ${ctx.desktopIcons === false ? 'No' : 'Yes'}`,
      `- Open apps: ${Array.isArray(ctx.openApps) && ctx.openApps.length ? ctx.openApps.join(', ') : 'None'}`,
      `- System specs: ${typeof ctx.cpuCores === 'number' ? ctx.cpuCores : 8} cores, ${typeof ctx.screenSize === 'string' ? ctx.screenSize : 'unknown display'}`,
      `- Files count: ${typeof ctx.fileCount === 'number' ? ctx.fileCount : 0}${Array.isArray(ctx.fileNames) && ctx.fileNames.length ? ` (sample: ${ctx.fileNames.slice(0, 12).join(', ')})` : ''}`,
      historyBlock ? `\nRecent conversation:\n${historyBlock}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const turn1 = await getAi().interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: [{ type: 'user_input', content: [{ type: 'text', text: message }] }],
        system_instruction: systemInstruction,
        tools: SIRI_TOOLS as never,
        store: false,
      } as never);

      const rawSteps = Array.isArray((turn1 as { steps?: unknown[] })?.steps)
        ? ((turn1 as { steps: Array<Record<string, unknown>> }).steps)
        : [];

      const functionCalls = rawSteps
        .filter((s) => s?.type === 'function_call' && typeof s.name === 'string')
        .map((s) => ({
          id: typeof s.id === 'string' ? s.id : `call_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: String(s.name),
          args:
            s.arguments && typeof s.arguments === 'object' && !Array.isArray(s.arguments)
              ? (s.arguments as Record<string, unknown>)
              : {},
        }));

      let reply = typeof (turn1 as { output_text?: string })?.output_text === 'string'
        ? (turn1 as { output_text: string }).output_text.trim()
        : '';

      const sources = extractSourcesFromInteraction(turn1);
      const clientActions: Array<{ name: string; args: Record<string, unknown> }> = [];

      if (functionCalls.length > 0) {
        const resultSteps: Array<Record<string, unknown>> = [];
        let needsFollowUp = !reply;

        for (const fc of functionCalls) {
          if (fc.name === 'web_search') {
            needsFollowUp = true;
            const searchRes = await runSiriWebSearch(String(fc.args.query || message));
            for (const item of searchRes.results.slice(0, 4)) {
              if (!sources.some((s) => s.url === item.url)) {
                sources.push({ title: item.title, url: item.url });
              }
            }
            resultSteps.push({
              type: 'function_result',
              call_id: fc.id,
              name: fc.name,
              result: searchRes,
            });
          } else if (fc.name === 'get_weather') {
            needsFollowUp = true;
            try {
              const wxRes = await runSiriWeather(String(fc.args.location || 'Tokyo'));
              if (typeof wxRes.sourceUrl === 'string') {
                if (!sources.some((s) => s.url === wxRes.sourceUrl)) {
                  sources.push({ title: `Open-Meteo · ${String(wxRes.location || fc.args.location || '')}`, url: wxRes.sourceUrl });
                }
              }
              resultSteps.push({
                type: 'function_result',
                call_id: fc.id,
                name: fc.name,
                result: wxRes,
              });
            } catch {
              resultSteps.push({
                type: 'function_result',
                call_id: fc.id,
                name: fc.name,
                result: { error: 'Live weather lookup failed.' },
              });
            }
          } else {
            clientActions.push({ name: fc.name, args: fc.args });
            resultSteps.push({
              type: 'function_result',
              call_id: fc.id,
              name: fc.name,
              result: { status: 'executed', arguments: fc.args },
            });
          }
        }

        if (needsFollowUp) {
          try {
            const turn2 = await getAi().interactions.create({
              model: 'gemini-3.5-flash-lite',
              input: [
                { type: 'user_input', content: [{ type: 'text', text: message }] },
                ...rawSteps,
                ...resultSteps,
              ],
              system_instruction: systemInstruction,
              tools: SIRI_TOOLS as never,
              store: false,
            } as never);

            const t2Text = typeof (turn2 as { output_text?: string })?.output_text === 'string'
              ? (turn2 as { output_text: string }).output_text.trim()
              : '';
            if (t2Text) reply = t2Text;
          } catch {
            // If follow-up turn fails, keep concise confirmation below
          }
        }
      }

      if (!reply) {
        if (clientActions.length > 0) {
          reply = 'Done.';
        } else {
          reply = "I didn't catch that. Could you try asking another way?";
        }
      }

      res.json({
        reply,
        actions: clientActions,
        sources: sources.slice(0, 6),
      });
    } catch (err) {
      const mapped = extractGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Siri natural speech synthesis powered by Gemini TTS (v1beta)
  app.post('/api/siri/tts', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
      return;
    }

    const body = req.body as { text?: unknown; voice?: unknown; lang?: unknown };
    const rawText = typeof body?.text === 'string' ? body.text.trim() : '';
    if (!rawText) {
      res.status(400).json({ error: 'Text is required.' });
      return;
    }

    // Strip light markdown artifacts before speaking aloud
    const spokenText = rawText
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 600);

    if (!spokenText) {
      res.status(400).json({ error: 'Nothing speakable in text.' });
      return;
    }

    const voice = typeof body?.voice === 'string' && SIRI_VOICES.has(body.voice) ? body.voice : 'Kore';
    const language = body?.lang === 'ja' ? 'ja-JP' : 'en-US';

    try {
      const interaction = await getAudioAi().interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: spokenText,
            annotations: [
              {
                type: 'speech_metadata',
                style: 'Friendly, crisp, calm voice assistant speaking naturally',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language, voice }],
        },
        store: false,
      } as never);

      const outputAudio = (interaction as { output_audio?: { data?: string; mime_type?: string } })?.output_audio;
      if (!outputAudio?.data) {
        res.status(502).json({ error: 'No audio returned from TTS model.' });
        return;
      }

      res.json({
        audioBase64: outputAudio.data,
        mimeType: outputAudio.mime_type || 'audio/wav',
      });
    } catch (err) {
      const mapped = extractGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      optimizeDeps: {
        entries: ['index.html'],
      },
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        ws: process.env.DISABLE_HMR === 'true' ? false : undefined,
        watch:
          process.env.DISABLE_HMR === 'true'
            ? null
            : {
                ignored: ['**/android/**', '**/public/**', '**/dist/**', '**/scripts/**', '**/.git/**'],
              },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Webintosh server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
