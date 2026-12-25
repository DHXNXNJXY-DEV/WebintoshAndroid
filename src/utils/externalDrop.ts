export interface DroppedUploadNode {
  relativePath: string;
  isDirectory: boolean;
  file?: File;
}

export interface ExternalDropSnapshot {
  entries: FileSystemEntry[];
  files: File[];
}

export function hasExternalFilePayload(dt: DataTransfer | null | undefined): boolean {
  if (!dt) return false;
  return Array.from(dt.types || []).includes('Files');
}

/**
 * MUST be called synchronously inside the DOM `drop` event handler
 * because browsers clear DataTransfer items/entries once the event returns.
 */
export function captureExternalDrop(dt: DataTransfer): ExternalDropSnapshot {
  const entries: FileSystemEntry[] = [];
  if (dt.items) {
    for (let i = 0; i < dt.items.length; i += 1) {
      const item = dt.items[i];
      if (item.kind !== 'file') continue;
      const entry =
        typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null;
      if (entry) entries.push(entry);
    }
  }
  const files = dt.files ? Array.from(dt.files) : [];
  return { entries, files };
}

function readAllDirectoryEntries(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  return new Promise((resolve, reject) => {
    const collected: FileSystemEntry[] = [];
    const readNextBatch = () => {
      reader.readEntries(
        (batch) => {
          if (!batch.length) {
            resolve(collected);
          } else {
            collected.push(...batch);
            readNextBatch();
          }
        },
        (err) => reject(err)
      );
    };
    readNextBatch();
  });
}

function readFileFromEntry(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => {
    entry.file(resolve, reject);
  });
}

async function walkFileSystemEntry(
  entry: FileSystemEntry,
  parentPath: string,
  out: DroppedUploadNode[]
): Promise<void> {
  const relPath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
  if (entry.isDirectory) {
    out.push({ relativePath: relPath, isDirectory: true });
    const dirEntry = entry as FileSystemDirectoryEntry;
    const reader = dirEntry.createReader();
    try {
      const children = await readAllDirectoryEntries(reader);
      for (const child of children) {
        await walkFileSystemEntry(child, relPath, out);
      }
    } catch {
      // Keep directory even if enumeration fails on protected folder
    }
  } else if (entry.isFile) {
    try {
      const file = await readFileFromEntry(entry as FileSystemFileEntry);
      out.push({ relativePath: relPath, isDirectory: false, file });
    } catch {
      // Skip unreadable file handle
    }
  }
}

export function nodesFromFileList(files: File[]): DroppedUploadNode[] {
  const seenDirs = new Set<string>();
  const out: DroppedUploadNode[] = [];

  for (const file of files) {
    const rel =
      (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const parts = rel.split('/').filter(Boolean);
    if (parts.length > 1) {
      let acc = '';
      for (let i = 0; i < parts.length - 1; i += 1) {
        acc = acc ? `${acc}/${parts[i]}` : parts[i];
        if (!seenDirs.has(acc)) {
          seenDirs.add(acc);
          out.push({ relativePath: acc, isDirectory: true });
        }
      }
    }
    out.push({
      relativePath: parts.join('/') || file.name,
      isDirectory: false,
      file,
    });
  }
  return out;
}

export async function resolveExternalDropNodes(
  payload: ExternalDropSnapshot | File[]
): Promise<DroppedUploadNode[]> {
  if (Array.isArray(payload)) {
    return nodesFromFileList(payload);
  }
  if (payload.entries.length > 0) {
    const out: DroppedUploadNode[] = [];
    for (const entry of payload.entries) {
      await walkFileSystemEntry(entry, '', out);
    }
    if (out.length > 0) return out;
  }
  return nodesFromFileList(payload.files);
}
