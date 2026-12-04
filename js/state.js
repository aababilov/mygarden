import { isYmd, todayInTz, pad2 } from './ui-helpers.js';

export const SCHEMA_VERSION = 1;

export function defaultSettings() {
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

export function createEmptyState() {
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

function normalizeDateMap(obj) {
  const out = {};
  if (!obj || typeof obj !== 'object') return out;
  for (const [plantId, dates] of Object.entries(obj)) {
    if (!Array.isArray(dates)) continue;
    const set = new Set();
    for (const d of dates) {
      if (isYmd(d)) set.add(d);
    }
    if (set.size > 0) {
      out[String(plantId)] = Array.from(set).sort();
    }
  }
  return out;
}

function normalizeHomeMap(obj) {
  const out = {};
  if (!obj || typeof obj !== 'object') return out;
  for (const [plantId, entry] of Object.entries(obj)) {
    if (typeof entry === 'boolean') {
      out[String(plantId)] = { value: entry, updatedAt: '1970-01-01T00:00:00.000Z' };
    } else if (entry && typeof entry === 'object') {
      out[String(plantId)] = {
        value: Boolean(entry.value),
        updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : '1970-01-01T00:00:00.000Z'
      };
    }
  }
  return out;
}

function normalizePlant(p, idxFallback = 0) {
  if (!p || typeof p !== 'object' || !p.id) return null;
  const iv0 = Array.isArray(p.iv) && Number.isFinite(Number(p.iv[0])) ? Number(p.iv[0]) : 3;
  const iv1 = Array.isArray(p.iv) && Number.isFinite(Number(p.iv[1])) ? Number(p.iv[1]) : 7;
  const numArr = (a) => Array.isArray(a) ? a.map(Number).filter((m) => Number.isInteger(m) && m >= 1 && m <= 12) : [];
  const origin = p.origin && typeof p.origin === 'object'
    ? {
        t: String(p.origin.t || ''),
        r: Array.isArray(p.origin.r) ? p.origin.r : undefined,
        c: Array.isArray(p.origin.c) ? p.origin.c : undefined,
        pt: Array.isArray(p.origin.pt) ? p.origin.pt : undefined
      }
    : { t: '' };

  const photos = p.photos && typeof p.photos === 'object'
    ? {
        own: p.photos.own ? String(p.photos.own) : null,
        ref: p.photos.ref ? String(p.photos.ref) : null,
        flw: p.photos.flw ? String(p.photos.flw) : null
      }
    : { own: null, ref: null, flw: null };

  return {
    id: String(p.id),
    idx: p.idx ? String(p.idx) : String(idxFallback + 1).padStart(3, '0'),
    order: Number.isFinite(Number(p.order)) ? Number(p.order) : idxFallback,
    ru: String(p.ru || p.en || p.lat || p.id),
    en: String(p.en || ''),
    lat: String(p.lat || ''),
    sun: Math.min(3, Math.max(0, Number.isFinite(Number(p.sun)) ? Number(p.sun) : 2)),
    water: Math.min(3, Math.max(1, Number.isFinite(Number(p.water)) ? Number(p.water) : 2)),
    mist: Boolean(p.mist),
    iv: [Math.max(0.5, iv0), Math.max(0.5, iv1)],
    feed: numArr(p.feed),
    bloom: numArr(p.bloom),
    rare: p.rare ? String(p.rare) : '',
    flwNote: p.flwNote ? String(p.flwNote) : '',
    noRef: Boolean(p.noRef),
    light: String(p.light || ''),
    wat: String(p.wat || ''),
    fert: String(p.fert || ''),
    blm: String(p.blm || ''),
    west: String(p.west || ''),
    indoor: String(p.indoor || ''),
    origin,
    nativePath: p.nativePath ? String(p.nativePath) : '',
    cont: p.cont ? String(p.cont) : '',
    flowerColors: Array.isArray(p.flowerColors) ? p.flowerColors.map(String) : [],
    fertPlan: Array.isArray(p.fertPlan) ? [p.fertPlan[0] || null, String(p.fertPlan[1] || '')] : null,
    primaryPhotoKind: p.primaryPhotoKind ? String(p.primaryPhotoKind) : 'own',
    photos,
    deleted: Boolean(p.deleted),
    updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : '1970-01-01T00:00:00.000Z'
  };
}

function normalizeFertilizer(f) {
  if (!f || typeof f !== 'object' || !f.id) return null;
  return {
    id: String(f.id),
    name: String(f.name || f.id),
    photoId: f.photoId ? String(f.photoId) : null,
    for: String(f.for || ''),
    comp: Array.isArray(f.comp) ? f.comp : [],
    dose: Array.isArray(f.dose) ? f.dose : [],
    when: String(f.when || ''),
    warn: String(f.warn || ''),
    deleted: Boolean(f.deleted),
    updatedAt: typeof f.updatedAt === 'string' ? f.updatedAt : '1970-01-01T00:00:00.000Z'
  };
}

function normalizeObservation(o) {
  if (!o || typeof o !== 'object' || !o.id) return null;
  const nowIso = new Date().toISOString();
  return {
    id: String(o.id),
    plantId: String(o.plantId || ''),
    date: isYmd(o.date) ? o.date : nowIso.slice(0, 10),
    text: String(o.text || ''),
    tags: Array.isArray(o.tags) ? o.tags.map(String).filter(Boolean) : [],
    photoIds: Array.isArray(o.photoIds) ? o.photoIds.map(String).filter(Boolean) : [],
    createdAt: typeof o.createdAt === 'string' ? o.createdAt : nowIso,
    updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : (typeof o.createdAt === 'string' ? o.createdAt : nowIso),
    deleted: Boolean(o.deleted)
  };
}

function normalizePhotoEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  return {
    driveFileId: entry.driveFileId ? String(entry.driveFileId) : null,
    md5: entry.md5 ? String(entry.md5) : null,
    mimeType: String(entry.mimeType || 'image/jpeg'),
    updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : '1970-01-01T00:00:00.000Z',
    deleted: Boolean(entry.deleted)
  };
}

export function normalizeState(raw) {
  const base = createEmptyState();
  if (!raw || typeof raw !== 'object') return base;

  const s = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const lat = s.lat !== null && s.lat !== undefined && s.lat !== '' && Number.isFinite(Number(s.lat)) ? Number(s.lat) : null;
  const lon = s.lon !== null && s.lon !== undefined && s.lon !== '' && Number.isFinite(Number(s.lon)) ? Number(s.lon) : null;

  base.schemaVersion = Number(raw.schemaVersion) || SCHEMA_VERSION;
  base.settings = {
    title: typeof s.title === 'string' && s.title.trim() ? s.title : base.settings.title,
    locationName: typeof s.locationName === 'string' ? s.locationName : '',
    lat,
    lon,
    timezone: typeof s.timezone === 'string' && s.timezone.trim() ? s.timezone : base.settings.timezone,
    facing: ['west', 'east', 'south', 'north'].includes(s.facing) ? s.facing : 'west',
    tmax: Array.isArray(s.tmax) && s.tmax.length === 12 ? s.tmax.map(Number) : null,
    uv: Array.isArray(s.uv) && s.uv.length === 12 ? s.uv.map(Number) : null,
    feedStart: typeof s.feedStart === 'string' && /^\d{4}-\d{2}$/.test(s.feedStart) ? s.feedStart : base.settings.feedStart,
    updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : '1970-01-01T00:00:00.000Z'
  };

  if (Array.isArray(raw.plants)) {
    const seen = new Set();
    raw.plants.forEach((p, idx) => {
      const np = normalizePlant(p, idx);
      if (np && !seen.has(np.id)) {
        seen.add(np.id);
        base.plants.push(np);
      }
    });
  }

  if (Array.isArray(raw.fertilizers)) {
    const seen = new Set();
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
    const seen = new Set();
    raw.observations.forEach((o) => {
      const no = normalizeObservation(o);
      if (no && !seen.has(no.id)) {
        seen.add(no.id);
        base.observations.push(no);
      }
    });
  }

  if (raw.photoIndex && typeof raw.photoIndex === 'object') {
    for (const [id, entry] of Object.entries(raw.photoIndex)) {
      const ne = normalizePhotoEntry(entry);
      if (ne) base.photoIndex[String(id)] = ne;
    }
  }

  return base;
}

function mergeDateMaps(a, b) {
  const out = {};
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const k of keys) {
    const set = new Set([...(a?.[k] || []), ...(b?.[k] || [])].filter(isYmd));
    if (set.size > 0) out[k] = Array.from(set).sort();
  }
  return out;
}

