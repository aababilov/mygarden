import { getPhotoRecord, putPhotoRecord, deletePhotoRecord } from './idb.js';

const urlCache = new Map();

export async function computeSimpleHash(blob) {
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
export async function compressImageFile(file, maxDim = 1280, quality = 0.82) {
  let bitmap = null;
  let imgEl = null;
  let tempUrl = null;
  let width = 0;
  let height = 0;

  try {
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file);
      width = bitmap.width;
      height = bitmap.height;
    } else {
      tempUrl = URL.createObjectURL(file);
      imgEl = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = reject;
        im.src = tempUrl;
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
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(bitmap || imgEl, 0, 0, targetW, targetH);

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Canvas toBlob failed'))),
        'image/jpeg',
        quality
      );
    });
    return blob;
  } finally {
    if (bitmap && typeof bitmap.close === 'function') bitmap.close();
    if (tempUrl) URL.revokeObjectURL(tempUrl);
  }
}

export function invalidatePhotoUrl(photoId) {
  const prev = urlCache.get(photoId);
  if (prev) {
    URL.revokeObjectURL(prev);
    urlCache.delete(photoId);
  }
}

export function clearAllPhotoUrls() {
  for (const url of urlCache.values()) {
    URL.revokeObjectURL(url);
  }
  urlCache.clear();
}

export async function saveLocalPhoto(photoId, blob, filename = '') {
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
  const objUrl = URL.createObjectURL(blob);
  urlCache.set(photoId, objUrl);
  return { photoId, sha256, updatedAt: nowIso, url: objUrl };
}

export async function removeLocalPhoto(photoId) {
  invalidatePhotoUrl(photoId);
  await deletePhotoRecord(photoId);
}

export async function getPhotoUrl(photoId) {
  if (!photoId) return null;
  if (urlCache.has(photoId)) return urlCache.get(photoId);
  const rec = await getPhotoRecord(photoId);
  if (!rec || !rec.blob) return null;
  const objUrl = URL.createObjectURL(rec.blob);
  urlCache.set(photoId, objUrl);
  return objUrl;
}

/** Hydrate all `<img data-photo-id="...">` elements inside `container`. */
export async function hydrateImages(container = document) {
  const imgs = Array.from(container.querySelectorAll('img[data-photo-id]'));
  await Promise.all(
    imgs.map(async (img) => {
      const photoId = img.dataset.photoId;
      if (!photoId) return;
      const url = await getPhotoUrl(photoId);
      if (url) {
        if (img.getAttribute('src') !== url) {
          img.src = url;
        }
        img.hidden = false;
        const fig = img.closest('.ph, .fz-img, .cal-gal a, .obs-thumb, .wh-names a, .rod-pop');
        if (fig) fig.classList.remove('is-missing');
      } else {
        img.removeAttribute('src');
        img.hidden = true;
        const fig = img.closest('.ph, .fz-img, .cal-gal a, .obs-thumb, .wh-names a, .rod-pop');
        if (fig) fig.classList.add('is-missing');
      }
    })
  );
}
