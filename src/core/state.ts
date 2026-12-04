import { isYmd, todayInTz, pad2 } from './ui-helpers.js';
import {
  FacingSchema,
  GardenStateSchema,
  HealthStatusSchema,
  type Facing,
  type Fertilizer,
  type GardenSettings,
  type GardenState,
  type HomeEntry,
  type Observation,
  type PhotoIndexEntry,
  type Plant,
  type PlantOrigin,
  type PlantPhotos
} from './types.js';

export const SCHEMA_VERSION = 1;

const EPOCH_ISO = '1970-01-01T00:00:00.000Z';

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export function defaultSettings(): GardenSettings {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const now = todayInTz(tz);
  return {
    title: 'Мой Сад',
    locationName: '',
    lat: null,
    lon: null,
    timezone: tz,
    facing: 'west',
    tmax: null,
    uv: null,
    feedStart: `${now.y}-${pad2(now.m)}`,
    updatedAt: new Date(0).toISOString()
  };
}

export function createEmptyState(): GardenState {
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: defaultSettings(),
    plants: [],
    fertilizers: [],
    watering: {},
    feeding: {},
    home: {},
    observations: [],
    photoIndex: {}
  };
}

function normalizeDateMap(obj: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!isRecord(obj)) return out;
  for (const [plantId, dates] of Object.entries(obj)) {
    if (!Array.isArray(dates)) continue;
    const set = new Set<string>();
    for (const d of dates) {
      if (isYmd(d)) set.add(d);
    }
    if (set.size > 0) {
      out[String(plantId)] = Array.from(set).sort();
    }
  }
  return out;
}

function normalizeHomeMap(obj: unknown): Record<string, HomeEntry> {
  const out: Record<string, HomeEntry> = {};
  if (!isRecord(obj)) return out;
  for (const [plantId, entry] of Object.entries(obj)) {
    if (typeof entry === 'boolean') {
      out[String(plantId)] = { value: entry, updatedAt: EPOCH_ISO };
    } else if (isRecord(entry)) {
      out[String(plantId)] = {
        value: Boolean(entry.value),
        updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : EPOCH_ISO
      };
    }
  }
  return out;
}

