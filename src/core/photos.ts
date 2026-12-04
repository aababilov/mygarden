import { getPhotoRecord, putPhotoRecord, deletePhotoRecord } from './idb.js';

const urlCache = new Map<string, string>();

export async function computeSimpleHash(blob: Blob): Promise<string | null> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof blob.arrayBuffer === 'function') {
      const buf = await blob.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // ignore
  }
  return null;
}

/** Resize image proportionally to <= maxDim and re-encode as JPEG (strips EXIF/GPS). */
export async function compressImageFile(
  file: Blob,
  maxDim = 1280,
  quality = 0.82
): Promise<Blob> {
  let bitmap: ImageBitmap | null = null;
  let imgEl: HTMLImageElement | null = null;
  let tempUrl: string | null = null;
  let width = 0;
  let height = 0;

  try {
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file);
      width = bitmap.width;
      height = bitmap.height;
    } else {
      tempUrl = URL.createObjectURL(file);
      imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = reject;
        im.src = tempUrl!;
      });
      width = imgEl.naturalWidth || imgEl.width;
      height = imgEl.naturalHeight || imgEl.height;
    }

    if (!width || !height) throw new Error('Invalid image dimensions');

    const scale = Math.min(1, maxDim / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage((bitmap ?? imgEl) as CanvasImageSource, 0, 0, targetW, targetH);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Canvas toBlob failed'))),
        'image/jpeg',
        quality
      );
    });
  } finally {
    if (bitmap && typeof bitmap.close === 'function') bitmap.close();
    if (tempUrl) URL.revokeObjectURL(tempUrl);
  }
}

export function invalidatePhotoUrl(photoId: string): void {
  const prev = urlCache.get(photoId);
  if (prev) {
    URL.revokeObjectURL(prev);
    urlCache.delete(photoId);
  }
}

export function clearAllPhotoUrls(): void {
  for (const url of urlCache.values()) {
    URL.revokeObjectURL(url);
  }
  urlCache.clear();
}

export interface SavedLocalPhoto {
  photoId: string;
  sha256: string | null;
  updatedAt: string;
  url: string;
}

export async function saveLocalPhoto(
  photoId: string,
  blob: Blob,
  filename = ''
): Promise<SavedLocalPhoto> {
  const sha256 = await computeSimpleHash(blob);
  const nowIso = new Date().toISOString();
  await putPhotoRecord({
    id: String(photoId),
    blob,
    mimeType: blob.type || 'image/jpeg',
    filename: filename || `${photoId}.jpg`,
    sha256,
    md5: null,
    updatedAt: nowIso,
    synced: false
  });
  invalidatePhotoUrl(photoId);
  const objUrl = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
    ? URL.createObjectURL(blob)
    : '';
  if (objUrl) urlCache.set(photoId, objUrl);
  return { photoId, sha256, updatedAt: nowIso, url: objUrl };
}

export async function removeLocalPhoto(photoId: string): Promise<void> {
  invalidatePhotoUrl(photoId);
  await deletePhotoRecord(photoId);
}

export async function getPhotoUrl(photoId: string | null | undefined): Promise<string | null> {
  if (!photoId) return null;
  const cached = urlCache.get(photoId);
  if (cached) return cached;
  const rec = await getPhotoRecord(photoId);
  if (!rec || !rec.blob) return null;
  const objUrl = URL.createObjectURL(rec.blob);
  urlCache.set(photoId, objUrl);
  return objUrl;
}
