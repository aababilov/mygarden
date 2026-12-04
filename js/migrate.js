import { exportFullGardenJson, importLegacyHistory, mergeStates, normalizeState } from './state.js';
import {
  compressImageFile, saveLocalPhoto, clearAllPhotoUrls, invalidatePhotoUrl, computeSimpleHash
} from './photos.js';
import { listPhotoRecords, putPhotoRecord, clearAllData } from './idb.js';
import { createZipBlob, parseZipBlob } from './zip.js';
import { todayInTz } from './ui-helpers.js';

export function importJsonData(state, parsed) {
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('File does not contain a JSON object');
  }

  if (parsed.format === 'balcony-garden-history') {
    const next = normalizeState(state);
    const res = importLegacyHistory(next, parsed);
    return { kind: 'history', state: next, ...res };
  }

  if (Array.isArray(parsed.plants) || parsed.schemaVersion) {
    const merged = mergeStates(state, parsed);
    return {
      kind: 'garden',
      state: merged,
      plantsCount: merged.plants.filter((p) => !p.deleted).length,
      observationsCount: merged.observations.filter((o) => !o.deleted).length
    };
  }

  throw new Error('Unknown file format (expected garden.json, backup, or watering history)');
}

/**
 * Import bulk photos (e.g. from an existing photo folder or a camera roll).
 * Matches `own_<id>.*`, `ref_<id>.*`, `flw_<id>.*`, `fert_<id>.*`, `obs_<id>.*`,
 * or any stem already listed in `state.photoIndex`.
 */
export async function importPhotoFiles(state, files, onProgress = () => {}) {
  const list = Array.from(files || []).filter((f) => {
    const typeOk = !f.type || f.type.startsWith('image/');
    const extOk = /\.(jpe?g|png|webp)$/i.test(f.name);
    return typeOk && extOk;
  });

  let imported = 0;
  let skipped = 0;
  const next = normalizeState(state);
  const plantById = new Map(next.plants.map((p) => [p.id, p]));
  const fertByPhotoId = new Map(next.fertilizers.filter((f) => f.photoId).map((f) => [f.photoId, f]));

  for (let i = 0; i < list.length; i++) {
    const file = list[i];
    const base = file.name.replace(/\.[^.]+$/, '').toLowerCase();
    onProgress(`Обработка фото ${i + 1}/${list.length}: ${file.name}`);

    const plantMatch = base.match(/^(own|ref|flw)_([a-z0-9_-]+)$/);
    const isFert = base.startsWith('fert_');
    const isObs = base.startsWith('obs_');
    const inIndex = Boolean(next.photoIndex[base]);

    if (!plantMatch && !isFert && !isObs && !inIndex) {
      skipped++;
      continue;
    }

    try {
      const blob = await compressImageFile(file, 1280, 0.82);
      const saved = await saveLocalPhoto(base, blob, `${base}.jpg`);

      const prevIdx = next.photoIndex[base] || {};
      next.photoIndex[base] = {
        driveFileId: prevIdx.driveFileId || null,
        md5: null,
        mimeType: 'image/jpeg',
        updatedAt: saved.updatedAt,
        deleted: false
      };

      if (plantMatch) {
        const [, kind, pid] = plantMatch;
        const plant = plantById.get(pid);
        if (plant) {
          plant.photos = plant.photos || { own: null, ref: null, flw: null };
          plant.photos[kind] = base;
          plant.updatedAt = saved.updatedAt;
        }
      } else if (isFert && fertByPhotoId.has(base)) {
        const f = fertByPhotoId.get(base);
        f.updatedAt = saved.updatedAt;
      }

      imported++;
    } catch (err) {
      console.warn('[migrate] failed photo', file.name, err);
      skipped++;
    }
  }

  return { state: next, imported, skipped };
}

/**
 * Build a complete self-contained ZIP backup (`garden.json` + `photos/*.jpg`).
 */
export async function buildBackupZip(state, onProgress = () => {}) {
  const normalized = exportFullGardenJson(state);
  onProgress('Подготовка данных сада…');

  const records = await listPhotoRecords();
  const entries = [
    {
      name: 'garden.json',
      data: JSON.stringify(normalized, null, 2),
      date: new Date()
    }
  ];

  let photoCount = 0;
  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    if (!rec || !rec.blob) continue;
    if (normalized.photoIndex?.[rec.id]?.deleted) continue;
    photoCount++;
    if (photoCount % 5 === 1 || photoCount === records.length) {
      onProgress(`Упаковка фото (${photoCount}/${records.length})…`);
    }
    entries.push({
      name: `photos/${rec.id}.jpg`,
      data: rec.blob,
      date: rec.updatedAt ? new Date(rec.updatedAt) : new Date()
    });
  }

  onProgress('Сборка ZIP-архива…');
  const blob = await createZipBlob(entries);
  const dateStr = todayInTz(normalized.settings?.timezone).str;
  return {
    blob,
    filename: `mygarden-backup-${dateStr}.zip`,
    photoCount
  };
}