function normalizePlant(p: unknown, idxFallback = 0): Plant | null {
  if (!isRecord(p) || !p.id) return null;

  const ivArr = Array.isArray(p.iv) ? p.iv : [];
  const iv0Raw = ivArr[0];
  const iv1Raw = ivArr[1];
  const iv0 = iv0Raw !== undefined && Number.isFinite(Number(iv0Raw)) ? Number(iv0Raw) : 3;
  const iv1 = iv1Raw !== undefined && Number.isFinite(Number(iv1Raw)) ? Number(iv1Raw) : 7;

  const numArr = (a: unknown): number[] =>
    Array.isArray(a)
      ? a.map(Number).filter((m) => Number.isInteger(m) && m >= 1 && m <= 12)
      : [];

  const origin: PlantOrigin = isRecord(p.origin)
    ? {
        t: String(p.origin.t ?? ''),
        ...(Array.isArray(p.origin.r) ? { r: p.origin.r } : {}),
        ...(Array.isArray(p.origin.c) ? { c: p.origin.c } : {}),
        ...(Array.isArray(p.origin.pt) ? { pt: p.origin.pt } : {})
      }
    : { t: '' };

  const photos: PlantPhotos = isRecord(p.photos)
    ? {
        own: p.photos.own ? String(p.photos.own) : null,
        ref: p.photos.ref ? String(p.photos.ref) : null,
        flw: p.photos.flw ? String(p.photos.flw) : null
      }
    : { own: null, ref: null, flw: null };

  const sunRaw = Number(p.sun);
  const waterRaw = Number(p.water);
  const orderRaw = Number(p.order);

  const fertPlan: [unknown, string] | null = Array.isArray(p.fertPlan)
    ? [p.fertPlan[0] ?? null, String(p.fertPlan[1] ?? '')]
    : null;

  const speciesId =
    typeof p.speciesId === 'string' && p.speciesId.trim() ? p.speciesId.trim() : null;

  return {
    id: String(p.id),
    idx: p.idx ? String(p.idx) : String(idxFallback + 1).padStart(3, '0'),
    order: Number.isFinite(orderRaw) ? orderRaw : idxFallback,
    ...(speciesId ? { speciesId } : {}),
    ru: String(p.ru || p.en || p.lat || p.id),
    en: String(p.en ?? ''),
    lat: String(p.lat ?? ''),
    sun: Math.min(3, Math.max(0, Number.isFinite(sunRaw) ? sunRaw : 2)),
    water: Math.min(3, Math.max(1, Number.isFinite(waterRaw) ? waterRaw : 2)),
    mist: Boolean(p.mist),
    iv: [Math.max(0.5, iv0), Math.max(0.5, iv1)],
    feed: numArr(p.feed),
    bloom: numArr(p.bloom),
    rare: p.rare ? String(p.rare) : '',
    flwNote: p.flwNote ? String(p.flwNote) : '',
    noRef: Boolean(p.noRef),
    light: String(p.light ?? ''),
    wat: String(p.wat ?? ''),
    fert: String(p.fert ?? ''),
    blm: String(p.blm ?? ''),
    west: String(p.west ?? ''),
    indoor: String(p.indoor ?? ''),
    origin,
    nativePath: p.nativePath ? String(p.nativePath) : '',
    cont: p.cont ? String(p.cont) : '',
    flowerColors: Array.isArray(p.flowerColors) ? p.flowerColors.map(String) : [],
    fertPlan,
    primaryPhotoKind: p.primaryPhotoKind ? String(p.primaryPhotoKind) : 'own',
    photos,
    deleted: Boolean(p.deleted),
    updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : EPOCH_ISO
  };
}

function normalizeFertilizer(f: unknown): Fertilizer | null {
  if (!isRecord(f) || !f.id) return null;
  return {
    id: String(f.id),
    name: String(f.name || f.id),
    photoId: f.photoId ? String(f.photoId) : null,
    for: String(f.for ?? ''),
    comp: Array.isArray(f.comp) ? f.comp : [],
    dose: Array.isArray(f.dose) ? f.dose : [],
    when: String(f.when ?? ''),
    warn: String(f.warn ?? ''),
    deleted: Boolean(f.deleted),
    updatedAt: typeof f.updatedAt === 'string' ? f.updatedAt : EPOCH_ISO
  };
}

function normalizeObservation(o: unknown): Observation | null {
  if (!isRecord(o) || !o.id) return null;
  const nowIso = new Date().toISOString();
  const createdAt = typeof o.createdAt === 'string' ? o.createdAt : nowIso;
  const healthParsed = HealthStatusSchema.safeParse(o.healthStatus);
  const symptoms = Array.isArray(o.symptoms)
    ? o.symptoms.map(String).filter(Boolean)
    : undefined;
  const linkedObservationId =
    typeof o.linkedObservationId === 'string' && o.linkedObservationId.trim()
      ? o.linkedObservationId.trim()
      : undefined;

  return {
    id: String(o.id),
    plantId: String(o.plantId ?? ''),
    date: isYmd(o.date) ? o.date : nowIso.slice(0, 10),
    text: String(o.text ?? ''),
    tags: Array.isArray(o.tags) ? o.tags.map(String).filter(Boolean) : [],
    photoIds: Array.isArray(o.photoIds) ? o.photoIds.map(String).filter(Boolean) : [],
    ...(healthParsed.success ? { healthStatus: healthParsed.data } : {}),
    ...(symptoms && symptoms.length > 0 ? { symptoms } : {}),
    ...(linkedObservationId ? { linkedObservationId } : {}),
    createdAt,
    updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : createdAt,
    deleted: Boolean(o.deleted)
  };
}

