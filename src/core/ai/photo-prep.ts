import { getPhotoRecord } from '../idb.js';
import { compressImageFile, computeSimpleHash } from '../photos.js';
import type { AiPhotoInput, ContextPhotoSelection } from './context-pack.js';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function loadAiPhotoInputs(
  selections: readonly ContextPhotoSelection[]
): Promise<AiPhotoInput[]> {
  const out: AiPhotoInput[] = [];
  for (const sel of selections) {
    try {
      const rec = await getPhotoRecord(sel.point.photoId);
      if (!rec?.blob) continue;
      const resized = await compressImageFile(rec.blob, 768, 0.78);
      const sha256 = (await computeSimpleHash(resized)) ?? rec.sha256 ?? sel.point.photoId;
      const buf = await resized.arrayBuffer();
      const base64Data = bytesToBase64(new Uint8Array(buf));
      out.push({
        photoId: sel.point.photoId,
        label: sel.point.label,
        date: sel.point.date,
        role: sel.role,
        mimeType: 'image/jpeg',
        base64Data,
        sha256
      });
    } catch {
      // Skip unreadable or corrupted photos gracefully so analysis can still proceed.
    }
  }
  return out;
}