function pickJsonEntry(entries) {
  const jsons = entries.filter((e) => !e.name.startsWith('__MACOSX/') && /\.json$/i.test(e.name));
  if (!jsons.length) return null;
  const preferred = ['garden.json', 'my-garden.json', 'garden-seed.json'];
  for (const target of preferred) {
    const found = jsons.find((e) => e.name.split('/').pop().toLowerCase() === target);
    if (found) return found;
  }
  return jsons[0];
}

/**
 * Restore or merge a garden from a ZIP backup (`garden.json` + photos).
 */
export async function importBackupZip(state, file, { replace = false, onProgress = () => {} } = {}) {
  onProgress('Чтение ZIP-архива…');
  const entries = await parseZipBlob(file);
  const jsonEntry = pickJsonEntry(entries);
  if (!jsonEntry) {
    throw new Error('No garden.json found in ZIP archive');
  }

  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8').decode(jsonEntry.bytes));
  } catch (err) {
    throw new Error(`Corrupted JSON in archive: ${err.message}`);
  }

  let nextState;
  if (replace) {
    if (parsed.format === 'balcony-garden-history') {
      throw new Error('Archive contains only watering history; uncheck full database replace');
    }
    onProgress('Очистка старой локальной базы…');
    await clearAllData();
    clearAllPhotoUrls();
    nextState = normalizeState(parsed);
  } else {
    nextState = importJsonData(state, parsed).state;
  }

  const imageEntries = entries.filter((e) => {
    if (e.name.startsWith('__MACOSX/')) return false;
    return /\.(jpe?g|png|webp)$/i.test(e.name);
  });

  const plantById = new Map(nextState.plants.map((p) => [p.id, p]));
  let photosImported = 0;
  let photosSkipped = 0;

  for (let i = 0; i < imageEntries.length; i++) {
    const entry = imageEntries[i];
    const filename = entry.name.split('/').pop();
    const base = filename.replace(/\.[^.]+$/, '').toLowerCase();
    const ext = filename.split('.').pop().toLowerCase();
    onProgress(`Восстановление фото (${i + 1}/${imageEntries.length})…`);

    const plantMatch = base.match(/^(own|ref|flw)_([a-z0-9_-]+)$/);
    const isFert = base.startsWith('fert_');
    const isObs = base.startsWith('obs_');
    const inIndex = Boolean(nextState.photoIndex[base]);

    if (!plantMatch && !isFert && !isObs && !inIndex) {
      photosSkipped++;
      continue;
    }

    try {
      const nowIso = new Date().toISOString();
      const isSmallJpeg = (ext === 'jpg' || ext === 'jpeg') && entry.bytes.length <= 1.5 * 1024 * 1024;
      if (isSmallJpeg) {
        const blob = new Blob([entry.bytes], { type: 'image/jpeg' });
        const sha256 = await computeSimpleHash(blob);
        await putPhotoRecord({
          id: base,
          blob,
          mimeType: 'image/jpeg',
          filename: `${base}.jpg`,
          sha256,
          md5: null,
          updatedAt: nowIso
        });
        invalidatePhotoUrl(base);
      } else {
        const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
        const rawBlob = new Blob([entry.bytes], { type: mime });
        const compressed = await compressImageFile(rawBlob, 1280, 0.82);
        await saveLocalPhoto(base, compressed, `${base}.jpg`);
      }

      nextState.photoIndex[base] = {
        ...(nextState.photoIndex[base] || {}),
        mimeType: 'image/jpeg',
        updatedAt: nowIso,
        deleted: false
      };

      if (plantMatch) {
        const [, kind, pid] = plantMatch;
        const plant = plantById.get(pid);
        if (plant) {
          plant.photos = plant.photos || { own: null, ref: null, flw: null };
          plant.photos[kind] = base;
        }
      }
      photosImported++;
    } catch (err) {
      console.warn('[migrate] failed zip photo', entry.name, err);
      photosSkipped++;
    }
  }

  return {
    state: normalizeState(nextState),
    plantsCount: nextState.plants.filter((p) => !p.deleted).length,
    observationsCount: nextState.observations.filter((o) => !o.deleted).length,
    photosImported,
    photosSkipped
  };
}
