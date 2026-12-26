import {
  AccentColor,
  AppDefinition,
  AppId,
  BookmarkItem,
  FileItem,
  NotificationItem,
  OSSettings,
  UserAccount,
  WallpaperId,
} from '../types/os';

export const ACCENT_COLORS: Record<AccentColor, { label: string; hex: string; hover: string }> = {
  blue: { label: 'Blue', hex: '#007aff', hover: '#0066d6' },
  purple: { label: 'Purple', hex: '#a550a7', hover: '#8f4191' },
  pink: { label: 'Pink', hex: '#f74f9e', hover: '#de3b88' },
  red: { label: 'Red', hex: '#ff5257', hover: '#e63c41' },
  orange: { label: 'Orange', hex: '#f7821b', hover: '#dc6e0c' },
  yellow: { label: 'Yellow', hex: '#ffc600', hover: '#e6b100' },
  green: { label: 'Green', hex: '#62ba46', hover: '#50a036' },
  graphite: { label: 'Graphite', hex: '#8c8c8c', hover: '#737373' },
};

export interface WallpaperOption {
  id: WallpaperId;
  name: string;
  nameJa: string;
  subtitle: string;
  css: string;
  lightText?: boolean;
}

export const WALLPAPERS: WallpaperOption[] = [
  {
    id: 'solid-black',
    name: 'Black (Default)',
    nameJa: 'ブラック（デフォルト）',
    subtitle: 'Pure Solid Black',
    css: '#000000',
    lightText: true,
  },
  {
    id: 'aurora-borealis',
    name: 'Aurora Night',
    nameJa: 'オーロラナイト',
    subtitle: 'Emerald & Violet Sky',
    css: 'radial-gradient(ellipse 80% 55% at 22% 28%, rgba(16,185,129,0.52) 0%, transparent 60%), radial-gradient(ellipse 75% 50% at 78% 22%, rgba(99,102,241,0.45) 0%, transparent 62%), radial-gradient(ellipse 65% 45% at 52% 60%, rgba(6,182,212,0.28) 0%, transparent 65%), linear-gradient(180deg, #030712 0%, #071422 52%, #020617 100%)',
    lightText: true,
  },
  {
    id: 'crimson-sunset',
    name: 'Sunset Ember',
    nameJa: 'サンセットエンバー',
    subtitle: 'Warm Coral & Twilight Plum',
    css: 'radial-gradient(circle at 72% 28%, rgba(251,146,60,0.55) 0%, transparent 45%), radial-gradient(ellipse 90% 60% at 20% 80%, rgba(190,24,93,0.48) 0%, transparent 58%), linear-gradient(160deg, #1b0a24 0%, #581c45 46%, #b45309 100%)',
    lightText: true,
  },
  {
    id: 'midnight-ocean',
    name: 'Midnight Ocean',
    nameJa: 'ミッドナイトオーシャン',
    subtitle: 'Deep Sapphire Horizon',
    css: 'radial-gradient(ellipse 70% 30% at 50% 48%, rgba(125,211,252,0.34) 0%, transparent 70%), linear-gradient(180deg, #020617 0%, #0c2340 46%, #083344 52%, #04101d 100%)',
    lightText: true,
  },
  {
    id: 'forest-mist',
    name: 'Pine Mist',
    nameJa: 'パインミスト',
    subtitle: 'Atmospheric Evergreen',
    css: 'radial-gradient(ellipse 85% 50% at 50% 20%, rgba(167,243,208,0.2) 0%, transparent 65%), linear-gradient(180deg, #0b1915 0%, #163329 48%, #0d221c 75%, #050d0a 100%)',
    lightText: true,
  },
  {
    id: 'obsidian-grid',
    name: 'Carbon Grid',
    nameJa: 'カーボングリッド',
    subtitle: 'Minimal Dark Geometry',
    css: 'linear-gradient(rgba(255,255,255,0.045) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.045) 1px, transparent 1px), radial-gradient(circle at 50% 50%, #1f2430 0%, #0b0d12 100%)',
    lightText: true,
  },
  {
    id: 'frost-studio',
    name: 'Frost Minimal',
    nameJa: 'フロストミニマル',
    subtitle: 'Soft Daylight Gradient',
    css: 'radial-gradient(circle at 18% 22%, #e0f2fe 0%, transparent 48%), radial-gradient(circle at 82% 76%, #ede9fe 0%, transparent 50%), linear-gradient(135deg, #f8fafc 0%, #cbd5e1 100%)',
    lightText: false,
  },
];

