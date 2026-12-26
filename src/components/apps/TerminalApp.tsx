import React, { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { AppId, FileItem, WindowState } from '../../types/os';
import { isAudioFile, isImageFile, isPdfFile, isVideoFile, isVSCodeFile } from '../../utils/fileAssociations';

interface TerminalAppProps {
  files: FileItem[];
  windows: WindowState[];
  bootTime: number;
  onCreateFolder: (parentId: string, name: string) => void;
  onCreateFile: (parentId: string, name: string, content?: string) => void;
  onUpdateFile: (fileId: string, patch: Partial<FileItem>) => void;
  onMoveToTrash: (fileId: string) => void;
  onDuplicateFile: (fileId: string) => void;
  onOpenApp: (appId: AppId, payload?: Record<string, unknown>) => void;
}

interface TermLine {
  text: string;
  tone?: 'normal' | 'prompt' | 'error' | 'accent' | 'muted';
}

interface TermTab {
  id: string;
  cwd: string; // 'home' | 'desktop' | 'documents' | 'downloads' | 'pictures' | folderId
  lines: TermLine[];
  history: string[];
  env: Record<string, string>;
}

const HOME_ROOTS = ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music'];

const ALL_COMMANDS = [
  'ls', 'cd', 'pwd', 'mkdir', 'touch', 'rm', 'rmdir', 'cp', 'mv', 'cat', 'echo',
  'grep', 'find', 'head', 'tail', 'wc', 'tree', 'clear', 'history', 'date', 'cal',
  'whoami', 'hostname', 'uname', 'uptime', 'df', 'ps', 'top', 'env', 'export',
  'calc', 'open', 'neofetch', 'help', 'man',
];

export const TerminalApp: React.FC<TerminalAppProps> = ({
  files,
  windows,
  bootTime,
  onCreateFolder,
  onCreateFile,
  onUpdateFile,
  onMoveToTrash,
  onOpenApp,
}) => {
  const [tabs, setTabs] = useState<TermTab[]>([
    {
      id: 'term-1',
      cwd: 'home',
      lines: [
        { text: `Last login: ${new Date().toUTCString().replace(' GMT', '')} on ttys000`, tone: 'muted' },
        { text: 'Webintosh 10.15 (Darwin 19.0.0) — zsh 5.7.1', tone: 'accent' },
        { text: 'Type "help" for commands, Tab to autocomplete, or ↑/↓ for history.', tone: 'muted' },
      ],
      history: [],
      env: {
        USER: 'webintosh-user',
        HOME: '/Users/webintosh-user',
        SHELL: '/bin/zsh',
        TERM: 'xterm-256color',
        OS: 'Webintosh 10.15',
      },
    },
  ]);
  const [activeId, setActiveId] = useState('term-1');
  const [input, setInput] = useState('');
  const [histCursor, setHistCursor] = useState<number | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const tab = tabs.find((t) => t.id === activeId) || tabs[0];

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [tab.lines.length, activeId]);

  const cwdLabel = (cwd: string) => {
    if (cwd === 'home') return '~';
    if (HOME_ROOTS.map((r) => r.toLowerCase()).includes(cwd)) {
      return cwd.charAt(0).toUpperCase() + cwd.slice(1);
    }
    return files.find((f) => f.id === cwd)?.name || cwd;
  };

  const fullPath = (cwd: string): string => {
    if (cwd === 'home') return '/Users/catalina-user';
    if (HOME_ROOTS.map((r) => r.toLowerCase()).includes(cwd)) {
      return `/Users/catalina-user/${cwd.charAt(0).toUpperCase() + cwd.slice(1)}`;
    }
    const f = files.find((x) => x.id === cwd);
    if (!f) return '/Users/catalina-user';
    return `${fullPath(f.parentId)}/${f.name}`;
  };

  const listDir = (dirId: string) => {
    if (dirId === 'home') {
      return HOME_ROOTS.map((name) => ({
        id: name.toLowerCase(),
        name,
        parentId: 'home',
        kind: 'folder' as const,
        size: '--',
        modified: 'Today',
      }));
    }
    return files.filter((f) => f.parentId === dirId && f.parentId !== 'trash');
  };

  const resolveFileInDir = (name: string, dirId: string): FileItem | undefined => {
    const clean = name.replace(/\/$/, '');
    if (dirId === 'home') {
      const root = HOME_ROOTS.find((r) => r.toLowerCase() === clean.toLowerCase());
      if (root) {
        return { id: root.toLowerCase(), name: root, parentId: 'home', kind: 'folder', size: '--', modified: 'Today' };
      }
      // Also allow relative path like Documents/README.md
      if (clean.includes('/')) {
        const parts = clean.split('/').filter(Boolean);
        let cur = 'home';
        for (let i = 0; i < parts.length; i++) {
          const hit = resolveFileInDir(parts[i], cur);
          if (!hit) return undefined;
          if (i === parts.length - 1) return hit;
          cur = hit.id;
        }
      }
    }
    if (clean.includes('/')) {
      const parts = clean.split('/').filter(Boolean);
      let cur = dirId;
      for (let i = 0; i < parts.length; i++) {
        if (parts[i] === '..') {
          const parent = files.find((f) => f.id === cur)?.parentId || 'home';
          cur = parent;
          continue;
        }
        const hit = resolveFileInDir(parts[i], cur);
        if (!hit) return undefined;
        if (i === parts.length - 1) return hit;
        cur = hit.id;
      }
    }
    return listDir(dirId).find((f) => f.name.toLowerCase() === clean.toLowerCase());
  };

  const updateTab = (fn: (t: TermTab) => TermTab) => {
    setTabs((prev) => prev.map((t) => (t.id === tab.id ? fn(t) : t)));
  };

  const formatBytes = (n: number) => {
    if (n < 1024) return `${n} B`;
    return `${Math.max(1, Math.round(n / 1024))} KB`;
  };

  const execute = (raw: string) => {
    const cmdLine = raw.trim();
    const promptLine: TermLine = {
      text: `catalina-user@macbook-pro ${cwdLabel(tab.cwd)} % ${cmdLine}`,
      tone: 'prompt',
    };

    if (!cmdLine) {
      updateTab((t) => ({ ...t, lines: [...t.lines, promptLine] }));
      return;
    }

    const nextHistory = [...tab.history, cmdLine];

    // Check echo redirection: echo "text" > file or >> file
    const redirMatch = cmdLine.match(/^echo\s+(.+?)\s*(>>|>)\s*(\S+)$/);
    if (redirMatch) {
      const [, rawMsg, op, targetName] = redirMatch;
      const text = rawMsg.replace(/^["']|["']$/g, '');
      const targetParent = tab.cwd === 'home' ? 'documents' : tab.cwd;
      const existing = listDir(targetParent).find((f) => f.name.toLowerCase() === targetName.toLowerCase());
      if (existing && existing.kind !== 'folder') {
        const nextContent = op === '>>' ? `${existing.content || ''}${existing.content ? '\n' : ''}${text}` : text;
        const bytes = new Blob([nextContent]).size;
        onUpdateFile(existing.id, {
          content: nextContent,
          sizeBytes: bytes,
          size: formatBytes(bytes),
          modified: 'Just now',
        });
      } else {
        onCreateFile(targetParent, targetName, text);
      }
      updateTab((t) => ({ ...t, history: nextHistory, lines: [...t.lines, promptLine] }));
      return;
    }

    const tokens = cmdLine.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)?.map((s) => s.replace(/^["']|["']$/g, '')) || [];
    const [cmd, ...args] = tokens;
    const flags = args.filter((a) => a.startsWith('-')).join('');
    const posArgs = args.filter((a) => !a.startsWith('-'));
    const out: TermLine[] = [];

    const push = (text: string, tone: TermLine['tone'] = 'normal') => out.push({ text, tone });

    switch (cmd) {
      case 'clear':
        updateTab((t) => ({ ...t, history: nextHistory, lines: [] }));
        return;

      case 'help':
        push('Files:   ls [-la], cd, pwd, mkdir, touch, rm, cp, mv, cat, echo [>/>>], grep, find, head, tail, wc, tree', 'accent');
        push('System:  top, ps, df, date, cal, uptime, whoami, hostname, uname [-a], env, export, history', 'accent');
        push('Apps:    open <finder|safari|terminal|monitor|file>, calc <expr>, neofetch, man <cmd>, clear', 'accent');
        break;

      case 'man': {
        const target = posArgs[0];
        if (!target) push('What manual page do you want?', 'error');
        else push(`${target}(1) — Webintosh built-in shell command.`);
        break;
      }

      case 'pwd':
        push(fullPath(tab.cwd));
        break;

      case 'whoami':
        push(tab.env.USER || 'webintosh-user');
        break;

      case 'hostname':
        push('webintosh.local');
        break;

      case 'uname':
        if (flags.includes('a')) {
          push('Darwin macbook-pro.local 19.0.0 Darwin Kernel Version 19.0.0: Mon Sep 23 2019; root:xnu-6153.11.26~2/RELEASE_X86_64 x86_64');
        } else {
          push('Darwin');
        }
        break;

      case 'date':
        push(new Date().toString());
        break;

      case 'cal': {
        const now = new Date();
        const header = now.toLocaleString('en-US', { month: 'long', year: 'numeric' });
        const first = new Date(now.getFullYear(), now.getMonth(), 1).getDay();
        const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
        push(`   ${header}`);
        push('Su Mo Tu We Th Fr Sa');
        let row = '   '.repeat(first);
        for (let d = 1; d <= days; d++) {
          row += String(d).padStart(2, ' ') + ' ';
          if ((first + d) % 7 === 0 || d === days) {
            push(row);
            row = '';
          }
        }
        break;
      }

      case 'uptime': {
        const sec = Math.floor((Date.now() - bootTime) / 1000);
        const mins = Math.floor(sec / 60);
        const rem = sec % 60;
        push(`${new Date().toLocaleTimeString()}  up ${mins} mins ${rem} secs, 1 user, load averages: 0.42 0.38 0.31`);
        break;
      }

      case 'env':
        Object.entries(tab.env).forEach(([k, v]) => push(`${k}=${v}`));
        break;

      case 'export': {
        const kv = posArgs[0];
        if (!kv || !kv.includes('=')) {
          Object.entries(tab.env).forEach(([k, v]) => push(`${k}=${v}`));
        } else {
          const [k, ...rest] = kv.split('=');
          updateTab((t) => ({
            ...t,
            env: { ...t.env, [k]: rest.join('=') },
            history: nextHistory,
            lines: [...t.lines, promptLine],
          }));
          return;
        }
        break;
      }

      case 'history':
        nextHistory.forEach((h, i) => push(`  ${String(i + 1).padStart(3, ' ')}  ${h}`));
        break;

      case 'echo':
        push(
          posArgs
            .map((a) => (a.startsWith('$') ? tab.env[a.slice(1)] || '' : a))
            .join(' ')
        );
        break;

      case 'ls': {
        const target = posArgs[0] ? resolveFileInDir(posArgs[0], tab.cwd) : null;
        const dirId = target && target.kind === 'folder' ? target.id : tab.cwd;
        const entries = listDir(dirId);
        if (flags.includes('l')) {
          if (flags.includes('a')) {
            push('drwxr-xr-x  catalina-user  staff     --  .');
            push('drwxr-xr-x  catalina-user  staff     --  ..');
          }
          entries.forEach((e) => {
            const perm = e.kind === 'folder' ? 'drwxr-xr-x' : '-rw-r--r--';
            push(`${perm}  catalina-user  staff  ${e.size.padStart(7, ' ')}  ${e.name}`);
          });
        } else {
          const names = [...(flags.includes('a') ? ['.', '..'] : []), ...entries.map((e) => (e.kind === 'folder' ? `${e.name}/` : e.name))];
          push(names.length ? names.join('   ') : '(empty)');
        }
        break;
      }

      case 'cd': {
        const dest = posArgs[0];
        if (!dest || dest === '~') {
          updateTab((t) => ({ ...t, cwd: 'home', history: nextHistory, lines: [...t.lines, promptLine] }));
          return;
        }
        if (dest === '..') {
          let nextCwd = 'home';
          if (HOME_ROOTS.map((r) => r.toLowerCase()).includes(tab.cwd)) {
            nextCwd = 'home';
          } else {
            nextCwd = files.find((f) => f.id === tab.cwd)?.parentId || 'home';
          }
          updateTab((t) => ({ ...t, cwd: nextCwd, history: nextHistory, lines: [...t.lines, promptLine] }));
          return;
        }
        const hit = resolveFileInDir(dest, tab.cwd);
        if (hit && hit.kind === 'folder') {
          updateTab((t) => ({ ...t, cwd: hit.id, history: nextHistory, lines: [...t.lines, promptLine] }));
          return;
        }
        push(`cd: no such file or directory: ${dest}`, 'error');
        break;
      }

      case 'mkdir':
        if (!posArgs[0]) push('usage: mkdir directory_name', 'error');
        else {
          const parent = tab.cwd === 'home' ? 'documents' : tab.cwd;
          onCreateFolder(parent, posArgs[0]);
          push(`Created directory ${posArgs[0]} in ${cwdLabel(parent)}`, 'muted');
        }
        break;

      case 'touch':
        if (!posArgs[0]) push('usage: touch filename', 'error');
        else {
          const parent = tab.cwd === 'home' ? 'documents' : tab.cwd;
          onCreateFile(parent, posArgs[0], '');
        }
        break;

      case 'rm':
      case 'rmdir': {
        if (!posArgs[0]) push(`usage: ${cmd} name`, 'error');
        else {
          const hit = resolveFileInDir(posArgs[0], tab.cwd);
          if (!hit || HOME_ROOTS.map((r) => r.toLowerCase()).includes(hit.id)) {
            push(`${cmd}: ${posArgs[0]}: No such removable file or directory`, 'error');
          } else {
            onMoveToTrash(hit.id);
            push(`Moved ${hit.name} to Trash`, 'muted');
          }
        }
        break;
      }

      case 'mv': {
        const [src, dst] = posArgs;
        if (!src || !dst) push('usage: mv source target', 'error');
        else {
          const hit = resolveFileInDir(src, tab.cwd);
          if (!hit) push(`mv: ${src}: No such file`, 'error');
          else onUpdateFile(hit.id, { name: dst, modified: 'Just now' });
        }
        break;
      }

      case 'cp': {
        const [src, dst] = posArgs;
        if (!src || !dst) push('usage: cp source target', 'error');
        else {
          const hit = resolveFileInDir(src, tab.cwd);
          if (!hit || hit.kind === 'folder') push(`cp: ${src}: Cannot copy`, 'error');
          else onCreateFile(hit.parentId, dst, hit.content || '');
        }
        break;
      }

      case 'cat': {
        if (!posArgs[0]) push('usage: cat filename', 'error');
        else {
          const hit = resolveFileInDir(posArgs[0], tab.cwd);
          if (!hit) push(`cat: ${posArgs[0]}: No such file`, 'error');
          else if (hit.kind === 'folder') push(`cat: ${hit.name}: Is a directory`, 'error');
          else (hit.content || `[${hit.kind} file]`).split('\n').forEach((l) => push(l));
        }
        break;
      }

      case 'head':
      case 'tail': {
        const f = posArgs[0] ? resolveFileInDir(posArgs[0], tab.cwd) : undefined;
        if (!f) push(`${cmd}: No such file`, 'error');
        else {
          const arr = (f.content || '').split('\n');
          (cmd === 'head' ? arr.slice(0, 8) : arr.slice(-8)).forEach((l) => push(l));
        }
        break;
      }

      case 'wc': {
        const f = posArgs[0] ? resolveFileInDir(posArgs[0], tab.cwd) : undefined;
        if (!f) push('wc: No such file', 'error');
        else {
          const txt = f.content || '';
          const linesCount = txt.split('\n').length;
          const wordsCount = txt.trim() ? txt.trim().split(/\s+/).length : 0;
          push(`  ${linesCount}  ${wordsCount}  ${txt.length} ${f.name}`);
        }
        break;
      }

      case 'grep': {
        const [pat, fileName] = posArgs;
        if (!pat || !fileName) push('usage: grep pattern filename', 'error');
        else {
          const f = resolveFileInDir(fileName, tab.cwd);
          if (!f) push(`grep: ${fileName}: No such file`, 'error');
          else {
            const matches = (f.content || '').split('\n').filter((l) => l.toLowerCase().includes(pat.toLowerCase()));
            if (matches.length) matches.forEach((l) => push(l));
            else push('(no matches)', 'muted');
          }
        }
        break;
      }

      case 'find': {
        const q = (posArgs[0] || '').toLowerCase();
        const found = files.filter((f) => f.parentId !== 'trash' && f.name.toLowerCase().includes(q));
        found.forEach((f) => push(`${f.parentId}/${f.name}`));
        if (!found.length) push('No matching files.', 'muted');
        break;
      }

      case 'tree': {
        const walk = (dirId: string, prefix: string) => {
          const children = listDir(dirId);
          children.forEach((c, idx) => {
            const last = idx === children.length - 1;
            push(`${prefix}${last ? '└── ' : '├── '}${c.name}${c.kind === 'folder' ? '/' : ''}`);
            if (c.kind === 'folder') walk(c.id, prefix + (last ? '    ' : '│   '));
          });
        };
        push(cwdLabel(tab.cwd));
        walk(tab.cwd, '');
        break;
      }

      case 'df': {
        const storageBytes = Object.keys(localStorage).reduce((sum, k) => sum + (localStorage.getItem(k)?.length || 0), 0);
        push('Filesystem     Size    Used   Avail  Capacity  Mounted on');
        push(`/dev/disk1s1   5.0MB  ${Math.max(1, Math.round(storageBytes / 1024))}KB   ${(5000 - Math.round(storageBytes / 1024))}KB   ${Math.max(1, Math.round((storageBytes / 5000000) * 100))}%     /`);
        break;
      }

      case 'ps':
      case 'top': {
        push('  PID  USER            COMMAND');
        push('    0  root            kernel_task');
        push('   92  _windowserver   WindowServer');
        push('  184  catalina-user   Dock');
        push('  210  catalina-user   Finder');
        windows.forEach((w, idx) => {
          push(`  ${300 + idx}  catalina-user   ${w.title}`);
        });
        break;
      }

      case 'calc': {
        const expr = posArgs.join(' ');
        if (!expr || !/^[0-9+\-*/().\s%^]+$/.test(expr)) {
          push('usage: calc <arithmetic expression>', 'error');
        } else {
          try {
            const res = Function(`"use strict"; return (${expr.replace(/\^/g, '**')});`)();
            push(String(res));
          } catch {
            push('calc: invalid expression', 'error');
          }
        }
        break;
      }

      case 'code':
        onOpenApp('vscode');
        push('Launching Visual Studio Code…', 'muted');
        break;

      case 'open': {
        const target = (posArgs[0] || '').toLowerCase();
        if (target === 'finder') onOpenApp('finder');
        else if (target === 'safari') onOpenApp('safari');
        else if (target === 'terminal') onOpenApp('terminal');
        else if (target === 'monitor' || target === 'activity' || target === 'systemmonitor') onOpenApp('monitor');
        else if (target === 'vscode' || target === 'code') onOpenApp('vscode');
        else if (target === 'devtools' || target === 'inspector') onOpenApp('devtools');
        else if (target === 'word') onOpenApp('word');
        else if (target === 'excel') onOpenApp('excel');
        else if (target === 'powerpoint' || target === 'ppt') onOpenApp('powerpoint');
        else if (target === 'gimp' || target === 'gnu') onOpenApp('gimp');
        else if (target === 'photoshop' || target === 'ps') onOpenApp('photoshop');
        else if (target === 'acrobat' || target === 'reader' || target === 'pdf' || target === 'adobe') onOpenApp('acrobat');
        else if (target === 'vlc' || target === 'video') onOpenApp('vlc');
        else if (target === 'kubeezcut' || target === 'cut' || target === 'videoeditor') onOpenApp('kubeezcut');
        else if (target === 'music' || target === 'itunes') onOpenApp('music');
        else if (target === 'settings' || target === 'preferences') onOpenApp('settings');
        else if (target === 'launchpad') onOpenApp('launchpad');
        else {
          const file = posArgs[0] ? resolveFileInDir(posArgs[0], tab.cwd) : undefined;
          if (file) {
            if (isPdfFile(file)) {
              onOpenApp('acrobat', { fileId: file.id, seq: Date.now() });
              push(`Opening ${file.name} in Adobe Reader XI…`, 'muted');
            } else if (isVideoFile(file)) {
              onOpenApp('vlc', { fileId: file.id, seq: Date.now() });
              push(`Opening ${file.name} in VLC…`, 'muted');
            } else if (isAudioFile(file)) {
              onOpenApp('music', { fileId: file.id, seq: Date.now() });
              push(`Opening ${file.name} in Music…`, 'muted');
            } else if (/\.(psd|psb)$/i.test(file.name)) {
              onOpenApp('photoshop', { fileId: file.id, seq: Date.now() });
              push(`Opening ${file.name} in Adobe Photoshop…`, 'muted');
            } else if (isImageFile(file)) {
              onOpenApp('gimp', { fileId: file.id, seq: Date.now() });
              push(`Opening ${file.name} in GIMP…`, 'muted');
            } else if (isVSCodeFile(file)) {
              onOpenApp('vscode', { fileId: file.id, seq: Date.now() });
              push(`Opening ${file.name} in Visual Studio Code…`, 'muted');
            } else {
              onOpenApp('finder', { folder: file.kind === 'folder' ? file.id : file.parentId });
            }
          } else push(`The application or file "${posArgs[0] || ''}" cannot be found.`, 'error');
        }
        break;
      }

      case 'neofetch': {
        const cores = navigator.hardwareConcurrency || 8;
        push('       .:          webintosh-user@webintosh', 'accent');
        push('     .:::.         -------------------------');
        push('   .::::::.        OS: Webintosh 10.15 (19A583)');
        push(`  .::::::::.       CPU Cores: ${cores} logical`);
        push(`  ::::::::::       Resolution: ${window.screen.width}x${window.screen.height}`);
        push('   ::::::::        Shell: zsh 5.7.1');
        push(`     ::::          Open Windows: ${windows.length}`);
        push(`                   Files Stored: ${files.length}`);
        break;
      }

      default:
        push(`zsh: command not found: ${cmd}`, 'error');
    }

    updateTab((t) => ({
      ...t,
      history: nextHistory,
      lines: [...t.lines, promptLine, ...out],
    }));
  };

  const handleAutocomplete = () => {
    const parts = input.split(' ');
    if (parts.length === 1) {
      const match = ALL_COMMANDS.find((c) => c.startsWith(parts[0]));
      if (match) setInput(match + ' ');
    } else {
      const prefix = parts[parts.length - 1].toLowerCase();
      const match = listDir(tab.cwd).find((f) => f.name.toLowerCase().startsWith(prefix));
      if (match) {
        parts[parts.length - 1] = match.name;
        setInput(parts.join(' '));
      }
    }
  };

  const addTab = () => {
    const id = `term-${Date.now()}`;
    setTabs((prev) => [
      ...prev,
      {
        id,
        cwd: 'home',
        lines: [{ text: 'New shell session ready.', tone: 'muted' }],
        history: [],
        env: { ...tab.env },
      },
    ]);
    setActiveId(id);
  };

  return (
    <div
      className="flex flex-col flex-1 min-h-0 bg-[#1a1b1e] text-[#e5e7eb]"
      onClick={() => inputRef.current?.focus()}
    >
      {/* Multi-tab strip */}
      <div className="h-[26px] shrink-0 flex items-center bg-[#25262a] border-b border-white/10 text-[11px]">
        {tabs.map((t, i) => (
          <div
            key={t.id}
            onClick={(e) => {
              e.stopPropagation();
              setActiveId(t.id);
            }}
            className={`group flex-1 h-full flex items-center justify-center relative border-r border-white/10 cursor-default ${
              t.id === tab.id ? 'bg-[#1a1b1e] text-white font-medium' : 'text-neutral-400 hover:bg-white/5'
            }`}
          >
            {tabs.length > 1 && (
              <button
                type="button"
                aria-label="Close tab"
                onClick={(e) => {
                  e.stopPropagation();
                  const next = tabs.filter((x) => x.id !== t.id);
                  setTabs(next);
                  if (activeId === t.id) setActiveId(next[next.length - 1].id);
                }}
                className="absolute left-2 opacity-0 group-hover:opacity-100 hover:text-white"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            )}
            <span>{i + 1}. {cwdLabel(t.cwd)} — zsh</span>
          </div>
        ))}
        <button
          type="button"
          aria-label="New terminal tab"
          onClick={(e) => {
            e.stopPropagation();
            addTab();
          }}
          className="px-2.5 h-full hover:bg-white/10 text-neutral-300"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Output buffer */}
      <div className="flex-1 font-mono text-[12.5px] leading-relaxed p-3.5 overflow-y-auto mac-scrollbar selectable">
        {tab.lines.map((line, i) => (
          <pre
            key={i}
            className={`whitespace-pre-wrap break-words font-mono ${
              line.tone === 'error'
                ? 'text-rose-400'
                : line.tone === 'accent'
                  ? 'text-sky-400'
                  : line.tone === 'muted'
                    ? 'text-neutral-400'
                    : line.tone === 'prompt'
                      ? 'text-emerald-300'
                      : 'text-neutral-100'
            }`}
          >
            {line.text}
          </pre>
        ))}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            execute(input);
            setInput('');
            setHistCursor(null);
          }}
          className="flex items-center gap-2 mt-0.5"
        >
          <span className="text-emerald-400 shrink-0">
            catalina-user@macbook-pro {cwdLabel(tab.cwd)} %
          </span>
          <input
            ref={inputRef}
            type="text"
            autoFocus
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Tab') {
                e.preventDefault();
                handleAutocomplete();
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (!tab.history.length) return;
                const next = histCursor === null ? tab.history.length - 1 : Math.max(0, histCursor - 1);
                setHistCursor(next);
                setInput(tab.history[next]);
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (histCursor === null) return;
                if (histCursor >= tab.history.length - 1) {
                  setHistCursor(null);
                  setInput('');
                } else {
                  setHistCursor(histCursor + 1);
                  setInput(tab.history[histCursor + 1]);
                }
              } else if (e.ctrlKey && e.key.toLowerCase() === 'l') {
                e.preventDefault();
                updateTab((t) => ({ ...t, lines: [] }));
              } else if (e.ctrlKey && e.key.toLowerCase() === 'c') {
                e.preventDefault();
                updateTab((t) => ({
                  ...t,
                  lines: [...t.lines, { text: `catalina-user@macbook-pro ${cwdLabel(tab.cwd)} % ${input}^C`, tone: 'muted' }],
                }));
                setInput('');
              }
            }}
            className="flex-1 bg-transparent outline-none text-white caret-white"
          />
        </form>
        <div ref={endRef} />
      </div>
    </div>
  );
};
