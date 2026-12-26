export type AppId =
  | 'finder'
  | 'launchpad'
  | 'safari'
  | 'terminal'
  | 'monitor'
  | 'vscode'
  | 'devtools'
  | 'word'
  | 'excel'
  | 'powerpoint'
  | 'gimp'
  | 'photoshop'
  | 'acrobat'
  | 'vlc'
  | 'music'
  | 'facetime'
  | 'photos'
  | 'audacity'
  | 'kubeezcut'
  | 'settings';

export interface AppDefinition {
  id: AppId;
  name: string;
  defaultSize: { width: number; height: number };
  minSize: { width: number; height: number };
  showInDock?: boolean;
  hideTitleText?: boolean;
  overlayTitleBar?: boolean;
  resizable?: boolean;
  category: 'System' | 'Internet' | 'Utilities';
}

export interface WindowState {
  id: string;
  appId: AppId;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  minimized: boolean;
  maximized: boolean;
  closing?: boolean;
  prevBounds?: { x: number; y: number; width: number; height: number };
  payload?: Record<string, unknown>;
}

export type FileKind = 'folder' | 'text' | 'image' | 'pdf' | 'app' | 'audio' | 'video' | 'code' | 'other';

export interface FileItem {
  id: string;
  name: string;
  parentId: string; // 'desktop' | 'documents' | 'downloads' | 'applications' | 'pictures' | 'music' | 'trash' | folderId
  kind: FileKind;
  size: string;
  sizeBytes?: number;
  modified: string;
  content?: string;
  imageSrc?: string;
  pdfDataUrl?: string;
  mediaUrl?: string;
  mimeType?: string;
  originalParentId?: string;
  desktopPos?: { x: number; y: number };
  androidPath?: string;
}

export interface BookmarkItem {
  id: string;
  label: string;
  url: string;
  color: string;
}

export type AccentColor =
  | 'blue'
  | 'purple'
  | 'pink'
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'graphite';

export type WallpaperId =
  | 'solid-black'
  | 'aurora-borealis'
  | 'crimson-sunset'
  | 'midnight-ocean'
  | 'forest-mist'
  | 'obsidian-grid'
  | 'frost-studio'
  | 'live-video'
  | 'custom';

export interface UserAccount {
  id: string;
  fullName: string;
  username: string;
  password: string; // empty string = no password -> auto-login
  isAdmin: boolean;
  avatarColor: string;
  avatarStyle: 'sanddollar' | 'initials';
}

export interface OSSettings {
  theme: 'light' | 'dark';
  accent: AccentColor;
  wallpaper: WallpaperId;
  customWallpaperDataUrl?: string;
  liveWallpaperVideoName?: string;
  liveWallpaperSpeed?: number; // 0.25..2
  liveWallpaperBrightness?: number; // 0.4..1.2
  liveWallpaperPaused?: boolean;
  liveWallpaperMuted?: boolean;
  showDesktopCredit?: boolean;
  dockSize: number; // 38..68
  dockMagnification: boolean;
  dockMagnificationSize: number; // 1..2
  dockAutoHide: boolean;
  dockStyle?: 'docked' | 'floating';
  volume: number; // 0..100
  showDesktopIcons: boolean;
  username: string;
  loginPassword: string;
  setupComplete: boolean;
  country: string;
  language: string;
  users?: UserAccount[];
  activeUserId?: string;
  autoLogin?: boolean;
  dockApps?: AppId[];
}

export interface WindowUnsavedState {
  dirty: boolean;
  docName?: string;
  onSave?: () => void | Promise<void>;
}

export interface FinderOpenRequest {
  title?: string;
  initialFolder?: string;
  accept?: string;
  multiple?: boolean;
  filterLabel?: string;
  allowAllFilesDefault?: boolean;
  fileFilter?: (file: FileItem) => boolean;
  onSelectFinderFile: (file: FileItem) => void;
  onSelectComputerFiles: (files: File[]) => void;
}


export interface NotificationItem {
  id: string;
  app: string;
  title: string;
  body: string;
  time: string;
}
