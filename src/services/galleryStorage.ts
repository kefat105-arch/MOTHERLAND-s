export interface GalleryMediaItem {
  id: string;
  kind: 'photo' | 'video';
  name: string;
  mimeType: string;
  dataUrl: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  durationSec?: number;
  createdAt: number;
  source: 'app_camera' | 'phone_camera' | 'phone_gallery';
  favorite?: boolean;
  externalKey?: string;
}

const GALLERY_DB_NAME = 'motherland_photo_gallery_v1';
const MEDIA_STORE = 'media';
const HANDLE_STORE = 'handles';
const DEVICE_FOLDER_KEY = 'device_camera_folder';

function makeUid(prefix = 'gal'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read media file'));
    reader.readAsDataURL(blob);
  });
}

function openGalleryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(GALLERY_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(MEDIA_STORE)) {
        db.createObjectStore(MEDIA_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(HANDLE_STORE)) {
        db.createObjectStore(HANDLE_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open gallery DB'));
  });
}

async function generateImageMetadata(dataUrl: string): Promise<{
  width: number;
  height: number;
  thumbnailUrl: string;
}> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const nw = img.naturalWidth || 1080;
      const nh = img.naturalHeight || 1080;
      try {
        const thumbMax = 380;
        const scale = Math.min(1, thumbMax / Math.max(nw, nh));
        const c = document.createElement('canvas');
        c.width = Math.max(80, Math.round(nw * scale));
        c.height = Math.max(80, Math.round(nh * scale));
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, c.width, c.height);
          resolve({ width: nw, height: nh, thumbnailUrl: c.toDataURL('image/jpeg', 0.8) });
          return;
        }
      } catch {
        // fallback below
      }
      resolve({ width: nw, height: nh, thumbnailUrl: dataUrl });
    };
    img.onerror = () => resolve({ width: 1080, height: 1080, thumbnailUrl: dataUrl });
    img.src = dataUrl;
  });
}

async function generateVideoMetadata(
  videoUrl: string,
  fallbackDuration?: number
): Promise<{
  width: number;
  height: number;
  durationSec: number;
  thumbnailUrl: string;
}> {
  return new Promise((resolve) => {
    const vid = document.createElement('video');
    vid.muted = true;
    vid.playsInline = true;
    vid.preload = 'metadata';

    let settled = false;
    const finish = (thumb = '', w = 1280, h = 720, dur = fallbackDuration || 0) => {
      if (settled) return;
      settled = true;
      resolve({ width: w, height: h, durationSec: dur, thumbnailUrl: thumb });
    };

    const timer = window.setTimeout(() => finish('', 1280, 720, fallbackDuration || 0), 2500);

    vid.onloadeddata = () => {
      try {
        vid.currentTime = Math.min(0.4, (vid.duration || 1) * 0.2);
      } catch {
        // ignore seek error
      }
    };

    vid.onseeked = () => {
      window.clearTimeout(timer);
      const w = vid.videoWidth || 1280;
      const h = vid.videoHeight || 720;
      const dur = Number.isFinite(vid.duration) ? Math.round(vid.duration) : fallbackDuration || 0;
      try {
        const c = document.createElement('canvas');
        const scale = Math.min(1, 380 / Math.max(w, h));
        c.width = Math.max(80, Math.round(w * scale));
        c.height = Math.max(80, Math.round(h * scale));
        const ctx = c.getContext('2d');
        ctx?.drawImage(vid, 0, 0, c.width, c.height);
        finish(c.toDataURL('image/jpeg', 0.78), w, h, dur);
      } catch {
        finish('', w, h, dur);
      }
    };

    vid.onerror = () => {
      window.clearTimeout(timer);
      finish('', 1280, 720, fallbackDuration || 0);
    };

    vid.src = videoUrl;
  });
}

