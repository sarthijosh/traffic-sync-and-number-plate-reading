import type { LocalCropBundle } from '@/src/types/anpr';

const DB_NAME = 'vahansight_crops_db';
const DB_VERSION = 1;
const STORE_NAME = 'crops';

function openCropDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser environment.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'detectionId' });
        store.createIndex('savedAtMs', 'savedAtMs', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open local crop store.'));
  });
}

export async function saveLocalCrop(bundle: LocalCropBundle): Promise<void> {
  try {
    const db = await openCropDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(bundle);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    console.warn('Unable to cache snapshot locally:', err);
  }
}

export async function getLocalCrop(detectionId: string): Promise<LocalCropBundle | null> {
  try {
    const db = await openCropDb();
    const record = await new Promise<LocalCropBundle | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(detectionId);
      req.onsuccess = () => resolve((req.result as LocalCropBundle) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record;
  } catch {
    return null;
  }
}

export async function getAllLocalCropsMap(ids: string[]): Promise<Map<string, LocalCropBundle>> {
  const map = new Map<string, LocalCropBundle>();
  if (!ids.length) return map;
  try {
    const db = await openCropDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      let pending = ids.length;
      for (const id of ids) {
        const req = store.get(id);
        req.onsuccess = () => {
          if (req.result) {
            map.set(id, req.result as LocalCropBundle);
          }
          if (--pending === 0) resolve();
        };
        req.onerror = () => {
          if (--pending === 0) resolve();
        };
      }
    });
    db.close();
  } catch {
    // Graceful fallback when IndexedDB is unavailable
  }
  return map;
}

export async function purgeLocalCropsOlderThan(cutoffMs: number): Promise<number> {
  try {
    const db = await openCropDb();
    let deleted = 0;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const idx = tx.objectStore(STORE_NAME).index('savedAtMs');
      const range = IDBKeyRange.upperBound(cutoffMs);
      const req = idx.openCursor(range);
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          cursor.delete();
          deleted += 1;
          cursor.continue();
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return deleted;
  } catch {
    return 0;
  }
}
