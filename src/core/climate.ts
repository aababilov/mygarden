import { pad2, addDays, validTimeZone } from './ui-helpers.js';
import type { Facing, GardenSettings, OpenMeteoHourly, Plant } from './types.js';

export const HOME_F = 1.5;

const DEFAULT_TMAX_SOUTH: readonly number[] = [
  26.0, 25.5, 24.0, 21.5, 18.5, 16.0, 15.5, 17.0, 19.5, 22.0, 24.0, 25.5
];
const DEFAULT_TMAX_NORTH: readonly number[] = [
  7.0, 8.5, 12.0, 16.0, 20.5, 24.5, 27.0, 26.5, 22.5, 17.0, 11.5, 8.0
];
const DEFAULT_UV_SOUTH: readonly number[] = [11, 10, 8, 5, 3, 2, 3, 4, 6, 8, 10, 11];
const DEFAULT_UV_NORTH: readonly number[] = [2, 3, 4, 6, 8, 9, 9, 8, 6, 4, 2, 1];

const rad = (d: number): number => (d * Math.PI) / 180;
const deg = (r: number): number => (r * 180) / Math.PI;

export function hasLocation(
  settings: Pick<GardenSettings, 'lat' | 'lon'> | null | undefined
): settings is { lat: number; lon: number } {
  return Boolean(
    settings &&
      typeof settings.lat === 'number' &&
      Number.isFinite(settings.lat) &&
      typeof settings.lon === 'number' &&
      Number.isFinite(settings.lon)
  );
}

export function getTmaxCurve(
  settings?: Pick<GardenSettings, 'tmax' | 'lat' | 'lon'> | null
): readonly number[] {
  if (Array.isArray(settings?.tmax) && settings.tmax.length === 12) {
    return settings.tmax;
  }
  const lat = hasLocation(settings) ? settings.lat : -33.87;
  return lat < 0 ? DEFAULT_TMAX_SOUTH : DEFAULT_TMAX_NORTH;
}

export function getUvCurve(
  settings?: Pick<GardenSettings, 'uv' | 'lat' | 'lon'> | null
): readonly number[] {
  if (Array.isArray(settings?.uv) && settings.uv.length === 12) {
    return settings.uv;
  }
  const lat = hasLocation(settings) ? settings.lat : -33.87;
  return lat < 0 ? DEFAULT_UV_SOUTH : DEFAULT_UV_NORTH;
}

export function dayOfYear(y: number, m: number, d: number): number {
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 864e5);
}

export interface SolarInfo {
  rise: Date;
  noon: Date;
  set: Date;
  maxAlt: number;
  dayLen: number;
}

export function solar(y: number, m: number, d: number, lat: number, lon: number): SolarInfo {
  const n = dayOfYear(y, m, d);
  const g = ((2 * Math.PI) / 365) * (n - 1);
  const eq =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(g) -
      0.032077 * Math.sin(g) -
      0.014615 * Math.cos(2 * g) -
      0.040849 * Math.sin(2 * g));
  const decl =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g);

  const rawCosHa =
    Math.cos(rad(90.833)) / (Math.cos(rad(lat)) * Math.cos(decl)) -
    Math.tan(rad(lat)) * Math.tan(decl);
  const cosHa = Math.min(1, Math.max(-1, rawCosHa));
  const ha = deg(Math.acos(cosHa));
  const noon = 720 - 4 * lon - eq;
  const base = Date.UTC(y, m - 1, d);
  const t = (min: number): Date => new Date(base + min * 6e4);

  return {
    rise: t(noon - 4 * ha),
    noon: t(noon),
    set: t(noon + 4 * ha),
    maxAlt: 90 - Math.abs(lat - deg(decl)),
    dayLen: (8 * ha) / 60
  };
}

export interface SunWindow {
  start: Date;
  end: Date;
  label: string;
}

export function directSunWindow(s: SolarInfo, facing: Facing = 'west'): SunWindow {
  if (facing === 'east') {
    return { start: s.rise, end: s.noon, label: 'восточного солнца' };
  }
  if (facing === 'south' || facing === 'north') {
    return { start: s.rise, end: s.set, label: 'прямого солнца' };
  }
  return { start: s.noon, end: s.set, label: 'западного солнца' };
}

