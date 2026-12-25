const DB_NAME = 'webintosh_live_wallpaper_v1';
const STORE_NAME = 'videos';
const KEY_CURRENT = 'current_video';

export interface StoredLiveVideo {
  blob: Blob;
  name: string;
  size: number;
  mimeType: string;
  updatedAt: number;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open live wallpaper storage'));
  });
}

export async function saveLiveWallpaperVideo(file: File): Promise<StoredLiveVideo> {
  const db = await openDB();
  const record: StoredLiveVideo = {
    blob: file,
    name: file.name,
    size: file.size,
    mimeType: file.type || 'video/mp4',
    updatedAt: Date.now(),
  };
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record, KEY_CURRENT);
    tx.oncomplete = () => {
      db.close();
      resolve(record);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to save live wallpaper video'));
    };
  });
}

export async function loadLiveWallpaperVideo(): Promise<StoredLiveVideo | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(KEY_CURRENT);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as StoredLiveVideo | undefined) || null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return null;
  }
}

export async function deleteLiveWallpaperVideo(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(KEY_CURRENT);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // ignore cleanup errors
  }
}
