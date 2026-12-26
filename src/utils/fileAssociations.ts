import { AppId, FileItem } from '../types/os';

const CODE_EXT_RE = /\.(md|markdown|html?|css|scss|sass|less|js|mjs|cjs|jsx|ts|tsx|json|jsonc|txt|log|ini|cfg|conf|env|toml|py|rb|go|rs|java|c|cpp|h|hpp|sh|zsh|bash|xml|ya?ml|sql)$/i;
const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|ico|avif|svg)$/i;
const PSD_EXT_RE = /\.(psd|psb)$/i;
const PDF_EXT_RE = /\.pdf$/i;
const VIDEO_EXT_RE = /\.(mp4|m4v|webm|mov|mkv|avi|ogv|wmv|flv|3gp|ts)$/i;
const AUDIO_EXT_RE = /\.(mp3|wav|m4a|ogg|oga|opus|flac|aac|wma|aiff?)$/i;
const WORD_EXT_RE = /\.(docx?|rtf|odt)$/i;
const EXCEL_EXT_RE = /\.(xlsx?|csv|tsv|ods)$/i;
const PPT_EXT_RE = /\.(ppt\.json|pptx?|odp)$/i;

export function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx <= 0 || idx === name.length - 1) return '';
  return name.slice(idx).toLowerCase();
}

export function isPdfFile(file: Pick<FileItem, 'name' | 'kind'>): boolean {
  return file.kind === 'pdf' || PDF_EXT_RE.test(file.name);
}

export function isImageFile(file: Pick<FileItem, 'name' | 'kind'>): boolean {
  return file.kind === 'image' || IMAGE_EXT_RE.test(file.name);
}

export function isPsdFile(file: Pick<FileItem, 'name' | 'kind'>): boolean {
  return file.kind !== 'folder' && PSD_EXT_RE.test(file.name);
}

export function isVideoFile(file: Pick<FileItem, 'name' | 'kind' | 'mimeType'>): boolean {
  if (file.kind === 'folder') return false;
  if (file.kind === 'video') return true;
  if (file.mimeType?.startsWith('video/')) return true;
  // Disambiguate .ts (TypeScript vs MPEG-TS): treat .ts as code unless mime says video
  if (/\.ts$/i.test(file.name)) return false;
  return VIDEO_EXT_RE.test(file.name);
}

export function isAudioFile(file: Pick<FileItem, 'name' | 'kind' | 'mimeType'>): boolean {
  if (file.kind === 'folder') return false;
  if (file.kind === 'audio') return true;
  if (file.mimeType?.startsWith('audio/')) return true;
  return AUDIO_EXT_RE.test(file.name);
}

export function isMediaFile(file: Pick<FileItem, 'name' | 'kind' | 'mimeType'>): boolean {
  return isVideoFile(file) || isAudioFile(file);
}

export function isVSCodeFile(file: Pick<FileItem, 'name' | 'kind' | 'mimeType'>): boolean {
  if (
    file.kind === 'folder' ||
    file.kind === 'other' ||
    isPdfFile(file) ||
    isImageFile(file) ||
    isVideoFile(file) ||
    isAudioFile(file) ||
    PPT_EXT_RE.test(file.name)
  ) {
    return false;
  }
  return (
    file.kind === 'code' ||
    file.kind === 'text' ||
    CODE_EXT_RE.test(file.name) ||
    Boolean(file.mimeType?.startsWith('text/')) ||
    file.mimeType === 'application/json' ||
    file.mimeType === 'application/javascript' ||
    file.mimeType === 'application/xml'
  );
}

export function isKnownTextLikeMime(mime?: string): boolean {
  if (!mime) return false;
  return (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/javascript' ||
    mime === 'application/typescript' ||
    mime === 'application/xml' ||
    mime === 'application/x-sh'
  );
}

export function getDefaultAppForFile(file: Pick<FileItem, 'name' | 'kind' | 'mimeType'>): AppId | null {
  if (file.kind === 'folder') return null;
  if (isPdfFile(file)) return 'acrobat';
  if (isVideoFile(file)) return 'vlc';
  if (isAudioFile(file)) return 'music';
  if (isPsdFile(file)) return 'photoshop';
  if (isImageFile(file)) return 'photos';
  if (WORD_EXT_RE.test(file.name)) return 'word';
  if (EXCEL_EXT_RE.test(file.name)) return 'excel';
  if (PPT_EXT_RE.test(file.name)) return 'powerpoint';
  if (isVSCodeFile(file)) return 'vscode';
  return null;
}

export function isUnsuitableFileType(file: Pick<FileItem, 'name' | 'kind' | 'mimeType'>): boolean {
  if (file.kind === 'folder') return false;
  return getDefaultAppForFile(file) === null;
}