export function fmtTimeTz(dt: Date, tz: string): string {
  return dt.toLocaleTimeString('ru-RU', {
    timeZone: validTimeZone(tz),
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function minsLocalTz(dt: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: validTimeZone(tz),
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(dt);
  const hr = Number(parts.find((x) => x.type === 'hour')?.value ?? '0');
  const min = Number(parts.find((x) => x.type === 'minute')?.value ?? '0');
  return hr * 60 + min;
}

export type SeasonName = 'лето' | 'осень' | 'зима' | 'весна';

export function season(m: number, lat: number | null = -33.87): SeasonName {
  const southern = lat === null || lat < 0;
  if (southern) {
    if ([12, 1, 2].includes(m)) return 'лето';
    if ([3, 4, 5].includes(m)) return 'осень';
    if ([6, 7, 8].includes(m)) return 'зима';
    return 'весна';
  }
  if ([6, 7, 8].includes(m)) return 'лето';
  if ([9, 10, 11].includes(m)) return 'осень';
  if ([12, 1, 2].includes(m)) return 'зима';
  return 'весна';
}

export function tNorm(
  y: number,
  m: number,
  d: number,
  settings?: Pick<GardenSettings, 'tmax' | 'lat' | 'lon'> | null
): number {
  const tmax = getTmaxCurve(settings);
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const f = (d - 15) / dim;
  const i = m - 1;
  const j = f >= 0 ? (i + 1) % 12 : (i + 11) % 12;
  const ti = tmax[i] ?? 20;
  const tj = tmax[j] ?? ti;
  return ti + (tj - ti) * Math.abs(f);
}

export function kSeason(
  y: number,
  m: number,
  d: number,
  settings?: Pick<GardenSettings, 'tmax' | 'lat' | 'lon'> | null
): number {
  const tmax = getTmaxCurve(settings);
  const minT = Math.min(...tmax);
  const maxT = Math.max(...tmax);
  const span = Math.max(0.1, maxT - minT);
  const t = tNorm(y, m, d, settings);
  return Math.pow(Math.min(1, Math.max(0, (t - minT) / span)), 0.7);
}

export function interval(
  plant: Pick<Plant, 'iv'> | null | undefined,
  k: number,
  isHome = false
): number {
  const iv0 = plant?.iv?.[0] ?? 3;
  const iv1 = plant?.iv?.[1] ?? 7;
  const su = Math.max(1, iv0 * 0.85);
  const wi = Math.max(su, iv1 * 0.75);
  if (isHome) {
    const kh = 0.25 + 0.5 * k;
    return (wi + (su - wi) * kh) * HOME_F;
  }
  return wi + (su - wi) * k;
}

export function intervalText(
  plant: Pick<Plant, 'iv'> | null | undefined,
  k: number,
  isHome = false,
  pluralFn: ((n: number, forms: readonly [string, string, string]) => string) | null = null
): string {
  const v = interval(plant, k, isHome);
  const lo = Math.max(1, Math.floor(v));
  if (v < 1.25) return 'ежедневно';
  const word = pluralFn ? pluralFn(lo + 2, ['день', 'дня', 'дней']) : 'дней';
  return `раз в ${lo}–${lo + 2} ${word}`;
}

export function nextWin(
  plant: Pick<Plant, 'iv'> | null | undefined,
  lastYmd: string,
  settings?: Pick<GardenSettings, 'tmax' | 'lat' | 'lon'> | null,
  isHome = false,
  wxd: Record<string, number> | null = null
): [string, string, string] {
  const parts = lastYmd.split('-').map(Number);
  const y = parts[0] ?? 1970;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  const lo = Math.max(1, Math.floor(interval(plant, kSeason(y, m, d, settings), isHome)));
  let n = lo;
  if (wxd && !isHome) {
    let acc = 0;
    n = 0;
    while (acc < lo - 1e-9 && n < 90) {
      n++;
      const f = wxd[addDays(lastYmd, n)];
      acc += f === undefined ? 1 : f;
    }
  }
  return [addDays(lastYmd, n), addDays(lastYmd, n + 1), addDays(lastYmd, n + 2)];
}

export function weatherFactors(
  hourly: OpenMeteoHourly | null | undefined,
  settings?: Pick<GardenSettings, 'tmax' | 'lat' | 'lon'> | null
): Record<string, number> {
  if (!hourly || !Array.isArray(hourly.time)) return {};
  const avg = (arr: readonly number[]): number =>
    arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : 0;

  const out: Record<string, number> = {};
  const byDay: Record<string, number[]> = {};
  hourly.time.forEach((t, i) => {
    const day = t.slice(0, 10);
    const list = byDay[day] ?? [];
    list.push(i);
    byDay[day] = list;
  });

  for (const [day, ix] of Object.entries(byDay)) {
    if (ix.length < 24) continue;
    const tmax = Math.max(...ix.map((i) => hourly.temperature_2m[i] ?? 0));
    const dayIx = ix.filter((i) => {
      const hr = Number((hourly.time[i] ?? '').slice(11, 13));
      return hr >= 8 && hr < 20;
    });
    if (!dayIx.length) continue;
    const rh = avg(dayIx.map((i) => hourly.relative_humidity_2m[i] ?? 60));
    const cl = avg(dayIx.map((i) => hourly.cloud_cover[i] ?? 50));
    const parts = day.split('-').map(Number);
    const y = parts[0] ?? 1970;
    const m = parts[1] ?? 1;
    const d = parts[2] ?? 1;
    const f =
      1 + 0.04 * (tmax - tNorm(y, m, d, settings)) - 0.006 * (rh - 60) - 0.003 * (cl - 50);
    out[day] = Math.round(Math.min(1.5, Math.max(0.6, f)) * 100) / 100;
  }
  return out;
}

export function feedMonths(plant: Pick<Plant, 'fertPlan' | 'feed'> | null | undefined): number[] {
  if (!plant) return [];
  if (Array.isArray(plant.fertPlan)) {
    if (!plant.fertPlan[0]) return [];
    const w = String(plant.fertPlan[1] || '');
    if (w.includes('октябрь')) return [10];
    if (w.includes('март')) return [9, 3];
    if (w.includes('января')) return [9, 1];
    return [9];
  }
  if (Array.isArray(plant.feed)) {
    return plant.feed.filter((m) => Number.isInteger(m) && m >= 1 && m <= 12);
  }
  return [];
}

export type FeedStatus = 'ok' | 'due' | 'late';

export function feedState(
  plant: Pick<Plant, 'fertPlan' | 'feed'> | null | undefined,
  feedDates: readonly string[] | undefined,
  today: { y: number; m: number },
  feedStart = '2026-09'
): FeedStatus | null {
  const ms = feedMonths(plant);
  if (!ms.length) return null;
  const ym = (y: number, m: number): string => `${y}-${pad2(m)}`;
  const cur = ym(today.y, today.m);
  const fed = Array.isArray(feedDates) ? feedDates : [];
  const prevYm = (s: string): string => {
    let y = Number(s.slice(0, 4));
    let m = Number(s.slice(5, 7)) - 1;
    if (m < 1) {
      m = 12;
      y--;
    }
    return ym(y, m);
  };
  const fedSince = (start: string): boolean => fed.some((d) => d.slice(0, 7) >= prevYm(start));
  if (ms.includes(today.m)) return fedSince(cur) ? 'ok' : 'due';
  for (let k = 1; k < 12; k++) {
    let m = today.m - k;
    let y = today.y;
    if (m < 1) {
      m += 12;
      y--;
    }
    if (ms.includes(m)) {
      const st = ym(y, m);
      if (feedStart && st < feedStart) return 'ok';
      return fedSince(st) ? 'ok' : 'late';
    }
  }
  return 'ok';
}

/**
 * Shift Northern-Hemisphere month numbers (1..12) by +6 months for Southern Hemisphere.
 */
export function shiftMonthsForHemisphere(
  months: readonly number[],
  lat: number | null
): number[] {
  const list = months.filter((m) => Number.isInteger(m) && m >= 1 && m <= 12);
  if (lat !== null && lat < 0) {
    return list.map((m) => ((m - 1 + 6) % 12) + 1).sort((a, b) => a - b);
  }
  return list.slice().sort((a, b) => a - b);
}
