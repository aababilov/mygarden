import { exportFullGardenJson, mergeStates, normalizeState, parseGardenState } from './state.js';
import {
  compressImageFile,
  saveLocalPhoto,
  clearAllPhotoUrls,
  invalidatePhotoUrl,
  computeSimpleHash
} from './photos.js';
import { listPhotoRecords, putPhotoRecord, clearAllData } from './idb.js';
import { createZipBlob, parseZipBlob, type ZipReadEntry, type ZipWriteEntry } from './zip.js';
import { todayInTz } from './ui-helpers.js';
import type { GardenState, PlantPhotos } from './types.js';

export interface ImportGardenResult {
  kind: 'garden';
  state: GardenState;
  plantsCount: number;
  observationsCount: number;
}

export function importGardenJson(state: GardenState, parsed: unknown): ImportGardenResult {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('File does not contain a JSON object');
  }

  const rec = parsed as Record<string, unknown>;
  if (!Array.isArray(rec.plants) && !rec.schemaVersion) {
    throw new Error('Unknown file format (expected garden.json or backup)');
  }

  const candidate = parseGardenState(parsed);
  const merged = mergeStates(state, candidate);
  return {
    kind: 'garden',
    state: merged,
    plantsCount: merged.plants.filter((p) => !p.deleted).length,
    observationsCount: merged.observations.filter((o) => !o.deleted).length
  };
}

export interface ImportPhotosResult {
  state: GardenState;
  imported: number;
  skipped: number;
}

/**
 * Import bulk photos (e.g. from an existing photo folder or camera roll).
 * Matches `own_<id>.*`, `ref_<id>.*`, `flw_<id>.*`, `fert_<id>.*`, `obs_<id>.*`,
 * or any stem already listed in `state.photoIndex`.
 */
export async function importPhotoFiles(
  state: GardenState,
  files: Iterable<File> | ArrayLike<File>,
  onProgress: (msg: string) => void = () => {}
): Promise<ImportPhotosResult> {
  const list = Array.from(files).filter((f) => {
    const typeOk = !f.type || f.type.startsWith('image/');
    const extOk = /\.(jpe?g|png|webp)$/i.test(f.name);
    return typeOk && extOk;
  });

  let imported = 0;
  let skipped = 0;
  const next = normalizeState(state);
  const plantById = new Map(next.plants.map((p) => [p.id, p]));
  const fertByPhotoId = new Map(
    next.fertilizers
      .filter((f): f is typeof f & { photoId: string } => Boolean(f.photoId))
      .map((f) => [f.photoId, f])
  );

  for (let i = 0; i < list.length; i++) {
    const file = list[i];
    if (!file) continue;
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

      const prevIdx = next.photoIndex[base];
      next.photoIndex[base] = {
        driveFileId: prevIdx?.driveFileId ?? null,
        md5: null,
        mimeType: 'image/jpeg',
        updatedAt: saved.updatedAt,
        deleted: false
      };

      if (plantMatch) {
        const kind = plantMatch[1] as keyof PlantPhotos | undefined;
        const pid = plantMatch[2];
        const plant = pid ? plantById.get(pid) : undefined;
        if (plant && kind) {
          plant.photos[kind] = base;
          plant.updatedAt = saved.updatedAt;
        }
      } else if (isFert) {
        const f = fertByPhotoId.get(base);
        if (f) f.updatedAt = saved.updatedAt;
      }

      imported++;
    } catch (err) {
      console.warn('[backup] failed photo', file.name, err);
      skipped++;
    }
  }

  return { state: next, imported, skipped };
}

export interface BuildBackupZipResult {
  blob: Blob;
  filename: string;
  photoCount: number;
}

/** Build a complete self-contained ZIP backup (`garden.json` + `photos/*.jpg`). */
export async function buildBackupZip(
  state: GardenState,
  onProgress: (msg: string) => void = () => {}
): Promise<BuildBackupZipResult> {
  const normalized = exportFullGardenJson(state);
  onProgress('Подготовка данных сада…');

  const records = await listPhotoRecords();
  const entries: ZipWriteEntry[] = [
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
    if (normalized.photoIndex[rec.id]?.deleted) continue;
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
  const dateStr = todayInTz(normalized.settings.timezone).str;
  return {
    blob,
    filename: `mygarden-backup-${dateStr}.zip`,
    photoCount
  };
}

function pickJsonEntry(entries: readonly ZipReadEntry[]): ZipReadEntry | null {
  const jsons = entries.filter(
    (e) => !e.name.startsWith('__MACOSX/') && /\.json$/i.test(e.name)
  );
  if (!jsons.length) return null;
  const preferred = ['garden.json', 'my-garden.json', 'garden-seed.json'];
  for (const target of preferred) {
    const found = jsons.find((e) => (e.name.split('/').pop() ?? '').toLowerCase() === target);
    if (found) return found;
  }
  return jsons[0] ?? null;
}

export interface ImportBackupZipOptions {
  replace?: boolean;
  onProgress?: (msg: string) => void;
}

export interface ImportBackupZipResult {
  state: GardenState;
  plantsCount: number;
  observationsCount: number;
  photosImported: number;
  photosSkipped: number;
}

/** Restore or merge a garden from a ZIP backup (`garden.json` + photos). */
export async function importBackupZip(
  state: GardenState,
  file: Blob,
  { replace = false, onProgress = () => {} }: ImportBackupZipOptions = {}
): Promise<ImportBackupZipResult> {
  onProgress('Чтение ZIP-архива…');
  const entries = await parseZipBlob(file);
  const jsonEntry = pickJsonEntry(entries);
  if (!jsonEntry) {
    throw new Error('No garden.json found in ZIP archive');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8').decode(jsonEntry.bytes));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Corrupted JSON in archive: ${msg}`);
  }

  let nextState: GardenState;
  if (replace) {
    onProgress('Очистка старой локальной базы…');
    await clearAllData();
    clearAllPhotoUrls();
    nextState = parseGardenState(parsed);
  } else {
    nextState = importGardenJson(state, parsed).state;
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
    if (!entry) continue;
    const filename = entry.name.split('/').pop() ?? '';
    const base = filename.replace(/\.[^.]+$/, '').toLowerCase();
    const ext = (filename.split('.').pop() ?? '').toLowerCase();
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
      const isSmallJpeg =
        (ext === 'jpg' || ext === 'jpeg') && entry.bytes.length <= 1.5 * 1024 * 1024;
      if (isSmallJpeg) {
        const blob = new Blob([new Uint8Array(entry.bytes)], { type: 'image/jpeg' });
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
        const mime =
          ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
        const rawBlob = new Blob([new Uint8Array(entry.bytes)], { type: mime });
        const compressed = await compressImageFile(rawBlob, 1280, 0.82);
        await saveLocalPhoto(base, compressed, `${base}.jpg`);
      }

      const prevIdx = nextState.photoIndex[base];
      nextState.photoIndex[base] = {
        driveFileId: prevIdx?.driveFileId ?? null,
        md5: prevIdx?.md5 ?? null,
        mimeType: 'image/jpeg',
        updatedAt: nowIso,
        deleted: false
      };

      if (plantMatch) {
        const kind = plantMatch[1] as keyof PlantPhotos | undefined;
        const pid = plantMatch[2];
        const plant = pid ? plantById.get(pid) : undefined;
        if (plant && kind) {
          plant.photos[kind] = base;
        }
      }
      photosImported++;
    } catch (err) {
      console.warn('[backup] failed zip photo', entry.name, err);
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