export function doesAppSupportFile(
  appId: AppId,
  file: Pick<FileItem, 'name' | 'kind' | 'mimeType'>
): boolean {
  if (appId === 'finder') return true;
  if (file.kind === 'folder') {
    return appId === 'terminal';
  }
  switch (appId) {
    case 'acrobat':
      return isPdfFile(file);
    case 'gimp':
      return isImageFile(file);
    case 'photoshop':
      return isImageFile(file) || isPsdFile(file) || /\.json$/i.test(file.name);
    case 'vlc':
      return isVideoFile(file) || isAudioFile(file);
    case 'music':
      return isAudioFile(file);
    case 'audacity':
      return isAudioFile(file);
    case 'kubeezcut':
      return isVideoFile(file) || isAudioFile(file);
    case 'photos':
      return isImageFile(file) || isVideoFile(file);
    case 'word':
      return WORD_EXT_RE.test(file.name) || /\.(txt|md|markdown)$/i.test(file.name) || file.kind === 'text';
    case 'excel':
      return EXCEL_EXT_RE.test(file.name);
    case 'powerpoint':
      return PPT_EXT_RE.test(file.name);
    case 'vscode':
      return (
        isVSCodeFile(file) ||
        /\.(csv|svg|xml|html?|json)$/i.test(file.name)
      );
    case 'devtools':
      return isVSCodeFile(file);
    case 'terminal':
      return /\.(sh|zsh|bash|py|js|mjs|ts|txt)$/i.test(file.name);
    case 'safari':
      return (
        /\.(html?|svg)$/i.test(file.name) ||
        isImageFile(file) ||
        isPdfFile(file)
      );
    default:
      return false;
  }
}

export interface OpenWithOption {
  appId: AppId;
  isDefault: boolean;
}

export function getOpenWithApps(file: Pick<FileItem, 'name' | 'kind' | 'mimeType'>): OpenWithOption[] {
  if (file.kind === 'folder') return [];
  if (isVideoFile(file)) {
    return [
      { appId: 'vlc', isDefault: true },
      { appId: 'kubeezcut', isDefault: false },
      { appId: 'photos', isDefault: false },
      { appId: 'music', isDefault: false },
    ];
  }
  if (isAudioFile(file)) {
    return [
      { appId: 'music', isDefault: true },
      { appId: 'audacity', isDefault: false },
      { appId: 'vlc', isDefault: false },
    ];
  }
  if (isPsdFile(file)) {
    return [
      { appId: 'photoshop', isDefault: true },
      { appId: 'gimp', isDefault: false },
    ];
  }
  if (isImageFile(file)) {
    return [
      { appId: 'photos', isDefault: true },
      { appId: 'gimp', isDefault: false },
      { appId: 'photoshop', isDefault: false },
      { appId: 'vlc', isDefault: false },
    ];
  }
  if (isPdfFile(file)) {
    return [
      { appId: 'acrobat', isDefault: true },
      { appId: 'vscode', isDefault: false },
    ];
  }
  if (WORD_EXT_RE.test(file.name)) {
    return [
      { appId: 'word', isDefault: true },
      { appId: 'vscode', isDefault: false },
    ];
  }
  if (EXCEL_EXT_RE.test(file.name)) {
    return [
      { appId: 'excel', isDefault: true },
      { appId: 'vscode', isDefault: false },
    ];
  }
  if (PPT_EXT_RE.test(file.name)) {
    return [
      { appId: 'powerpoint', isDefault: true },
      { appId: 'vscode', isDefault: false },
    ];
  }
  if (/\.(html?|svg)$/i.test(file.name)) {
    return [
      { appId: 'vscode', isDefault: true },
      { appId: 'safari', isDefault: false },
      { appId: 'devtools', isDefault: false },
    ];
  }
  if (isVSCodeFile(file)) {
    return [
      { appId: 'vscode', isDefault: true },
      { appId: 'word', isDefault: false },
      { appId: 'devtools', isDefault: false },
    ];
  }
  // Unsuitable / unsupported filetypes have no default app
  return [];
}

export const ALL_OPEN_WITH_CANDIDATES: AppId[] = [
  'photos',
  'vscode',
  'photoshop',
  'gimp',
  'acrobat',
  'vlc',
  'music',
  'audacity',
  'kubeezcut',
  'word',
  'excel',
  'powerpoint',
  'devtools',
  'terminal',
  'safari',
];

export function getOpenWithModalApps(
  file: Pick<FileItem, 'name' | 'kind' | 'mimeType'>
): { recommended: AppId[]; all: AppId[] } {
  const direct = getOpenWithApps(file).map((o) => o.appId);
  const recommended: AppId[] =
    direct.length > 0 ? direct : ['vscode', 'photoshop', 'vlc', 'gimp', 'acrobat', 'terminal'];
  const all: AppId[] = [
    ...recommended,
    ...ALL_OPEN_WITH_CANDIDATES.filter((id) => !recommended.includes(id)),
  ];
  return { recommended, all };
}