function normalizePhotoEntry(entry: unknown): PhotoIndexEntry | null {
  if (!isRecord(entry)) return null;
  return {
    driveFileId: entry.driveFileId ? String(entry.driveFileId) : null,
    md5: entry.md5 ? String(entry.md5) : null,
    mimeType: String(entry.mimeType || 'image/jpeg'),
    updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : EPOCH_ISO,
    deleted: Boolean(entry.deleted)
  };
}

export function normalizeState(raw: unknown): GardenState {
  const base = createEmptyState();
  if (!isRecord(raw)) return base;

  const s = isRecord(raw.settings) ? raw.settings : {};
  const lat =
    s.lat !== null && s.lat !== undefined && s.lat !== '' && Number.isFinite(Number(s.lat))
      ? Number(s.lat)
      : null;
  const lon =
    s.lon !== null && s.lon !== undefined && s.lon !== '' && Number.isFinite(Number(s.lon))
      ? Number(s.lon)
      : null;

  const facingParsed = FacingSchema.safeParse(s.facing);
  const facing: Facing = facingParsed.success ? facingParsed.data : 'west';

  base.schemaVersion = Number(raw.schemaVersion) || SCHEMA_VERSION;
  base.settings = {
    title: typeof s.title === 'string' && s.title.trim() ? s.title : base.settings.title,
    locationName: typeof s.locationName === 'string' ? s.locationName : '',
    lat,
    lon,
    timezone:
      typeof s.timezone === 'string' && s.timezone.trim()
        ? s.timezone
        : base.settings.timezone,
    facing,
    tmax: Array.isArray(s.tmax) && s.tmax.length === 12 ? s.tmax.map(Number) : null,
    uv: Array.isArray(s.uv) && s.uv.length === 12 ? s.uv.map(Number) : null,
    feedStart:
      typeof s.feedStart === 'string' && /^\d{4}-\d{2}$/.test(s.feedStart)
        ? s.feedStart
        : base.settings.feedStart,
    updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : EPOCH_ISO
  };

  if (Array.isArray(raw.plants)) {
    const seen = new Set<string>();
    raw.plants.forEach((p, idx) => {
      const np = normalizePlant(p, idx);
      if (np && !seen.has(np.id)) {
        seen.add(np.id);
        base.plants.push(np);
      }
    });
  }

  if (Array.isArray(raw.fertilizers)) {
    const seen = new Set<string>();
    raw.fertilizers.forEach((f) => {
      const nf = normalizeFertilizer(f);
      if (nf && !seen.has(nf.id)) {
        seen.add(nf.id);
        base.fertilizers.push(nf);
      }
    });
  }

  base.watering = normalizeDateMap(raw.watering);
  base.feeding = normalizeDateMap(raw.feeding);
  base.home = normalizeHomeMap(raw.home);

  if (Array.isArray(raw.observations)) {
    const seen = new Set<string>();
    raw.observations.forEach((o) => {
      const no = normalizeObservation(o);
      if (no && !seen.has(no.id)) {
        seen.add(no.id);
        base.observations.push(no);
      }
    });
  }

  if (isRecord(raw.photoIndex)) {
    for (const [id, entry] of Object.entries(raw.photoIndex)) {
      const ne = normalizePhotoEntry(entry);
      if (ne) base.photoIndex[String(id)] = ne;
    }
  }

  return base;
}

/** Validate an untrusted JSON payload at the boundary before normalizing. */
export function parseGardenState(raw: unknown): GardenState {
  const parsed = GardenStateSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error('Invalid garden state JSON structure');
  }
  const hasMarker =
    Array.isArray(parsed.data.plants) || typeof parsed.data.schemaVersion === 'number';
  if (!hasMarker) {
    throw new Error('Unknown file format (expected garden.json or backup)');
  }
  return normalizeState(parsed.data);
}

function mergeDateMaps(
  a: Record<string, string[]>,
  b: Record<string, string[]>
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    const set = new Set([...(a[k] ?? []), ...(b[k] ?? [])].filter(isYmd));
    if (set.size > 0) out[k] = Array.from(set).sort();
  }
  return out;
}