// Focused 5-app Catalina desktop matching user request
export const APPS: AppDefinition[] = [
  {
    id: 'finder',
    name: 'Finder',
    defaultSize: { width: 880, height: 520 },
    minSize: { width: 540, height: 340 },
    showInDock: true,
    category: 'System',
  },
  {
    id: 'launchpad',
    name: 'Launchpad',
    defaultSize: { width: 0, height: 0 },
    minSize: { width: 0, height: 0 },
    showInDock: true,
    category: 'System',
  },
  {
    id: 'safari',
    name: 'Safari',
    defaultSize: { width: 960, height: 600 },
    minSize: { width: 540, height: 360 },
    showInDock: true,
    category: 'Internet',
  },
  {
    id: 'terminal',
    name: 'Terminal',
    defaultSize: { width: 700, height: 440 },
    minSize: { width: 440, height: 260 },
    showInDock: true,
    category: 'Utilities',
  },
  {
    id: 'monitor',
    name: 'System Monitor',
    defaultSize: { width: 880, height: 560 },
    minSize: { width: 620, height: 420 },
    showInDock: true,
    category: 'Utilities',
  },
  {
    id: 'vscode',
    name: 'Visual Studio Code',
    defaultSize: { width: 1080, height: 660 },
    minSize: { width: 680, height: 440 },
    showInDock: true,
    category: 'Utilities',
  },
  {
    id: 'devtools',
    name: 'DevTools',
    defaultSize: { width: 980, height: 590 },
    minSize: { width: 640, height: 400 },
    showInDock: true,
    category: 'Utilities',
  },
  {
    id: 'word',
    name: 'Microsoft Word',
    defaultSize: { width: 980, height: 640 },
    minSize: { width: 680, height: 440 },
    showInDock: true,
    overlayTitleBar: true,
    category: 'System',
  },
  {
    id: 'excel',
    name: 'Microsoft Excel',
    defaultSize: { width: 1020, height: 620 },
    minSize: { width: 680, height: 420 },
    showInDock: true,
    overlayTitleBar: true,
    category: 'System',
  },
  {
    id: 'powerpoint',
    name: 'Microsoft PowerPoint',
    defaultSize: { width: 1020, height: 630 },
    minSize: { width: 700, height: 440 },
    showInDock: true,
    overlayTitleBar: true,
    category: 'System',
  },
  {
    id: 'gimp',
    name: 'GIMP',
    defaultSize: { width: 1180, height: 700 },
    minSize: { width: 780, height: 480 },
    showInDock: true,
    category: 'Utilities',
  },
  {
    id: 'photoshop',
    name: 'Adobe Photoshop',
    defaultSize: { width: 1180, height: 720 },
    minSize: { width: 780, height: 500 },
    showInDock: true,
    category: 'Utilities',
  },
  {
    id: 'acrobat',
    name: 'Adobe Reader XI',
    defaultSize: { width: 1120, height: 700 },
    minSize: { width: 740, height: 460 },
    showInDock: true,
    category: 'Utilities',
  },
  {
    id: 'vlc',
    name: 'VLC',
    defaultSize: { width: 880, height: 560 },
    minSize: { width: 520, height: 340 },
    showInDock: true,
    category: 'Utilities',
  },
  {
    id: 'music',
    name: 'Music',
    defaultSize: { width: 980, height: 610 },
    minSize: { width: 680, height: 440 },
    showInDock: true,
    category: 'System',
  },
  {
    id: 'facetime',
    name: 'FaceTime',
    defaultSize: { width: 980, height: 620 },
    minSize: { width: 680, height: 460 },
    showInDock: true,
    overlayTitleBar: true,
    category: 'Internet',
  },
  {
    id: 'photos',
    name: 'Photos',
    defaultSize: { width: 1040, height: 670 },
    minSize: { width: 700, height: 460 },
    showInDock: true,
    overlayTitleBar: true,
    category: 'System',
  },
  {
    id: 'audacity',
    name: 'Audacity',
    defaultSize: { width: 1020, height: 620 },
    minSize: { width: 680, height: 440 },
    showInDock: true,
    category: 'Utilities',
  },
  {
    id: 'kubeezcut',
    name: 'KubeezCut',
    defaultSize: { width: 1180, height: 700 },
    minSize: { width: 640, height: 460 },
    showInDock: true,
    category: 'Utilities',
  },
  {
    id: 'settings',
    name: 'System Preferences',
    defaultSize: { width: 720, height: 556 },
    minSize: { width: 640, height: 470 },
    showInDock: true,
    category: 'System',
  },
];

