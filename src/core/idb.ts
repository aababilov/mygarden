import { createEmptyState, normalizeState } from './state.js';
import type { AiCacheRecord, AiFeedback } from './ai/schema.js';
import type { AiConfig, GardenState, GeminiModelId } from './types.js';

export const DB_NAME = 'mygarden_db';
export const DB_VERSION = 2;
export const KV_STORE = 'kv';
export const PHOTO_STORE = 'photos';
export const AI_CACHE_STORE = 'ai_cache';

export interface PhotoRecord {
  id: string;
  blob: Blob;
  mimeType: string;
  filename: string;
  sha256: string | null;
  md5: string | null;
  updatedAt: string;
  synced?: boolean;
}

export interface AppMeta {
  aiConfig?: AiConfig;
  [key: string]: unknown;
}

let dbPromise: Promise<IDBDatabase> | null = null;

/** Reset cached IndexedDB handle (used in automated tests). */
export function resetDbConnection(): void {
  dbPromise = null;
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KV_STORE)) {
        db.createObjectStore(KV_STORE);
      }
      if (!db.objectStoreNames.contains(PHOTO_STORE)) {
        db.createObjectStore(PHOTO_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(AI_CACHE_STORE)) {
        const aiStore = db.createObjectStore(AI_CACHE_STORE, { keyPath: 'cacheKey' });
        aiStore.createIndex('by_plant', 'plantId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function kvGet<T>(key: string): Promise<T | null> {
  const db = await openDb();
  return new Promise<T | null>((resolve, reject) => {
    const tx = db.transaction(KV_STORE, 'readonly');
    const req = tx.objectStore(KV_STORE).get(key);
    req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function kvSet(key: string, val: unknown): Promise<void> {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(KV_STORE, 'readwrite');
    tx.objectStore(KV_STORE).put(val, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadState(): Promise<GardenState> {
  const raw = await kvGet<unknown>('state');
  return raw ? normalizeState(raw) : createEmptyState();
}

export async function saveState(state: GardenState): Promise<void> {
  await kvSet('state', normalizeState(state));
}

export async function loadMeta(): Promise<AppMeta> {
  const meta = await kvGet<unknown>('meta');
  return meta && typeof meta === 'object' && !Array.isArray(meta)
    ? (meta as AppMeta)
    : {};
}

export async function saveMeta(meta: AppMeta): Promise<void> {
  await kvSet('meta', meta || {});
}

export async function getPhotoRecord(id: string | null | undefined): Promise<PhotoRecord | null> {
  if (!id) return null;
  const db = await openDb();
  return new Promise<PhotoRecord | null>((resolve, reject) => {
    const tx = db.transaction(PHOTO_STORE, 'readonly');
    const req = tx.objectStore(PHOTO_STORE).get(String(id));
    req.onsuccess = () => resolve((req.result as PhotoRecord | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function putPhotoRecord(rec: PhotoRecord): Promise<void> {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PHOTO_STORE, 'readwrite');
    tx.objectStore(PHOTO_STORE).put(rec);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deletePhotoRecord(id: string): Promise<void> {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PHOTO_STORE, 'readwrite');
    tx.objectStore(PHOTO_STORE).delete(String(id));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listPhotoRecords(): Promise<PhotoRecord[]> {
  const db = await openDb();
  return new Promise<PhotoRecord[]>((resolve, reject) => {
    const tx = db.transaction(PHOTO_STORE, 'readonly');
    const req = tx.objectStore(PHOTO_STORE).getAll();
    req.onsuccess = () => resolve((req.result as PhotoRecord[] | undefined) ?? []);
    req.onerror = () => reject(req.error);
  });
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // ignore
  }
  return false;
}

export async function clearAllData(): Promise<void> {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction([KV_STORE, PHOTO_STORE, AI_CACHE_STORE], 'readwrite');
    tx.objectStore(PHOTO_STORE).clear();
    tx.objectStore(AI_CACHE_STORE).clear();
    tx.objectStore(KV_STORE).put(createEmptyState(), 'state');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function makeAiCacheKey(
  plantId: string,
  contextHash: string,
  model: GeminiModelId
): string {
  return `${plantId}::${contextHash}::${model}`;
}

export async function getAiCacheRecord(cacheKey: string): Promise<AiCacheRecord | null> {
  if (!cacheKey) return null;
  const db = await openDb();
  return new Promise<AiCacheRecord | null>((resolve, reject) => {
    const tx = db.transaction(AI_CACHE_STORE, 'readonly');
    const req = tx.objectStore(AI_CACHE_STORE).get(cacheKey);
    req.onsuccess = () => resolve((req.result as AiCacheRecord | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function getLatestAiCacheForPlant(plantId: string): Promise<AiCacheRecord | null> {
  if (!plantId) return null;
  const db = await openDb();
  return new Promise<AiCacheRecord | null>((resolve, reject) => {
    const tx = db.transaction(AI_CACHE_STORE, 'readonly');
    const store = tx.objectStore(AI_CACHE_STORE);
    const req = store.index('by_plant').getAll(plantId);
    req.onsuccess = () => {
      const rows = (req.result as AiCacheRecord[] | undefined) ?? [];
      if (rows.length === 0) {
        resolve(null);
        return;
      }
      rows.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      resolve(rows[0] ?? null);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function putAiCacheRecord(record: AiCacheRecord): Promise<void> {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(AI_CACHE_STORE, 'readwrite');
    tx.objectStore(AI_CACHE_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function updateAiCacheFeedback(
  cacheKey: string,
  feedback: AiFeedback | null
): Promise<AiCacheRecord | null> {
  const existing = await getAiCacheRecord(cacheKey);
  if (!existing) return null;
  const updated: AiCacheRecord = {
    ...existing,
    feedback
  };
  await putAiCacheRecord(updated);
  return updated;
}
