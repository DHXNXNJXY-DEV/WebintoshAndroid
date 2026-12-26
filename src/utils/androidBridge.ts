export interface AndroidInstalledApp {
  packageName: string;
  label: string;
  icon: string;
}

export interface AndroidLauncherBridgeApi {
  getInstalledAppsJson(): string;
  launchApp(packageName: string): boolean;
  openAppInfo(packageName: string): boolean;
  openAndroidSettings(): void;
  isDefaultLauncher(): boolean;
  openHomeSettings(): void;
}

export interface AndroidFsRoots {
  storageRoot: string;
  documents: string;
  downloads: string;
  pictures: string;
  music: string;
  trash: string;
}

export interface AndroidFsEntry {
  path: string;
  name: string;
  parentId: string;
  isDir: boolean;
  kind: 'folder' | 'text' | 'image' | 'pdf' | 'audio' | 'video' | 'code' | 'other';
  sizeBytes: number;
  size: string;
  modifiedMs: number;
  modified: string;
  mimeType: string;
  contentUrl: string;
}

export interface AndroidFileBridgeApi {
  hasStorageAccess(): boolean;
  requestStorageAccess(): void;
  getRootsJson(): string;
  listDirectoryJson(dirPath: string): string;
  listRecentsJson(): string;
  listTrashJson(): string;
  readFileText(path: string): string;
  writeFileText(path: string, text: string): boolean;
  createDirectory(parentPath: string, name: string): boolean;
  createTextFile(parentPath: string, name: string, content: string): boolean;
  saveBase64File(dirPath: string, fileName: string, base64DataUrl: string): boolean;
  saveBase64ToDownloads(fileName: string, mimeType: string, base64DataUrl: string): boolean;
  renamePath(path: string, newName: string): boolean;
  copyPath(srcPath: string, destDirPath: string): boolean;
  movePath(srcPath: string, destDirPath: string): boolean;
  moveToTrash(path: string): boolean;
  restoreFromTrash(trashPath: string): boolean;
  emptyTrash(): boolean;
  openWithAndroid(path: string, mimeType: string): boolean;
}

declare global {
  interface Window {
    AndroidLauncherBridge?: AndroidLauncherBridgeApi;
    AndroidFileBridge?: AndroidFileBridgeApi;
    __onAndroidBackPressed?: () => string;
    __onAndroidHomePressed?: () => void;
    __onAndroidStoragePermissionChanged?: () => void;
  }
}

export function getAndroidLauncherBridge(): AndroidLauncherBridgeApi | null {
  if (typeof window === 'undefined') return null;
  return window.AndroidLauncherBridge ?? null;
}

export function getAndroidFileBridge(): AndroidFileBridgeApi | null {
  if (typeof window === 'undefined') return null;
  return window.AndroidFileBridge ?? null;
}

export function isAndroidApp(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.AndroidLauncherBridge ||
      window.AndroidFileBridge ||
      (window as unknown as { AndroidSafariBridge?: unknown }).AndroidSafariBridge
  );
}
