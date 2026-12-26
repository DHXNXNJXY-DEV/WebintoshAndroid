import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Columns,
  Download,
  Eye,
  FileCode,
  FilePlus,
  Files,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Globe,
  Play,
  Puzzle,
  RotateCw,
  Save,
  Search,
  Settings,
  Terminal as TerminalIcon,
  Trash2,
  X,
} from 'lucide-react';
import { FileItem, FinderOpenRequest, WindowUnsavedState } from '../../types/os';
import { buildHtmlPreviewDocument } from '../../utils/livePreview';
import {
  AndroidFsEntry,
  AndroidFsRoots,
  getAndroidFileBridge,
} from '../../utils/androidBridge';

interface VSCodeAppProps {
  files: FileItem[];
  openFileId?: string;
  openFileSeq?: number;
  onCreateFolder: (parentId: string, name: string) => void;
  onCreateFile: (parentId: string, name: string, content?: string) => void;
  onUpdateFile: (fileId: string, patch: Partial<FileItem>) => void;
  onMoveToTrash: (fileId: string) => void;
  onLiveDraftsChange?: (drafts: Record<string, string>) => void;
  onOpenInSafari?: (fileId: string) => void;
  onOpenFinderDialog?: (req: FinderOpenRequest) => void;
  onPrepareFile?: (file: FileItem) => FileItem;
  onImportComputerFiles?: (files: File[]) => void;
  onUnsavedStateChange?: (state: WindowUnsavedState) => void;
}

type ActivityTab = 'explorer' | 'search' | 'git' | 'run' | 'extensions';
type BottomTab = 'terminal' | 'output' | 'problems';
type EditorThemeId = 'dark-plus' | 'monokai' | 'github-dark' | 'light-plus';

interface ThemePalette {
  name: string;
  bg: string;
  sidebar: string;
  activity: string;
  tabBar: string;
  text: string;
  lineNum: string;
  kw: string;
  str: string;
  num: string;
  com: string;
  fn: string;
  tag: string;
}

const THEMES: Record<EditorThemeId, ThemePalette> = {
  'dark-plus': {
    name: 'Dark+ (Default)',
    bg: '#1e1e1e',
    sidebar: '#252526',
    activity: '#333333',
    tabBar: '#2d2d2d',
    text: '#d4d4d4',
    lineNum: '#858585',
    kw: '#569cd6',
    str: '#ce9178',
    num: '#b5cea8',
    com: '#6a9955',
    fn: '#dcdcaa',
    tag: '#4ec9b0',
  },
  monokai: {
    name: 'Monokai',
    bg: '#272822',
    sidebar: '#21221d',
    activity: '#1c1d18',
    tabBar: '#1e1f1c',
    text: '#f8f8f2',
    lineNum: '#90908a',
    kw: '#f92672',
    str: '#e6db74',
    num: '#ae81ff',
    com: '#75715e',
    fn: '#a6e22e',
    tag: '#66d9ef',
  },
  'github-dark': {
    name: 'GitHub Dark',
    bg: '#0d1117',
    sidebar: '#161b22',
    activity: '#010409',
    tabBar: '#161b22',
    text: '#c9d1d9',
    lineNum: '#6e7681',
    kw: '#ff7b72',
    str: '#a5d6ff',
    num: '#79c0ff',
    com: '#8b949e',
    fn: '#d2a8ff',
    tag: '#7ee787',
  },
  'light-plus': {
    name: 'Light+',
    bg: '#ffffff',
    sidebar: '#f3f3f3',
    activity: '#2c2c2c',
    tabBar: '#ececec',
    text: '#1f2328',
    lineNum: '#6e7781',
    kw: '#0000ff',
    str: '#a31515',
    num: '#098658',
    com: '#008000',
    fn: '#795e26',
    tag: '#267f99',
  },
};