function mergeLwwArray<T extends { id: string; updatedAt: string }>(
  arrA: readonly T[],
  arrB: readonly T[]
): T[] {
  const map = new Map<string, T>();
  for (const item of arrA) {
    if (item.id) map.set(item.id, item);
  }
  for (const item of arrB) {
    if (!item.id) continue;
    const prev = map.get(item.id);
    if (!prev || String(item.updatedAt || '') > String(prev.updatedAt || '')) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

/** Conflict-free LWW merge between local and imported/remote garden states. */
export function mergeStates(localRaw: unknown, remoteRaw: unknown): GardenState {
  const local = normalizeState(localRaw);
  const remote = normalizeState(remoteRaw);

  const settings =
    String(remote.settings.updatedAt || '') > String(local.settings.updatedAt || '')
      ? { ...remote.settings }
      : { ...local.settings };

  const plants = mergeLwwArray(local.plants, remote.plants).sort(
    (a, b) => (a.order ?? 0) - (b.order ?? 0)
  );
  const fertilizers = mergeLwwArray(local.fertilizers, remote.fertilizers);
  const observations = mergeLwwArray(local.observations, remote.observations);

  const watering = mergeDateMaps(local.watering, remote.watering);
  const feeding = mergeDateMaps(local.feeding, remote.feeding);

  const home: Record<string, HomeEntry> = {};
  const homeKeys = new Set([...Object.keys(local.home), ...Object.keys(remote.home)]);
  for (const k of homeKeys) {
    const lh = local.home[k];
    const rh = remote.home[k];
    if (!lh && rh) home[k] = { ...rh };
    else if (lh && !rh) home[k] = { ...lh };
    else if (lh && rh) {
      home[k] =
        String(rh.updatedAt || '') > String(lh.updatedAt || '') ? { ...rh } : { ...lh };
    }
  }

  const photoIndex: Record<string, PhotoIndexEntry> = {};
  const photoKeys = new Set([
    ...Object.keys(local.photoIndex),
    ...Object.keys(remote.photoIndex)
  ]);
  for (const k of photoKeys) {
    const lp = local.photoIndex[k];
    const rp = remote.photoIndex[k];
    if (!lp && rp) {
      photoIndex[k] = { ...rp };
    } else if (lp && !rp) {
      photoIndex[k] = { ...lp };
    } else if (lp && rp) {
      const winner =
        String(rp.updatedAt || '') > String(lp.updatedAt || '') ? rp : lp;
      const other = winner === rp ? lp : rp;
      photoIndex[k] = {
        ...winner,
        driveFileId: winner.driveFileId || other.driveFileId || null,
        md5: winner.md5 || other.md5 || null
      };
    }
  }

  return normalizeState({
    schemaVersion: SCHEMA_VERSION,
    settings,
    plants,
    fertilizers,
    watering,
    feeding,
    home,
    observations,
    photoIndex
  });
}

export function getActivePlants(state: GardenState): Plant[] {
  return state.plants
    .filter((p) => !p.deleted)
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

export function getActiveFertilizers(state: GardenState): Fertilizer[] {
  return state.fertilizers.filter((f) => !f.deleted);
}

export function getActiveObservations(
  state: GardenState,
  plantId: string | null = null
): Observation[] {
  return state.observations
    .filter((o) => !o.deleted && (!plantId || o.plantId === plantId))
    .slice()
    .sort((a, b) => {
      if (a.date !== b.date) return a.date > b.date ? -1 : 1;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
}

export function isPlantHome(state: GardenState | null | undefined, plantId: string): boolean {
  return Boolean(state?.home?.[plantId]?.value);
}

export function nextPlantIndex(state: GardenState): string {
  let max = 0;
  for (const p of state.plants) {
    const n = Number(p.idx);
    if (Number.isInteger(n) && n > max) max = n;
  }
  return String(max + 1).padStart(3, '0');
}

export function exportFullGardenJson(state: GardenState): GardenState {
  return normalizeState(state);
}