export async function listGalleryMedia(): Promise<GalleryMediaItem[]> {
  try {
    const db = await openGalleryDb();
    return await new Promise<GalleryMediaItem[]>((resolve) => {
      const tx = db.transaction(MEDIA_STORE, 'readonly');
      const req = tx.objectStore(MEDIA_STORE).getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as GalleryMediaItem[]) : [];
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        resolve(list);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function saveGalleryMedia(item: GalleryMediaItem): Promise<void> {
  const db = await openGalleryDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(MEDIA_STORE, 'readwrite');
    tx.objectStore(MEDIA_STORE).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function toggleGalleryFavorite(id: string): Promise<void> {
  const db = await openGalleryDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(MEDIA_STORE, 'readwrite');
    const store = tx.objectStore(MEDIA_STORE);
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const item = getReq.result as GalleryMediaItem | undefined;
      if (item) {
        store.put({ ...item, favorite: !item.favorite });
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteGalleryMedia(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const db = await openGalleryDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(MEDIA_STORE, 'readwrite');
    const store = tx.objectStore(MEDIA_STORE);
    for (const id of ids) {
      store.delete(id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function createGalleryItemFromBlob(
  blob: Blob | File,
  opts: {
    source: GalleryMediaItem['source'];
    kind?: 'photo' | 'video';
    name?: string;
    durationSec?: number;
    createdAt?: number;
    externalKey?: string;
  }
): Promise<GalleryMediaItem> {
  const rawName = opts.name || (blob instanceof File ? blob.name : '') || `IMG_${Date.now()}.jpg`;
  const mime = blob.type || (opts.kind === 'video' ? 'video/webm' : 'image/jpeg');
  const isVideo = opts.kind === 'video' || mime.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(rawName);
  const dataUrl = await readBlobAsDataUrl(blob);

  if (isVideo) {
    const meta = await generateVideoMetadata(dataUrl, opts.durationSec);
    return {
      id: makeUid('vid'),
      kind: 'video',
      name: rawName,
      mimeType: mime,
      dataUrl,
      thumbnailUrl: meta.thumbnailUrl,
      width: meta.width,
      height: meta.height,
      durationSec: meta.durationSec || opts.durationSec || 0,
      createdAt: opts.createdAt || Date.now(),
      source: opts.source,
      externalKey: opts.externalKey,
    };
  }

  const meta = await generateImageMetadata(dataUrl);
  return {
    id: makeUid('img'),
    kind: 'photo',
    name: rawName,
    mimeType: mime,
    dataUrl,
    thumbnailUrl: meta.thumbnailUrl,
    width: meta.width,
    height: meta.height,
    createdAt: opts.createdAt || Date.now(),
    source: opts.source,
    externalKey: opts.externalKey,
  };
}

// ==========================================
// DEVICE CAMERA FOLDER (DCIM/Camera) AUTO-SYNC
// ==========================================

export function isFolderSyncSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as any).showDirectoryPicker === 'function';
}

async function loadSavedFolderHandle(): Promise<any | null> {
  try {
    const db = await openGalleryDb();
    return await new Promise<any | null>((resolve) => {
      const tx = db.transaction(HANDLE_STORE, 'readonly');
      const req = tx.objectStore(HANDLE_STORE).get(DEVICE_FOLDER_KEY);
      req.onsuccess = () => resolve(req.result?.handle || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function saveFolderHandle(handle: any): Promise<void> {
  const db = await openGalleryDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(HANDLE_STORE, 'readwrite');
    tx.objectStore(HANDLE_STORE).put({ key: DEVICE_FOLDER_KEY, handle, savedAt: Date.now() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function disconnectDeviceCameraFolder(): Promise<void> {
  try {
    const db = await openGalleryDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(HANDLE_STORE, 'readwrite');
      tx.objectStore(HANDLE_STORE).delete(DEVICE_FOLDER_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export async function getConnectedFolderStatus(): Promise<{
  name: string | null;
  needsPermission: boolean;
}> {
  const handle = await loadSavedFolderHandle();
  if (!handle) return { name: null, needsPermission: false };
  try {
    const perm = await handle.queryPermission?.({ mode: 'read' });
    return {
      name: String(handle.name || 'Camera'),
      needsPermission: perm !== 'granted',
    };
  } catch {
    return { name: String(handle.name || 'Camera'), needsPermission: true };
  }
}

async function importNewFilesFromDirHandle(handle: any): Promise<number> {
  const existing = await listGalleryMedia();
  const knownKeys = new Set(existing.map((it) => it.externalKey).filter(Boolean));

  const candidates: Array<{ file: File; key: string }> = [];
  for await (const entry of handle.values()) {
    if (entry.kind !== 'file') continue;
    const lower = String(entry.name || '').toLowerCase();
    if (!/\.(jpe?g|png|webp|gif|bmp|mp4|webm|mov|m4v)$/i.test(lower)) continue;
    try {
      const file = (await entry.getFile()) as File;
      const extKey = `${file.name}_${file.size}_${file.lastModified}`;
      if (!knownKeys.has(extKey)) {
        candidates.push({ file, key: extKey });
      }
    } catch {
      // skip unreadable file
    }
  }

  candidates.sort((a, b) => b.file.lastModified - a.file.lastModified);
  let imported = 0;
  for (const cand of candidates.slice(0, 60)) {
    try {
      const item = await createGalleryItemFromBlob(cand.file, {
        source: 'phone_camera',
        name: cand.file.name,
        createdAt: cand.file.lastModified || Date.now(),
        externalKey: cand.key,
      });
      await saveGalleryMedia(item);
      imported++;
    } catch {
      // ignore invalid item
    }
  }
  return imported;
}

export async function connectDeviceCameraFolder(): Promise<{
  name: string;
  importedCount: number;
}> {
  if (!isFolderSyncSupported()) {
    throw new Error('এই ব্রাউজারটি ফোল্ডার অটো-সিঙ্ক সাপোর্ট করে না');
  }
  const picker = (window as any).showDirectoryPicker;
  let handle: any;
  try {
    handle = await picker({ id: 'motherland_camera_sync', mode: 'readwrite', startIn: 'pictures' });
  } catch {
    handle = await picker({ id: 'motherland_camera_sync', mode: 'read' });
  }
  await saveFolderHandle(handle);
  const importedCount = await importNewFilesFromDirHandle(handle);
  return { name: String(handle.name || 'Camera'), importedCount };
}

export async function syncConnectedDeviceFolder(requestPermission = false): Promise<number> {
  const handle = await loadSavedFolderHandle();
  if (!handle) return 0;
  try {
    let perm = await handle.queryPermission?.({ mode: 'read' });
    if (perm !== 'granted' && requestPermission) {
      perm = await handle.requestPermission?.({ mode: 'read' });
    }
    if (perm !== 'granted') return 0;
    return await importNewFilesFromDirHandle(handle);
  } catch {
    return 0;
  }
}

export async function writeMediaToConnectedFolder(blob: Blob, filename: string): Promise<boolean> {
  const handle = await loadSavedFolderHandle();
  if (!handle) return false;
  try {
    const perm = await handle.queryPermission?.({ mode: 'readwrite' });
    if (perm !== 'granted') return false;
    const fileHandle = await handle.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();
    return true;
  } catch {
    return false;
  }
}
