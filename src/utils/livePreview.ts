import { FileItem } from '../types/os';

function resolvePathInsideRoot(
  rootFolderId: string,
  allFiles: FileItem[],
  refPath: string
): FileItem | null {
  const clean = refPath
    .trim()
    .replace(/^\.\//, '')
    .replace(/^\//, '')
    .split(/[?#]/)[0];
  if (!clean || /^https?:|^data:|^blob:/i.test(refPath.trim())) return null;

  const segments = clean.split('/').filter((s) => s && s !== '.');
  if (segments.length === 0) return null;

  // Walk downward starting at rootFolderId
  let curParent = rootFolderId;
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i].toLowerCase();
    if (seg === '..') {
      const parentItem = allFiles.find((f) => f.id === curParent);
      if (parentItem?.parentId) curParent = parentItem.parentId;
      continue;
    }
    const match = allFiles.find(
      (f) => f.parentId === curParent && f.parentId !== 'trash' && f.name.toLowerCase() === seg
    );
    if (!match) return null;
    if (i === segments.length - 1) return match;
    if (match.kind !== 'folder') return null;
    curParent = match.id;
  }
  return null;
}

export function getFileBreadcrumbPath(file: FileItem, allFiles: FileItem[]): string {
  const names: string[] = [file.name];
  let cursor = file.parentId;
  const seen = new Set<string>();
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const parent = allFiles.find((f) => f.id === cursor);
    if (parent) {
      names.unshift(parent.name);
      cursor = parent.parentId;
    } else {
      const pretty = cursor.charAt(0).toUpperCase() + cursor.slice(1);
      names.unshift(pretty);
      break;
    }
  }
  return names.join('/');
}

export function extractHtmlTitle(html: string, fallback: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (match && match[1].trim()) {
    return match[1].trim().slice(0, 48);
  }
  return fallback;
}

export function buildHtmlPreviewDocument(
  entryHtmlFile: FileItem | null,
  allFiles: FileItem[],
  draftOverrides?: Record<string, string>
): string {
  if (!entryHtmlFile) {
    return '<body style="background:#111;color:#aaa;font-family:-apple-system,sans-serif;padding:24px;">Create or open an HTML file (such as index.html) to see Live Preview.</body>';
  }

  const readText = (item: FileItem) =>
    draftOverrides && draftOverrides[item.id] !== undefined
      ? draftOverrides[item.id]
      : item.content ?? '';

  const rootFolderId = entryHtmlFile.parentId || 'f-doc-folder-projects';
  let html = readText(entryHtmlFile);

  // Inline local <link rel="stylesheet" href="..."> references
  html = html.replace(
    /<link\b([^>]*?)href=(["'])([^"']+)\2([^>]*)>/gi,
    (full, pre, _q, href, post) => {
      if (!/stylesheet/i.test(pre + post) && !/\.css(\?|#|$)/i.test(href)) return full;
      const target = resolvePathInsideRoot(rootFolderId, allFiles, href);
      if (!target) return full;
      return `<style data-source="${target.name}">\n${readText(target)}\n</style>`;
    }
  );

  // Inline local <script src="..."></script> references
  html = html.replace(
    /<script\b([^>]*?)src=(["'])([^"']+)\2([^>]*)>\s*<\/script>/gi,
    (full, _pre, _q, src) => {
      const target = resolvePathInsideRoot(rootFolderId, allFiles, src);
      if (!target) return full;
      const safeJs = readText(target).replace(/<\/script>/gi, '<\\/script>');
      return `<script data-source="${target.name}">\n${safeJs}\n<\/script>`;
    }
  );

  // Resolve relative image / media src attributes inside the project tree
  html = html.replace(
    /(<(?:img|source|audio|video)\b[^>]*?\bsrc=)(["'])([^"']+)\2/gi,
    (full, prefix, quote, src) => {
      const target = resolvePathInsideRoot(rootFolderId, allFiles, src);
      if (!target) return full;
      const resolvedUrl = target.imageSrc || target.mediaUrl;
      if (!resolvedUrl) return full;
      return `${prefix}${quote}${resolvedUrl}${quote}`;
    }
  );

  return html;
}