function detectLang(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'html' || ext === 'htm') return 'HTML';
  if (ext === 'css') return 'CSS';
  if (ext === 'js' || ext === 'mjs') return 'JavaScript';
  if (ext === 'ts' || ext === 'tsx') return 'TypeScript';
  if (ext === 'json') return 'JSON';
  if (ext === 'md') return 'Markdown';
  if (ext === 'py') return 'Python';
  if (ext === 'sh') return 'Shell';
  return 'Plain Text';
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function highlightCode(code: string, lang: string, theme: ThemePalette): string {
  const src = escapeHtml(code);
  if (lang === 'Plain Text') return src;

  // Single-pass tokenizer regex so we never corrupt inserted HTML tags
  const pattern =
    lang === 'HTML'
      ? /(&lt;!--[\s\S]*?--&gt;)|(&quot;.*?&quot;|".*?"|'.*?')|(&lt;\/?[a-zA-Z0-9-]+)|(\b[a-zA-Z-]+(?==))/g
      : /((?:\/\/|#)[^\n]*|\/\*[\s\S]*?\*\/)|(`[\s\S]*?`|"(?:\\.|[^"])*"|'(?:\\.|[^'])*')|(\b(?:const|let|var|function|return|if|else|for|while|import|export|from|default|new|class|extends|async|await|try|catch|true|false|null|undefined|typeof|interface|type|def|print|in|and|or|not)\b)|(\b\d+(?:\.\d+)?\b)|(\b[a-zA-Z_]\w*(?=\s*\())/g;

  return src.replace(pattern, (match, g1, g2, g3, g4, g5) => {
    if (lang === 'HTML') {
      if (g1) return `<span style="color:${theme.com}">${match}</span>`;
      if (g2) return `<span style="color:${theme.str}">${match}</span>`;
      if (g3) return `<span style="color:${theme.kw}">${match}</span>`;
      if (g4) return `<span style="color:${theme.tag}">${match}</span>`;
      return match;
    }
    if (g1) return `<span style="color:${theme.com}">${match}</span>`;
    if (g2) return `<span style="color:${theme.str}">${match}</span>`;
    if (g3) return `<span style="color:${theme.kw}">${match}</span>`;
    if (g4) return `<span style="color:${theme.num}">${match}</span>`;
    if (g5) return `<span style="color:${theme.fn}">${match}</span>`;
    return match;
  });
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

export const VSCodeApp: React.FC<VSCodeAppProps> = ({
  files,
  openFileId,
  openFileSeq,
  onCreateFolder,
  onCreateFile,
  onUpdateFile,
  onMoveToTrash,
  onLiveDraftsChange,
  onOpenInSafari,
  onOpenFinderDialog,
  onPrepareFile,
  onImportComputerFiles,
  onUnsavedStateChange,
}) => {
  const androidFb = useMemo(() => getAndroidFileBridge(), []);
  const [androidHasAccess, setAndroidHasAccess] = useState<boolean>(() =>
    androidFb ? androidFb.hasStorageAccess() : false
  );
  const [androidRefreshTick, setAndroidRefreshTick] = useState(0);

  useEffect(() => {
    if (!androidFb) return;
    const prev = window.__onAndroidStoragePermissionChanged;
    window.__onAndroidStoragePermissionChanged = () => {
      prev?.();
      setAndroidHasAccess(androidFb.hasStorageAccess());
      setAndroidRefreshTick((v) => v + 1);
    };
    return () => {
      window.__onAndroidStoragePermissionChanged = prev;
    };
  }, [androidFb]);

  const androidRoots = useMemo<AndroidFsRoots | null>(() => {
    if (!androidFb) return null;
    try {
      const parsed = JSON.parse(androidFb.getRootsJson()) as AndroidFsRoots;
      return parsed && parsed.storageRoot ? parsed : null;
    } catch {
      return null;
    }
  }, [androidFb, androidHasAccess, androidRefreshTick]);

  const [activity, setActivity] = useState<ActivityTab>('explorer');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    documents: true,
    'f-doc-folder-projects': true,
    desktop: false,
    downloads: false,
    'android-docs': true,
    'android-dl': false,
    'android-storage': false,
  });

  // Editor state
  const [openTabs, setOpenTabs] = useState<string[]>(() => {
    const starter = ['f-proj-app', 'f-proj-css', 'f-proj-js'].filter((id) => files.some((f) => f.id === id));
    return starter.length ? starter : files.filter((f) => f.kind !== 'folder' && f.kind !== 'image').slice(0, 1).map((f) => f.id);
  });
  const [activeFileId, setActiveFileId] = useState<string | null>(() => openTabs[0] || null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [cursorPos, setCursorPos] = useState({ ln: 1, col: 1 });
  const [wordWrap, setWordWrap] = useState(false);
  const [showMinimap, setShowMinimap] = useState(true);
  const [fontSize, setFontSize] = useState(13);
  const [themeId, setThemeId] = useState<EditorThemeId>('dark-plus');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewReloadKey, setPreviewReloadKey] = useState(0);

  // Bottom panel state
  const [panelOpen, setPanelOpen] = useState(true);
  const [bottomTab, setBottomTab] = useState<BottomTab>('output');
  const [outputLines, setOutputLines] = useState<{ text: string; kind: 'log' | 'err' | 'info' }[]>([
    { text: 'VS Code Workbench ready. Open a .js file and click Run (▶), or Preview on index.html.', kind: 'info' },
  ]);
  const [termInput, setTermInput] = useState('');
  const [termLines, setTermLines] = useState<string[]>(['~/Documents/Projects % # Type help or node app.js']);

  // Search
  const [searchQ, setSearchQ] = useState('');
  const [caseSens, setCaseSens] = useState(false);

  // Source Control (Git)
  const [baseline, setBaseline] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    files.forEach((f) => {
      if (f.kind !== 'folder' && f.kind !== 'image') map[f.id] = f.content || '';
    });
    return map;
  });
  const [stagedIds, setStagedIds] = useState<string[]>([]);
  const [commitMsg, setCommitMsg] = useState('');
  const [commits, setCommits] = useState<{ hash: string; msg: string; count: number; time: string }[]>([
    { hash: 'a1c9e4f', msg: 'Initial Webintosh project setup', count: 4, time: 'Today' },
  ]);

  // Quick Open / Command Palette / Inline create
  const [paletteMode, setPaletteMode] = useState<'none' | 'files' | 'commands'>('none');
  const [paletteQ, setPaletteQ] = useState('');
  const [creating, setCreating] = useState<{ parentId: string; type: 'file' | 'folder' } | null>(null);
  const [createName, setCreateName] = useState('');

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const theme = THEMES[themeId];
  const activeFile = useMemo(
    () => files.find((f) => f.id === activeFileId && f.parentId !== 'trash') || null,
    [files, activeFileId]
  );

  const getContent = (f: FileItem) => {
    if (drafts[f.id] !== undefined) return drafts[f.id];
    if (f.content !== undefined) return f.content;
    return `// Binary / non-text file: ${f.name}\n// Size: ${f.size}\n// Type: ${f.mimeType || f.kind}\n// Tip: Use Finder to download or inspect this file.`;
  };
  const isDirty = (id: string) => {
    const f = files.find((x) => x.id === id);
    if (!f || drafts[id] === undefined) return false;
    return drafts[id] !== (f.content || '');
  };

  const activeContent = activeFile ? getContent(activeFile) : '';
  const activeLang = activeFile ? detectLang(activeFile.name) : 'Plain Text';
  const highlightedHtml = useMemo(
    () => highlightCode(activeContent, activeLang, theme),
    [activeContent, activeLang, theme]
  );
  const lineCount = Math.max(1, activeContent.split('\n').length);

  // Real diagnostics / Problems checker
  const problems = useMemo(() => {
    const list: { fileId: string; fileName: string; msg: string }[] = [];
    files
      .filter((f) => f.parentId !== 'trash' && f.kind !== 'folder' && f.kind !== 'image')
      .forEach((f) => {
        const text = getContent(f);
        if (f.name.endsWith('.json')) {
          try {
            JSON.parse(text);
          } catch (err) {
            list.push({ fileId: f.id, fileName: f.name, msg: (err as Error).message });
          }
        } else if (f.name.endsWith('.js')) {
          try {
            // Syntax-only parse check without executing
            new Function(text);
          } catch (err) {
            list.push({ fileId: f.id, fileName: f.name, msg: (err as Error).message });
          }
        }
      });
    return list;
  }, [files, drafts]);

  // Real Git changed files
  const gitChanges = useMemo(() => {
    return files.filter((f) => {
      if (f.parentId === 'trash' || f.kind === 'folder' || f.kind === 'image') return false;
      const cur = getContent(f);
      return baseline[f.id] === undefined || baseline[f.id] !== cur;
    });
  }, [files, drafts, baseline]);

  // Search hits across all files
  const searchHits = useMemo(() => {
    const q = searchQ;
    if (!q.trim()) return [];
    const needle = caseSens ? q : q.toLowerCase();
    const hits: { file: FileItem; line: number; text: string }[] = [];
    files
      .filter((f) => f.parentId !== 'trash' && f.kind !== 'folder' && f.kind !== 'image')
      .forEach((f) => {
        getContent(f)
          .split('\n')
          .forEach((lineText, idx) => {
            const hay = caseSens ? lineText : lineText.toLowerCase();
            if (hay.includes(needle)) {
              hits.push({ file: f, line: idx + 1, text: lineText.trim().slice(0, 80) });
            }
          });
      });
    return hits.slice(0, 50);
  }, [files, drafts, searchQ, caseSens]);

  // Sync unsaved editor drafts upward so Safari Live Preview updates in real time
  useEffect(() => {
    onLiveDraftsChange?.(drafts);
  }, [drafts, onLiveDraftsChange]);

  const previewTargetHtml = useMemo(() => {
    const isHtml = (f: FileItem) => /\.html?$/i.test(f.name);
    if (activeFile && isHtml(activeFile)) return activeFile;
    const parentId = activeFile?.parentId || 'f-doc-folder-projects';
    const siblings = files.filter((f) => f.parentId === parentId && f.parentId !== 'trash');
    return (
      siblings.find((f) => f.name.toLowerCase() === 'index.html') ||
      siblings.find((f) => isHtml(f)) ||
      files.find((f) => f.parentId !== 'trash' && f.name.toLowerCase() === 'index.html') ||
      files.find((f) => f.parentId !== 'trash' && isHtml(f)) ||
      null
    );
  }, [activeFile, files]);

  // Live HTML preview combining CSS, JS, and local media across folder & subfolders
  const previewSrcDoc = useMemo(
    () => buildHtmlPreviewDocument(previewTargetHtml, files, drafts),
    [previewTargetHtml, files, drafts]
  );

  const openFileInEditor = (fileId: string) => {
    const target = files.find((f) => f.id === fileId);
    if (!target || target.kind === 'folder' || target.kind === 'image') return;
    setOpenTabs((prev) => (prev.includes(fileId) ? prev : [...prev, fileId]));
    setActiveFileId(fileId);
  };

  const lastOpenReqRef = useRef<string | null>(null);
  useEffect(() => {
    if (!openFileId) return;
    const reqKey = `${openFileId}:${openFileSeq ?? 0}`;
    if (lastOpenReqRef.current === reqKey) return;
    const target = files.find((f) => f.id === openFileId);
    if (!target || target.kind === 'folder' || target.kind === 'image') return;
    lastOpenReqRef.current = reqKey;
    setOpenTabs((prev) => (prev.includes(openFileId) ? prev : [...prev, openFileId]));
    setActiveFileId(openFileId);
    if (target.parentId) {
      setExpanded((prev) => ({ ...prev, [target.parentId]: true }));
    }
    setActivity('explorer');
  }, [openFileId, openFileSeq, files]);

  const saveFile = (fileId: string) => {
    const target = files.find((f) => f.id === fileId);
    if (!target || drafts[fileId] === undefined) return;
    const text = drafts[fileId];
    const bytes = new Blob([text]).size;
    onUpdateFile(fileId, {
      content: text,
      sizeBytes: bytes,
      size: formatBytes(bytes),
      modified: 'Just now',
    });
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[fileId];
      return next;
    });
  };

  const saveAll = () => {
    Object.keys(drafts).forEach((id) => saveFile(id));
  };

  const saveAllRef = useRef(saveAll);
  saveAllRef.current = saveAll;

  useEffect(() => {
    const dirtyIds = Object.keys(drafts).filter((id) => isDirty(id));
    if (!dirtyIds.length) {
      onUnsavedStateChange?.({ dirty: false });
      return;
    }
    const firstFile = files.find((f) => f.id === dirtyIds[0]);
    const docName =
      dirtyIds.length === 1
        ? firstFile?.name
        : `${firstFile?.name || 'file'} (+${dirtyIds.length - 1})`;
    onUnsavedStateChange?.({
      dirty: true,
      docName,
      onSave: () => saveAllRef.current(),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drafts, files, onUnsavedStateChange]);

  const runJS = (targetFile?: FileItem | null) => {
    const file = targetFile || activeFile;
    if (!file) return;
    setPanelOpen(true);
    setBottomTab('output');
    if (file.name.endsWith('.html')) {
      setPreviewOpen(true);
      setOutputLines((prev) => [...prev, { text: `▶ Live Preview opened for ${file.name}`, kind: 'info' }]);
      return;
    }
    const code = getContent(file);
    const logs: { text: string; kind: 'log' | 'err' | 'info' }[] = [
      { text: `▶ Running ${file.name}…`, kind: 'info' },
    ];
    const started = performance.now();
    const fakeConsole = {
      log: (...args: unknown[]) => logs.push({ text: args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' '), kind: 'log' }),
      warn: (...args: unknown[]) => logs.push({ text: '[warn] ' + args.map(String).join(' '), kind: 'log' }),
      error: (...args: unknown[]) => logs.push({ text: '[error] ' + args.map(String).join(' '), kind: 'err' }),
    };
    try {
      const fn = new Function('console', code);
      const ret = fn(fakeConsole);
      if (ret !== undefined) logs.push({ text: `← ${String(ret)}`, kind: 'info' });
      logs.push({ text: `✓ Done in ${(performance.now() - started).toFixed(2)} ms`, kind: 'info' });
    } catch (err) {
      logs.push({ text: String(err), kind: 'err' });
    }
    setOutputLines((prev) => [...prev, ...logs]);
  };

  const runIntegratedCmd = (raw: string) => {
    const cmdLine = raw.trim();
    const next = [...termLines, `~/Documents/Projects % ${cmdLine}`];
    if (!cmdLine) {
      setTermLines(next);
      return;
    }
    const [cmd, ...args] = cmdLine.split(/\s+/);
    const arg = args.join(' ');
    if (cmd === 'clear') {
      setTermLines([]);
      return;
    } else if (cmd === 'help') {
      next.push('Commands: ls, cat <file>, node <file.js>, touch <file>, mkdir <dir>, clear');
    } else if (cmd === 'ls') {
      const list = files.filter((f) => f.parentId === 'f-doc-folder-projects');
      next.push(list.map((f) => f.name).join('   '));
    } else if (cmd === 'cat') {
      const f = files.find((x) => x.name.toLowerCase() === arg.toLowerCase() && x.parentId !== 'trash');
      if (f) next.push(...getContent(f).split('\n'));
      else next.push(`cat: ${arg}: No such file`);
    } else if (cmd === 'node') {
      const f = files.find((x) => x.name.toLowerCase() === arg.toLowerCase() && x.parentId !== 'trash');
      if (!f) next.push(`Cannot find module '${arg}'`);
      else {
        const out: string[] = [];
        const c = { log: (...a: unknown[]) => out.push(a.map(String).join(' ')), error: (...a: unknown[]) => out.push(a.map(String).join(' ')) };
        try {
          new Function('console', getContent(f))(c);
          next.push(...out);
        } catch (err) {
          next.push(String(err));
        }
      }
    } else if (cmd === 'touch' && arg) {
      onCreateFile('f-doc-folder-projects', arg, '');
      next.push(`Created ${arg}`);
    } else if (cmd === 'mkdir' && arg) {
      onCreateFolder('f-doc-folder-projects', arg);
      next.push(`Created folder ${arg}`);
    } else {
      next.push(`zsh: command not found: ${cmd}`);
    }
    setTermLines(next);
  };

  // Sync scroll between textarea, highlight overlay, and line gutter
  const syncScroll = () => {
    if (!textareaRef.current) return;
    if (preRef.current) {
      preRef.current.scrollTop = textareaRef.current.scrollTop;
      preRef.current.scrollLeft = textareaRef.current.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  const requestOpenVSCodeFile = () => {
    if (!onOpenFinderDialog) {
      setPaletteQ('');
      setPaletteMode('files');
      return;
    }
    onOpenFinderDialog({
      title: 'Open File',
      initialFolder: 'f-doc-folder-projects',
      allowAllFilesDefault: true,
      multiple: true,
      fileFilter: (f) => f.kind !== 'folder',
      onSelectFinderFile: (f) => {
        openFileInEditor(f.id);
      },
      onSelectComputerFiles: (picked) => {
        if (!picked.length) return;
        if (onImportComputerFiles) {
          onImportComputerFiles(picked);
        } else {
          const first = picked[0];
          const reader = new FileReader();
          reader.onload = () => onCreateFile('f-doc-folder-projects', first.name, String(reader.result || ''));
          reader.readAsText(first);
        }
      },
    });
  };

  // Global VS Code keyboard shortcuts when focused inside editor container
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (activeFileId) saveFile(activeFileId);
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'o') {
      e.preventDefault();
      requestOpenVSCodeFile();
    } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'p') {
      e.preventDefault();
      setPaletteQ('');
      setPaletteMode('commands');
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p') {
      e.preventDefault();
      setPaletteQ('');
      setPaletteMode('files');
    } else if ((e.metaKey || e.ctrlKey) && e.key === '`') {
      e.preventDefault();
      setPanelOpen((v) => !v);
    }
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!activeFile) return;
    const el = e.currentTarget;
    if (e.key === 'Tab') {
      e.preventDefault();
      const s = el.selectionStart;
      const en = el.selectionEnd;
      const val = getContent(activeFile);
      const next = val.slice(0, s) + '  ' + val.slice(en);
      setDrafts((p) => ({ ...p, [activeFile.id]: next }));
      window.setTimeout(() => {
        el.selectionStart = el.selectionEnd = s + 2;
      }, 0);
    }
  };

  const updateCursor = (el: HTMLTextAreaElement) => {
    const upto = el.value.slice(0, el.selectionStart);
    const lines = upto.split('\n');
    setCursorPos({ ln: lines.length, col: lines[lines.length - 1].length + 1 });
  };

  const commitInlineCreate = () => {
    if (creating && createName.trim()) {
      if (creating.type === 'folder') onCreateFolder(creating.parentId, createName.trim());
      else onCreateFile(creating.parentId, createName.trim(), '');
    }
    setCreating(null);
    setCreateName('');
  };

  const openAndroidTreeItem = (entry: AndroidFsEntry, parentId: string) => {
    const fileItem: FileItem = {
      id: `android:${entry.path}`,
      name: entry.name,
      parentId,
      kind: entry.kind,
      size: entry.isDir ? '--' : entry.size || '--',
      sizeBytes: entry.isDir ? undefined : entry.sizeBytes,
      modified: entry.modified || 'Today',
      mimeType: entry.mimeType || undefined,
      imageSrc: entry.kind === 'image' ? entry.contentUrl : undefined,
      mediaUrl: !entry.isDir ? entry.contentUrl : undefined,
      pdfDataUrl: entry.kind === 'pdf' ? entry.contentUrl : undefined,
      androidPath: entry.path,
    };
    const prepared = onPrepareFile ? onPrepareFile(fileItem) : fileItem;
    openFileInEditor(prepared.id);
  };

  const renderAndroidTree = (dirPath: string, depth = 1) => {
    if (!androidFb) return null;
    let entries: AndroidFsEntry[] = [];
    try {
      entries = JSON.parse(androidFb.listDirectoryJson(dirPath)) as AndroidFsEntry[];
    } catch {
      entries = [];
    }
    return entries.map((entry) => {
      const nodeId = `android:${entry.path}`;
      const isOpen = Boolean(expanded[nodeId]);
      const isActive = nodeId === activeFileId;
      return (
        <div key={nodeId}>
          <div
            onClick={() => {
              if (entry.isDir) setExpanded((p) => ({ ...p, [nodeId]: !p[nodeId] }));
              else openAndroidTreeItem(entry, dirPath);
            }}
            className={`group flex items-center justify-between pr-2 py-[3px] text-[12.5px] cursor-default ${
              isActive ? 'bg-[#094771] text-white' : 'hover:bg-white/10'
            }`}
            style={{ paddingLeft: `${10 + depth * 12}px` }}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {entry.isDir ? (
                isOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-75" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-75" />
                )
              ) : (
                <FileCode className="w-3.5 h-3.5 shrink-0 text-sky-400" />
              )}
              <span className="truncate">{entry.name}</span>
              {!entry.isDir && isDirty(nodeId) && (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
              )}
            </div>
            {!entry.isDir && (
              <button
                type="button"
                title="Delete file"
                onClick={(e) => {
                  e.stopPropagation();
                  androidFb.moveToTrash(entry.path);
                  setAndroidRefreshTick((v) => v + 1);
                  setOpenTabs((prev) => prev.filter((id) => id !== nodeId));
                  if (activeFileId === nodeId) setActiveFileId(null);
                }}
                className="opacity-0 group-hover:opacity-100 hover:text-rose-400"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
          {entry.isDir && isOpen && renderAndroidTree(entry.path, depth + 1)}
        </div>
      );
    });
  };

  const renderTree = (parentId: string, depth = 0) => {
    const children = files.filter((f) => f.parentId === parentId && f.parentId !== 'trash');
    return children.map((item) => {
      const isFolder = item.kind === 'folder';
      const isOpen = Boolean(expanded[item.id]);
      const isActive = item.id === activeFileId;
      return (
        <div key={item.id}>
          <div
            onClick={() => {
              if (isFolder) setExpanded((p) => ({ ...p, [item.id]: !p[item.id] }));
              else openFileInEditor(item.id);
            }}
            className={`group flex items-center justify-between pr-2 py-[3px] text-[12.5px] cursor-default ${
              isActive ? 'bg-[#094771] text-white' : 'hover:bg-white/10'
            }`}
            style={{ paddingLeft: `${10 + depth * 12}px` }}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {isFolder ? (
                isOpen ? <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-75" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-75" />
              ) : (
                <FileCode className="w-3.5 h-3.5 shrink-0 text-sky-400" />
              )}
              <span className="truncate">{item.name}</span>
              {isDirty(item.id) && <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />}
            </div>
            {!isFolder && (
              <button
                type="button"
                title="Delete file"
                onClick={(e) => {
                  e.stopPropagation();
                  onMoveToTrash(item.id);
                  setOpenTabs((prev) => prev.filter((id) => id !== item.id));
                  if (activeFileId === item.id) setActiveFileId(null);
                }}
                className="opacity-0 group-hover:opacity-100 hover:text-rose-400"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
          {isFolder && isOpen && renderTree(item.id, depth + 1)}
        </div>
      );
    });
  };

  useEffect(() => {
    syncScroll();
  }, [activeFileId, activeContent]);

  return (
    <div
      onKeyDown={handleKeyDown}
      tabIndex={-1}
      className="flex flex-col flex-1 min-h-0 outline-none select-none"
      style={{ backgroundColor: theme.bg, color: theme.text }}
    >
      {/* Main Workbench Area */}
      <div className="flex flex-1 min-h-0">
        {/* Activity Bar */}
        <div
          className="w-[46px] shrink-0 flex flex-col items-center py-2 justify-between border-r border-black/30"
          style={{ backgroundColor: theme.activity }}
        >
          <div className="flex flex-col items-center gap-1 w-full">
            {(
              [
                ['explorer', Files, 'Explorer'],
                ['search', Search, 'Search'],
                ['git', GitBranch, 'Source Control'],
                ['run', Play, 'Run & Debug'],
                ['extensions', Puzzle, 'Extensions & Themes'],
              ] as const
            ).map(([id, Icon, label]) => {
              const active = activity === id && sidebarOpen;
              return (
                <button
                  key={id}
                  type="button"
                  title={label}
                  onClick={() => {
                    if (activity === id) setSidebarOpen((v) => !v);
                    else {
                      setActivity(id);
                      setSidebarOpen(true);
                    }
                  }}
                  className={`relative w-full h-11 flex items-center justify-center transition-colors ${
                    active ? 'text-white' : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  {active && <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] bg-white" />}
                  <Icon className="w-[21px] h-[21px]" strokeWidth={1.6} />
                  {id === 'git' && gitChanges.length > 0 && (
                    <span className="absolute bottom-2 right-2 min-w-[14px] h-[14px] px-1 rounded-full bg-[#007acc] text-[9px] font-bold text-white flex items-center justify-center">
                      {gitChanges.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            title="Command Palette (⌘⇧P)"
            onClick={() => {
              setPaletteQ('');
              setPaletteMode('commands');
            }}
            className="w-full h-10 flex items-center justify-center text-neutral-400 hover:text-white"
          >
            <Settings className="w-5 h-5" strokeWidth={1.6} />
          </button>
        </div>

        {/* Sidebar */}
        {sidebarOpen && (
          <aside
            className="w-[238px] shrink-0 flex flex-col border-r border-black/30 overflow-hidden"
            style={{ backgroundColor: theme.sidebar, color: themeId === 'light-plus' ? '#333' : '#ccc' }}
          >
            {activity === 'explorer' && (
              <>
                <div className="h-8 px-3 flex items-center justify-between text-[11px] font-semibold tracking-wider opacity-85">
                  <span>EXPLORER</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      title="Open File… (⌘O)"
                      onClick={requestOpenVSCodeFile}
                      className="p-1 rounded hover:bg-white/10"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="New File in Projects"
                      onClick={() => {
                        setCreating({ parentId: 'f-doc-folder-projects', type: 'file' });
                        setCreateName('');
                      }}
                      className="p-1 rounded hover:bg-white/10"
                    >
                      <FilePlus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="New Folder in Projects"
                      onClick={() => {
                        setCreating({ parentId: 'f-doc-folder-projects', type: 'folder' });
                        setCreateName('');
                      }}
                      className="p-1 rounded hover:bg-white/10"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {creating && (
                  <div className="px-2 pb-1.5">
                    <input
                      autoFocus
                      value={createName}
                      onChange={(e) => setCreateName(e.target.value)}
                      onBlur={commitInlineCreate}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitInlineCreate();
                        if (e.key === 'Escape') setCreating(null);
                      }}
                      placeholder={`New ${creating.type} name…`}
                      className="w-full px-2 py-1 text-[12px] rounded bg-black/30 border border-[#007acc] outline-none text-white"
                    />
                  </div>
                )}

                <div className="flex-1 overflow-y-auto mac-scrollbar py-1">
                  {androidFb && !androidHasAccess && (
                    <div className="mx-2 mb-2 p-2 rounded bg-amber-500/15 border border-amber-500/35 text-[11px] space-y-1.5">
                      <div className="opacity-90">Grant Android storage permission to browse device files.</div>
                      <button
                        type="button"
                        onClick={() => androidFb.requestStorageAccess()}
                        className="px-2 py-0.5 rounded bg-[#007acc] text-white font-medium"
                      >
                        Grant Access
                      </button>
                    </div>
                  )}
                  {androidFb && androidRoots && (
                    <>
                      {[
                        { key: 'android-docs', label: 'Android Documents', path: androidRoots.documents },
                        { key: 'android-dl', label: 'Android Downloads', path: androidRoots.downloads },
                        { key: 'android-storage', label: 'Internal Storage', path: androidRoots.storageRoot },
                      ].map((ar) => (
                        <div key={ar.key}>
                          <button
                            type="button"
                            onClick={() => setExpanded((p) => ({ ...p, [ar.key]: !p[ar.key] }))}
                            className="w-full flex items-center gap-1 px-2 py-1 text-[11px] font-bold uppercase tracking-wide opacity-85 hover:bg-white/10"
                          >
                            {expanded[ar.key] ? (
                              <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span className="truncate">{ar.label}</span>
                          </button>
                          {expanded[ar.key] && renderAndroidTree(ar.path, 1)}
                        </div>
                      ))}
                    </>
                  )}
                  {(['documents', 'desktop', 'downloads'] as const).map((root) => (
                    <div key={root}>
                      <button
                        type="button"
                        onClick={() => setExpanded((p) => ({ ...p, [root]: !p[root] }))}
                        className="w-full flex items-center gap-1 px-2 py-1 text-[11px] font-bold uppercase tracking-wide opacity-80 hover:bg-white/10"
                      >
                        {expanded[root] ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                        {root}
                      </button>
                      {expanded[root] && renderTree(root, 1)}
                    </div>
                  ))}
                </div>
              </>
            )}

            {activity === 'search' && (
              <div className="p-3 space-y-2.5 flex-1 overflow-y-auto mac-scrollbar">
                <div className="text-[11px] font-semibold tracking-wider opacity-85">SEARCH</div>
                <div className="flex items-center gap-1 bg-black/25 border border-white/15 rounded px-2 py-1">
                  <input
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder="Search across files…"
                    className="flex-1 min-w-0 bg-transparent text-[12px] outline-none"
                  />
                  <button
                    type="button"
                    title="Match Case"
                    onClick={() => setCaseSens((v) => !v)}
                    className={`px-1 rounded text-[10px] font-bold ${caseSens ? 'bg-[#007acc] text-white' : 'opacity-60'}`}
                  >
                    Aa
                  </button>
                </div>
                <div className="text-[11px] opacity-65">{searchHits.length} results</div>
                <div className="space-y-1">
                  {searchHits.map((hit, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => openFileInEditor(hit.file.id)}
                      className="w-full text-left p-1.5 rounded hover:bg-white/10 text-[11.5px]"
                    >
                      <div className="font-semibold text-sky-400 truncate">
                        {hit.file.name} <span className="opacity-60 font-normal">:{hit.line}</span>
                      </div>
                      <div className="truncate opacity-80 font-mono text-[10.5px]">{hit.text}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activity === 'git' && (
              <div className="p-3 space-y-3 flex-1 overflow-y-auto mac-scrollbar text-[12px]">
                <div className="text-[11px] font-semibold tracking-wider opacity-85">SOURCE CONTROL</div>
                <input
                  value={commitMsg}
                  onChange={(e) => setCommitMsg(e.target.value)}
                  placeholder="Commit message…"
                  className="w-full px-2 py-1.5 rounded bg-black/25 border border-white/15 outline-none text-[12px]"
                />
                <button
                  type="button"
                  disabled={!gitChanges.length}
                  onClick={() => {
                    saveAll();
                    const snap: Record<string, string> = {};
                    files.forEach((f) => {
                      if (f.kind !== 'folder' && f.kind !== 'image') snap[f.id] = getContent(f);
                    });
                    setBaseline(snap);
                    const hash = Math.random().toString(16).slice(2, 9);
                    setCommits((prev) => [
                      {
                        hash,
                        msg: commitMsg.trim() || `Update ${gitChanges.length} file(s)`,
                        count: gitChanges.length,
                        time: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
                      },
                      ...prev,
                    ]);
                    setStagedIds([]);
                    setCommitMsg('');
                  }}
                  className="w-full py-1.5 rounded bg-[#007acc] disabled:opacity-40 text-white font-medium flex items-center justify-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" /> Commit
                </button>

                <div>
                  <div className="text-[11px] font-semibold opacity-70 mb-1">Changes ({gitChanges.length})</div>
                  {gitChanges.length === 0 ? (
                    <div className="opacity-50 text-[11.5px]">Working tree clean</div>
                  ) : (
                    gitChanges.map((f) => (
                      <div key={f.id} className="flex items-center justify-between py-1 px-1 rounded hover:bg-white/10">
                        <button type="button" onClick={() => openFileInEditor(f.id)} className="truncate text-left flex-1">
                          {f.name}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setStagedIds((prev) =>
                              prev.includes(f.id) ? prev.filter((x) => x !== f.id) : [...prev, f.id]
                            )
                          }
                          className="text-[10.5px] font-bold text-amber-400 ml-2"
                        >
                          {stagedIds.includes(f.id) ? 'S' : 'M'}
                        </button>
                      </div>
                    ))
                  )}
                </div>

                <div className="pt-2 border-t border-white/10">
                  <div className="text-[11px] font-semibold opacity-70 mb-1">Commits</div>
                  <div className="space-y-1.5">
                    {commits.slice(0, 6).map((c) => (
                      <div key={c.hash} className="text-[11px]">
                        <div className="font-medium truncate">{c.msg}</div>
                        <div className="opacity-55 font-mono text-[10px]">
                          {c.hash} · {c.count} files · {c.time}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {activity === 'run' && (
              <div className="p-3 space-y-3 text-[12px]">
                <div className="text-[11px] font-semibold tracking-wider opacity-85">RUN &amp; DEBUG</div>
                <button
                  type="button"
                  onClick={() => runJS(activeFile)}
                  className="w-full py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-medium flex items-center justify-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" fill="currentColor" /> Run Active File
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewOpen((v) => !v)}
                  className="w-full py-1.5 rounded bg-[#007acc] text-white font-medium flex items-center justify-center gap-1.5"
                >
                  <Columns className="w-3.5 h-3.5" /> {previewOpen ? 'Hide' : 'Open'} Live Preview
                </button>
                <p className="text-[11px] opacity-65 leading-relaxed">
                  JavaScript files run live with captured console output. HTML files automatically bundle sibling CSS &amp; JS in the Live Preview pane.
                </p>
              </div>
            )}

            {activity === 'extensions' && (
              <div className="p-3 space-y-3 text-[12px] overflow-y-auto mac-scrollbar">
                <div className="text-[11px] font-semibold tracking-wider opacity-85">THEMES &amp; SETTINGS</div>
                <div className="space-y-1.5">
                  {(Object.keys(THEMES) as EditorThemeId[]).map((tid) => (
                    <button
                      key={tid}
                      type="button"
                      onClick={() => setThemeId(tid)}
                      className={`w-full px-2.5 py-2 rounded text-left border ${
                        themeId === tid ? 'border-[#007acc] bg-[#007acc]/20' : 'border-white/10 hover:bg-white/10'
                      }`}
                    >
                      <div className="font-medium">{THEMES[tid].name}</div>
                    </button>
                  ))}
                </div>
                <div className="pt-2 border-t border-white/10 space-y-2">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span>Word Wrap</span>
                    <input type="checkbox" checked={wordWrap} onChange={(e) => setWordWrap(e.target.checked)} />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer">
                    <span>Minimap</span>
                    <input type="checkbox" checked={showMinimap} onChange={(e) => setShowMinimap(e.target.checked)} />
                  </label>
                  <div className="flex items-center justify-between">
                    <span>Font Size ({fontSize}px)</span>
                    <div className="flex gap-1">
                      <button type="button" onClick={() => setFontSize((s) => Math.max(11, s - 1))} className="px-2 rounded bg-white/10">−</button>
                      <button type="button" onClick={() => setFontSize((s) => Math.min(20, s + 1))} className="px-2 rounded bg-white/10">+</button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </aside>
        )}

        {/* Editor + Preview Column */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Tab Bar + Quick Actions */}
          <div
            className="h-[34px] shrink-0 flex items-center justify-between border-b border-black/30 overflow-hidden"
            style={{ backgroundColor: theme.tabBar }}
          >
            <div className="flex items-center h-full overflow-x-auto mac-scrollbar min-w-0">
              {openTabs.map((id) => {
                const f = files.find((x) => x.id === id);
                if (!f) return null;
                const active = id === activeFileId;
                return (
                  <div
                    key={id}
                    onClick={() => setActiveFileId(id)}
                    className={`group h-full px-3 flex items-center gap-2 text-[12px] border-r border-black/25 cursor-default shrink-0 ${
                      active ? 'border-t-2 border-t-[#007acc]' : 'opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: active ? theme.bg : 'transparent' }}
                  >
                    <FileCode className="w-3.5 h-3.5 text-sky-400" />
                    <span>{f.name}</span>
                    {isDirty(id) && <span className="w-2 h-2 rounded-full bg-white/80" />}
                    <button
                      type="button"
                      aria-label="Close tab"
                      onClick={(e) => {
                        e.stopPropagation();
                        const next = openTabs.filter((x) => x !== id);
                        setOpenTabs(next);
                        if (activeFileId === id) setActiveFileId(next[next.length - 1] || null);
                      }}
                      className="opacity-0 group-hover:opacity-100 hover:bg-white/15 rounded p-0.5"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center gap-1 px-2 shrink-0">
              {activeFile && (
                <>
                  <button
                    type="button"
                    title="Save (⌘S)"
                    onClick={() => saveFile(activeFile.id)}
                    className="p-1.5 rounded hover:bg-white/10"
                  >
                    <Save className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Run file"
                    onClick={() => runJS(activeFile)}
                    className="p-1.5 rounded hover:bg-white/10 text-emerald-400"
                  >
                    <Play className="w-3.5 h-3.5" fill="currentColor" />
                  </button>
                  <button
                    type="button"
                    title="Download file"
                    onClick={() => {
                      const blob = new Blob([activeContent], { type: 'text/plain;charset=utf-8' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = activeFile.name;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="p-1.5 rounded hover:bg-white/10"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              <button
                type="button"
                title="Toggle Live Preview"
                onClick={() => setPreviewOpen((v) => !v)}
                className={`px-2 py-1 rounded flex items-center gap-1 text-[11px] font-medium ${
                  previewOpen ? 'bg-[#007acc] text-white' : 'hover:bg-white/10 text-neutral-300'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Preview</span>
              </button>
              {previewTargetHtml && onOpenInSafari && (
                <button
                  type="button"
                  title="Open Live Preview in Safari"
                  onClick={() => onOpenInSafari(previewTargetHtml.id)}
                  className="px-2 py-1 rounded flex items-center gap-1 text-[11px] font-medium hover:bg-white/10 text-sky-400"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Safari</span>
                </button>
              )}
              <button
                type="button"
                title="Toggle Bottom Panel (Ctrl+`)"
                onClick={() => setPanelOpen((v) => !v)}
                className={`p-1.5 rounded ${panelOpen ? 'bg-white/15' : 'hover:bg-white/10'}`}
              >
                <TerminalIcon className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Code + Optional Preview Split */}
          <div className="flex-1 flex min-h-0 overflow-hidden">
            {activeFile ? (
              <div className="flex-1 flex min-w-0 relative overflow-hidden">
                {/* Line number gutter */}
                <div
                  ref={gutterRef}
                  className="w-12 shrink-0 py-3 pr-2.5 text-right font-mono overflow-hidden select-none border-r border-white/5"
                  style={{ fontSize: `${fontSize}px`, lineHeight: '1.6', color: theme.lineNum }}
                >
                  {Array.from({ length: lineCount }).map((_, i) => (
                    <div key={i} className={cursorPos.ln === i + 1 ? 'text-white font-medium' : ''}>
                      {i + 1}
                    </div>
                  ))}
                </div>

                {/* Syntax Highlighted Editor Layer */}
                <div className="relative flex-1 min-w-0 overflow-hidden">
                  <pre
                    ref={preRef}
                    aria-hidden="true"
                    className={`absolute inset-0 m-0 p-3 font-mono overflow-hidden pointer-events-none ${
                      wordWrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
                    }`}
                    style={{ fontSize: `${fontSize}px`, lineHeight: '1.6', color: theme.text }}
                    dangerouslySetInnerHTML={{ __html: highlightedHtml + '\n' }}
                  />
                  <textarea
                    ref={textareaRef}
                    value={activeContent}
                    spellCheck={false}
                    onScroll={syncScroll}
                    onKeyDown={handleTextareaKeyDown}
                    onClick={(e) => updateCursor(e.currentTarget)}
                    onKeyUp={(e) => updateCursor(e.currentTarget)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDrafts((p) => ({ ...p, [activeFile.id]: val }));
                      updateCursor(e.currentTarget);
                    }}
                    className={`absolute inset-0 w-full h-full m-0 p-3 font-mono bg-transparent text-transparent outline-none resize-none selectable ${
                      wordWrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre overflow-auto'
                    }`}
                    style={{
                      fontSize: `${fontSize}px`,
                      lineHeight: '1.6',
                      caretColor: themeId === 'light-plus' ? '#000' : '#fff',
                    }}
                  />
                </div>

                {/* Minimap */}
                {showMinimap && !previewOpen && (
                  <div className="hidden lg:block w-[74px] shrink-0 overflow-hidden border-l border-white/5 p-1.5 opacity-45 pointer-events-none">
                    <pre className="text-[3px] leading-[4.5px] font-mono whitespace-pre overflow-hidden">
                      {activeContent}
                    </pre>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center gap-3 opacity-60 text-[13px]">
                <div>Visual Studio Code</div>
                <div className="text-[11.5px]">Select a file from Explorer or press ⌘P to Quick Open</div>
              </div>
            )}

            {/* Split Live HTML/CSS/JS Preview */}
            {previewOpen && (
              <div className="w-[46%] shrink-0 flex flex-col border-l border-black/40 bg-white">
                <div className="h-7 px-2.5 bg-[#252526] text-neutral-300 text-[11px] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                    <span className="truncate font-medium">
                      Live: {previewTargetHtml?.name || 'No HTML file'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {previewTargetHtml && onOpenInSafari && (
                      <button
                        type="button"
                        title="Open in Safari"
                        onClick={() => onOpenInSafari(previewTargetHtml.id)}
                        className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-[#007acc] text-white text-[10.5px] flex items-center gap-1 transition-colors"
                      >
                        <Globe className="w-3 h-3" />
                        <span>Safari</span>
                      </button>
                    )}
                    <button
                      type="button"
                      title="Reload preview"
                      onClick={() => setPreviewReloadKey((k) => k + 1)}
                      className="p-1 rounded hover:bg-white/10"
                    >
                      <RotateCw className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="Close Live Preview"
                      onClick={() => setPreviewOpen(false)}
                      className="p-1 rounded hover:bg-white/10"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <iframe
                  key={previewReloadKey}
                  title="VS Code Live Preview"
                  sandbox="allow-scripts allow-same-origin allow-forms"
                  srcDoc={previewSrcDoc}
                  className="flex-1 w-full bg-white border-0"
                />
              </div>
            )}
          </div>

          {/* Integrated Bottom Panel */}
          {panelOpen && (
            <div
              className="h-[168px] shrink-0 border-t border-black/40 flex flex-col"
              style={{ backgroundColor: theme.bg }}
            >
              <div className="h-7 px-3 flex items-center justify-between border-b border-white/10 text-[11px]">
                <div className="flex items-center gap-4">
                  {(
                    [
                      ['output', 'OUTPUT'],
                      ['terminal', 'TERMINAL'],
                      ['problems', `PROBLEMS (${problems.length})`],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setBottomTab(id)}
                      className={`h-7 border-b-2 ${
                        bottomTab === id ? 'border-[#007acc] text-white font-medium' : 'border-transparent opacity-60 hover:opacity-100'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button type="button" onClick={() => setPanelOpen(false)} className="opacity-65 hover:opacity-100">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto mac-scrollbar p-2.5 font-mono text-[12px] selectable">
                {bottomTab === 'output' && (
                  <div className="space-y-0.5">
                    {outputLines.map((l, i) => (
                      <div
                        key={i}
                        className={l.kind === 'err' ? 'text-rose-400' : l.kind === 'info' ? 'text-sky-400' : ''}
                      >
                        {l.text}
                      </div>
                    ))}
                  </div>
                )}

                {bottomTab === 'terminal' && (
                  <div>
                    {termLines.map((l, i) => (
                      <div key={i} className="whitespace-pre-wrap">{l}</div>
                    ))}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        runIntegratedCmd(termInput);
                        setTermInput('');
                      }}
                      className="flex items-center gap-2 mt-1"
                    >
                      <span className="text-emerald-400 shrink-0">~/Projects %</span>
                      <input
                        value={termInput}
                        onChange={(e) => setTermInput(e.target.value)}
                        className="flex-1 bg-transparent outline-none"
                      />
                    </form>
                  </div>
                )}

                {bottomTab === 'problems' && (
                  problems.length === 0 ? (
                    <div className="opacity-60">No problems detected in workspace.</div>
                  ) : (
                    problems.map((p, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => openFileInEditor(p.fileId)}
                        className="w-full text-left flex items-center gap-2 py-1 hover:bg-white/10 px-1 rounded text-rose-400"
                      >
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span className="font-semibold">{p.fileName}:</span>
                        <span className="truncate">{p.msg}</span>
                      </button>
                    ))
                  )
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Classic VS Code Status Bar */}
      <div className="h-[22px] shrink-0 bg-[#007acc] text-white px-3 flex items-center justify-between text-[11px]">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1">
            <GitBranch className="w-3 h-3" /> main
          </span>
          <button type="button" onClick={() => { setPanelOpen(true); setBottomTab('problems'); }} className="flex items-center gap-1 hover:underline">
            <AlertCircle className="w-3 h-3" /> {problems.length}
          </button>
        </div>
        <div className="flex items-center gap-3 tabular-nums">
          <span>Ln {cursorPos.ln}, Col {cursorPos.col}</span>
          <span>Spaces: 2</span>
          <span>UTF-8</span>
          <span>{activeLang}</span>
        </div>
      </div>

      {/* Quick Open / Command Palette */}
      {paletteMode !== 'none' && (
        <div
          onClick={() => setPaletteMode('none')}
          className="fixed inset-0 z-[995] flex items-start justify-center pt-[100px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-[460px] max-w-[90%] rounded-md bg-[#252526] text-neutral-100 shadow-2xl border border-white/15 overflow-hidden"
          >
            <input
              autoFocus
              value={paletteQ}
              onChange={(e) => setPaletteQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setPaletteMode('none')}
              placeholder={paletteMode === 'files' ? 'Go to file…' : 'Type a command…'}
              className="w-full px-3 py-2 bg-[#3c3c3c] text-[13px] outline-none"
            />
            <div className="max-h-60 overflow-y-auto mac-scrollbar py-1">
              {paletteMode === 'files'
                ? (() => {
                    const pq = paletteQ.toLowerCase();
                    const seen = new Set<string>();
                    const virtualHits = files.filter((f) => {
                      if (f.kind === 'folder' || f.kind === 'image' || f.parentId === 'trash') return false;
                      if (!f.name.toLowerCase().includes(pq)) return false;
                      seen.add(f.id);
                      return true;
                    });
                    const androidHits: AndroidFsEntry[] = [];
                    if (androidFb) {
                      try {
                        const recents = JSON.parse(androidFb.listRecentsJson()) as AndroidFsEntry[];
                        for (const entry of recents) {
                          if (entry.isDir || entry.kind === 'image') continue;
                          if (!entry.name.toLowerCase().includes(pq)) continue;
                          if (seen.has(`android:${entry.path}`)) continue;
                          seen.add(`android:${entry.path}`);
                          androidHits.push(entry);
                        }
                      } catch {
                        // ignore
                      }
                    }
                    return (
                      <>
                        {androidHits.map((entry) => (
                          <button
                            key={`android:${entry.path}`}
                            type="button"
                            onClick={() => {
                              openAndroidTreeItem(entry, 'recents');
                              setPaletteMode('none');
                            }}
                            className="w-full text-left px-3 py-1.5 text-[12.5px] hover:bg-[#094771] flex items-center justify-between"
                          >
                            <span className="truncate">{entry.name}</span>
                            <span className="text-[11px] opacity-60 shrink-0 ml-2">Android</span>
                          </button>
                        ))}
                        {virtualHits.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => {
                              openFileInEditor(f.id);
                              setPaletteMode('none');
                            }}
                            className="w-full text-left px-3 py-1.5 text-[12.5px] hover:bg-[#094771] flex items-center justify-between"
                          >
                            <span>{f.name}</span>
                            <span className="text-[11px] opacity-60">{f.parentId}</span>
                          </button>
                        ))}
                      </>
                    );
                  })()
                : [
                    { label: 'File: Open File… (Finder / Computer)', action: requestOpenVSCodeFile },
                    { label: 'Run Active File', action: () => runJS(activeFile) },
                    { label: 'Save All Files', action: saveAll },
                    { label: 'Toggle Live Preview', action: () => setPreviewOpen((v) => !v) },
                    { label: 'Toggle Integrated Terminal', action: () => { setPanelOpen(true); setBottomTab('terminal'); } },
                    { label: 'Toggle Word Wrap', action: () => setWordWrap((v) => !v) },
                    { label: 'Theme: Dark+', action: () => setThemeId('dark-plus') },
                    { label: 'Theme: Monokai', action: () => setThemeId('monokai') },
                    { label: 'Theme: GitHub Dark', action: () => setThemeId('github-dark') },
                    { label: 'Theme: Light+', action: () => setThemeId('light-plus') },
                  ]
                    .filter((c) => c.label.toLowerCase().includes(paletteQ.toLowerCase()))
                    .map((c) => (
                      <button
                        key={c.label}
                        type="button"
                        onClick={() => {
                          c.action();
                          setPaletteMode('none');
                        }}
                        className="w-full text-left px-3 py-1.5 text-[12.5px] hover:bg-[#094771]"
                      >
                        {c.label}
                      </button>
                    ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