export const DEFAULT_USER_AVATAR_COLORS = [
  '#007aff',
  '#5856d6',
  '#af52de',
  '#ff2d55',
  '#ff9500',
  '#34c759',
  '#00c7be',
  '#8e8e93',
];

export const DEFAULT_USERS: UserAccount[] = [
  {
    id: 'user-default',
    fullName: 'macworld',
    username: 'macworld',
    password: '',
    isAdmin: true,
    avatarColor: '#007aff',
    avatarStyle: 'sanddollar',
  },
];

/** Hard rule: Dock cannot hold more than the current 20 apps. */
export const MAX_DOCK_APPS = 20;

export const DEFAULT_DOCK_APPS: AppId[] = APPS.filter((a) => a.showInDock)
  .map((a) => a.id)
  .slice(0, MAX_DOCK_APPS);

export const DEFAULT_SETTINGS: OSSettings = {
  theme: 'dark',
  accent: 'blue',
  wallpaper: 'solid-black',
  showDesktopCredit: true,
  dockSize: 48,
  dockMagnification: true,
  dockMagnificationSize: 1.48,
  dockAutoHide: false,
  dockStyle: 'docked',
  volume: 65,
  showDesktopIcons: false,
  username: 'macworld',
  loginPassword: '',
  setupComplete: false,
  country: 'United States',
  language: 'English (U.S.)',
  users: DEFAULT_USERS,
  activeUserId: 'user-default',
  autoLogin: true,
  dockApps: DEFAULT_DOCK_APPS,
};

