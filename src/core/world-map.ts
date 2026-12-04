import { safePathD } from './ui-helpers.js';
import type { Plant } from './types.js';

export interface WorldMapData {
  world: Record<string, string>;
  contIds: Record<string, string[]>;
  ruEu: string;
  ruAs: string;
  contName: Record<string, string>;
}

let cachedMap: WorldMapData | null = null;
let inflight: Promise<WorldMapData | null> | null = null;

export async function loadWorldMap(): Promise<WorldMapData | null> {
  if (cachedMap) return cachedMap;
  if (inflight) return inflight;

  inflight = fetch('./data/world-map.json')
    .then(async (res) => {
      if (!res.ok) return null;
      const raw = (await res.json()) as Partial<WorldMapData>;
      if (!raw || typeof raw !== 'object' || !raw.world) return null;
      cachedMap = {
        world: raw.world ?? {},
        contIds: raw.contIds ?? {},
        ruEu: raw.ruEu ?? '',
        ruAs: raw.ruAs ?? '',
        contName: raw.contName ?? {}
      };
      return cachedMap;
    })
    .catch(() => null);

  return inflight;
}

export function getLandPath(map: WorldMapData): string {
  return safePathD(Object.values(map.world).join(''));
}

export function getContinentPath(code: string, map: WorldMapData): string {
  const ids = map.contIds[code] ?? [];
  const base = ids.map((id) => map.world[String(id)] ?? '').join('');
  const extra = code === 'EU' ? map.ruEu : code === 'AS' ? map.ruAs : '';
  return safePathD(base + extra);
}

export function getPlantNativePath(plant: Plant, map: WorldMapData): string {
  const countries = plant.origin.c ?? [];
  const countryPaths = countries.map((c) => map.world[String(c)] ?? '').join('');
  return safePathD(countryPaths + (plant.nativePath || ''));
}

export function getPlantOriginDots(plant: Plant): Array<{ cx: number; cy: number }> {
  const pts = plant.origin.pt ?? [];
  const out: Array<{ cx: number; cy: number }> = [];
  for (const pt of pts) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const lo = Number(pt[0]);
    const la = Number(pt[1]);
    if (Number.isFinite(lo) && Number.isFinite(la)) {
      out.push({ cx: lo + 180, cy: 85 - la });
    }
  }
  return out;
}