function mergeLwwArray(arrA, arrB) {
  const map = new Map();
  for (const item of arrA || []) {
    if (item?.id) map.set(item.id, item);
  }
  for (const item of arrB || []) {
    if (!item?.id) continue;
    const prev = map.get(item.id);
    if (!prev || String(item.updatedAt || '') > String(prev.updatedAt || '')) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

/** Conflict-free merge between local state and remote Drive state. */
export function mergeStates(localRaw, remoteRaw) {
  const local = normalizeState(localRaw);
  const remote = normalizeState(remoteRaw);

  const settings = String(remote.settings.updatedAt || '') > String(local.settings.updatedAt || '')
    ? { ...remote.settings }
    : { ...local.settings };

  const plants = mergeLwwArray(local.plants, remote.plants).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const fertilizers = mergeLwwArray(local.fertilizers, remote.fertilizers);
  const observations = mergeLwwArray(local.observations, remote.observations);

  const watering = mergeDateMaps(local.watering, remote.watering);
  const feeding = mergeDateMaps(local.feeding, remote.feeding);

  const home = {};
  const homeKeys = new Set([...Object.keys(local.home), ...Object.keys(remote.home)]);
  for (const k of homeKeys) {
    const lh = local.home[k];
    const rh = remote.home[k];
    if (!lh) home[k] = { ...rh };
    else if (!rh) home[k] = { ...lh };
    else home[k] = String(rh.updatedAt || '') > String(lh.updatedAt || '') ? { ...rh } : { ...lh };
  }

  const photoIndex = {};
  const photoKeys = new Set([...Object.keys(local.photoIndex), ...Object.keys(remote.photoIndex)]);
  for (const k of photoKeys) {
    const lp = local.photoIndex[k];
    const rp = remote.photoIndex[k];
    if (!lp) {
      photoIndex[k] = { ...rp };
    } else if (!rp) {
      photoIndex[k] = { ...lp };
    } else {
      const winner = String(rp.updatedAt || '') > String(lp.updatedAt || '') ? rp : lp;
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

export function getActivePlants(state) {
  return (state.plants || [])
    .filter((p) => !p.deleted)
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

export function getActiveFertilizers(state) {
  return (state.fertilizers || []).filter((f) => !f.deleted);
}

export function getActiveObservations(state, plantId = null) {
  return (state.observations || [])
    .filter((o) => !o.deleted && (!plantId || o.plantId === plantId))
    .slice()
    .sort((a, b) => {
      if (a.date !== b.date) return a.date > b.date ? -1 : 1;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
}

export function isPlantHome(state, plantId) {
  return Boolean(state?.home?.[plantId]?.value);
}

export function nextPlantIndex(state) {
  let max = 0;
  for (const p of state.plants || []) {
    const n = Number(p.idx);
    if (Number.isInteger(n) && n > max) max = n;
  }
  return String(max + 1).padStart(3, '0');
}

export function importLegacyHistory(state, fileObj) {
  if (!fileObj || typeof fileObj !== 'object' || !fileObj.history || typeof fileObj.history !== 'object') {
    throw new Error('Missing history section in file');
  }
  if (fileObj.format && fileObj.format !== 'balcony-garden-history') {
    throw new Error('Invalid watering history file format');
  }

  const byIdx = {};
  const byId = {};
  for (const p of state.plants || []) {
    if (p.deleted) continue;
    if (p.idx) byIdx[p.idx] = p.id;
    byId[p.id] = p.id;
  }

  const today = todayInTz(state.settings?.timezone).str;
  let added = 0;
  let skipped = 0;
  let bad = 0;

  const mergeBucket = (srcMap, targetMap) => {
    if (!srcMap || typeof srcMap !== 'object') return;
    for (const [k, arr] of Object.entries(srcMap)) {
      let plantId = null;
      if (/^\d{3}$/.test(k)) {
        const filePlantId = fileObj.plants?.[k]?.id;
        plantId = (filePlantId && byId[filePlantId]) || byIdx[k] || null;
      } else {
        plantId = byId[k] || null;
      }
      const list = Array.isArray(arr) ? arr : [];
      if (!plantId) {
        bad += list.length || 1;
        continue;
      }
      targetMap[plantId] = targetMap[plantId] || [];
      for (const d of list) {
        if (!isYmd(d) || d > today.slice(0, 8) + '31') {
          bad++;
          continue;
        }
        if (!targetMap[plantId].includes(d)) {
          targetMap[plantId].push(d);
          added++;
        } else {
          skipped++;
        }
      }
      targetMap[plantId].sort();
    }
  };

  mergeBucket(fileObj.history, state.watering);
  mergeBucket(fileObj.feed, state.feeding);

  return { added, skipped, bad };
}

export function exportHistoryJson(state) {
  const plants = {};
  const history = {};
  const feed = {};
  for (const p of getActivePlants(state)) {
    const idx = p.idx || p.id;
    plants[idx] = { id: p.id, name: p.ru };
    if (state.watering[p.id]?.length) history[idx] = state.watering[p.id].slice().sort();
    if (state.feeding[p.id]?.length) feed[idx] = state.feeding[p.id].slice().sort();
  }
  return {
    format: 'balcony-garden-history',
    version: 3,
    exported: new Date().toISOString(),
    timezone: state.settings?.timezone || 'UTC',
    plants,
    history,
    feed
  };
}

export function exportFullGardenJson(state) {
  return normalizeState(state);
}