export const INITIAL_BOOKMARKS: BookmarkItem[] = [
  { id: 'bm-1', label: 'Webintosh', url: 'apple://catalina', color: '#007aff' },
  { id: 'bm-2', label: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Santa_Catalina_Island_(California)', color: '#374151' },
  { id: 'bm-3', label: 'Weather', url: 'web://weather', color: '#f59e0b' },
  { id: 'bm-4', label: 'MDN Docs', url: 'web://mdn', color: '#0f172a' },
  { id: 'bm-5', label: 'Example', url: 'https://example.com', color: '#0ea5e9' },
];

export const INITIAL_FILES: FileItem[] = [
  {
    id: 'f-doc-welcome',
    name: 'Welcome to Webintosh.txt',
    parentId: 'documents',
    kind: 'text',
    size: '1 KB',
    sizeBytes: 642,
    modified: 'Today, 12:10 PM',
    content: `Welcome to Webintosh 10.15 (Build 19A583)

Your focused desktop includes five real working tools:
• Finder — Create, edit, rename, duplicate, upload, download, and delete files.
• Launchpad — Quick app launcher grid with instant search.
• Safari — Multi-tab browser with real history, bookmarks, live Wikipedia lookup, and web loading.
• Terminal — Interactive zsh-style shell synced live with Finder (try ls, cd, mkdir, touch, echo > file, cat, grep, find, tree, top, neofetch).
• System Monitor — Real-time CPU, Memory, Energy, Disk, and Network monitor with live graphs and process Force Quit.

Shortcuts:
• ⌘+Space / Ctrl+Space — Spotlight Search
• ⌘+W / Ctrl+W — Close active window
• Tab in Terminal — Autocomplete commands and file names`,
  },
  {
    id: 'f-doc-notes',
    name: 'Commands Cheat Sheet.md',
    parentId: 'documents',
    kind: 'code',
    size: '1 KB',
    sizeBytes: 498,
    modified: 'Today, 11:55 AM',
    content: `# Terminal Commands

## Files & Folders
ls -la
cd Documents
mkdir Demo
touch notes.txt
echo "Hello Webintosh" > notes.txt
cat notes.txt
cp notes.txt backup.txt
mv backup.txt archive.txt
rm archive.txt
tree
find .txt

## System
top
ps
df
uname -a
uptime
neofetch
open safari
open monitor`,
  },
  {
    id: 'f-doc-folder-projects',
    name: 'Projects',
    parentId: 'documents',
    kind: 'folder',
    size: '--',
    modified: 'Dec 15, 2026',
  },
  {
    id: 'f-proj-readme',
    name: 'README.md',
    parentId: 'f-doc-folder-projects',
    kind: 'code',
    size: '1 KB',
    sizeBytes: 215,
    modified: 'Dec 15, 2026',
    content: `# Projects

Files you create, edit, or upload in Finder immediately show up here in Terminal, and vice versa.
Try running:
  cd Documents/Projects
  cat README.md`,
  },
  {
    id: 'f-proj-app',
    name: 'index.html',
    parentId: 'f-doc-folder-projects',
    kind: 'code',
    size: '1 KB',
    sizeBytes: 380,
    modified: 'Today, 12:15 PM',
    content: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Catalina Web App</title>
    <link rel="stylesheet" href="style.css" />
  </head>
  <body>
    <main class="card">
      <h1>Hello from VS Code</h1>
      <p>Edit HTML, CSS, or JS and watch the live preview update instantly.</p>
      <button id="btn">Clicked 0 times</button>
    </main>
    <script src="app.js"></script>
  </body>
</html>`,
  },
  {
    id: 'f-proj-css',
    name: 'style.css',
    parentId: 'f-doc-folder-projects',
    kind: 'code',
    size: '1 KB',
    sizeBytes: 390,
    modified: 'Today, 12:15 PM',
    content: `body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: #0d1117;
  color: #f0f6fc;
  font-family: -apple-system, BlinkMacSystemFont, sans-serif;
}

.card {
  padding: 28px 34px;
  border-radius: 14px;
  background: #161b22;
  border: 1px solid #30363d;
  text-align: center;
}

button {
  margin-top: 12px;
  padding: 10px 18px;
  border: none;
  border-radius: 8px;
  background: #007aff;
  color: white;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}`,
  },
  {
    id: 'f-proj-js',
    name: 'app.js',
    parentId: 'f-doc-folder-projects',
    kind: 'code',
    size: '1 KB',
    sizeBytes: 320,
    modified: 'Today, 12:15 PM',
    content: `// Try clicking Run (▶) in VS Code or Preview on index.html!
const greeting = "Running live JavaScript on Webintosh";
console.log(greeting);

const btn = typeof document !== "undefined" ? document.getElementById("btn") : null;
let count = 0;

if (btn) {
  btn.addEventListener("click", () => {
    count += 1;
    btn.textContent = \`Clicked \${count} time\${count === 1 ? "" : "s"}\`;
  });
}

// Sample computation
const sum = [10, 20, 30, 40].reduce((a, b) => a + b, 0);
console.log("Sum:", sum);`,
  },
  {
    id: 'f-proj-json',
    name: 'package.json',
    parentId: 'f-doc-folder-projects',
    kind: 'code',
    size: '1 KB',
    sizeBytes: 185,
    modified: 'Today, 12:15 PM',
    content: `{
  "name": "catalina-demo",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "dev": "vite",
    "build": "vite build"
  }
}`,
  },
  {
    id: 'f-dl-2',
    name: 'Release_Notes_10.15.txt',
    parentId: 'downloads',
    kind: 'text',
    size: '2 KB',
    sizeBytes: 342,
    modified: 'Yesterday, 4:15 PM',
    content: `Webintosh 10.15 (19A583)

• Real virtual file system shared between Finder and Terminal.
• Multi-tab Safari with live search and bookmark management.
• Live System Monitor (Activity Monitor) reading real browser/device hardware info.`,
  },
  {
    id: 'f-desk-1',
    name: 'Desktop Readme.txt',
    parentId: 'desktop',
    kind: 'text',
    size: '1 KB',
    sizeBytes: 152,
    modified: 'Today, 12:30 PM',
    content: `Right-click anywhere on the Desktop to toggle Desktop Icons, create a New Folder, open apps, or switch Dark Mode.`,
  },
];

export const INITIAL_NOTIFICATIONS: NotificationItem[] = [
  {
    id: 'nt-1',
    app: 'Finder',
    title: 'File System Synced',
    body: 'Finder and Terminal share live persistent storage.',
    time: 'Just now',
  },
  {
    id: 'nt-2',
    app: 'System Monitor',
    title: 'Diagnostics Ready',
    body: 'Open System Monitor to inspect CPU, Memory, Disk, and Network.',
    time: '1m ago',
  },
];
