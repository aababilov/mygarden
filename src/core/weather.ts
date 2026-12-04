import { hasLocation, weatherFactors } from './climate.js';
import { validTimeZone } from './ui-helpers.js';
import { OpenMeteoHourlySchema, type GardenSettings, type OpenMeteoHourly } from './types.js';

const PARTS: ReadonlyArray<readonly [string, number, number, number, 'avg' | 'max' | 'min']> = [
  ['Утро', 0, 6, 11, 'avg'],
  ['День', 0, 11, 17, 'max'],
  ['Вечер', 0, 17, 22, 'avg'],
  ['Ночь', 0, 22, 30, 'min']
];

const avg = (arr: readonly number[]): number =>
  arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : 0;

export interface WeatherSlot {
  name: string;
  dayOffset: number;
  icon: string;
  tempC: number;
  humidityPct: number;
  precipMm: number;
  cloudPct: number;
  skyLabel: string;
}

export interface WeatherDaySummary {
  date: string;
  tmaxC: number;
  tminC: number;
  rhDayAvg: number;
  cloudDayAvg: number;
  precipMm: number;
  dryingFactor: number;
}

export interface WeatherSummary {
  slots: WeatherSlot[];
  dryingFactor: number | null;
  dryingPct: number;
  note: string;
  wxd: Record<string, number>;
  daily: WeatherDaySummary[];
}

interface WeatherCacheEntry {
  day: string;
  at: number;
  h: OpenMeteoHourly;
}

function getCache(key: string): WeatherCacheEntry | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const rec = parsed as Record<string, unknown>;
    const hParsed = OpenMeteoHourlySchema.safeParse(rec.h);
    if (!hParsed.success || typeof rec.day !== 'string') return null;
    return {
      day: rec.day,
      at: typeof rec.at === 'number' ? rec.at : 0,
      h: hParsed.data
    };
  } catch {
    return null;
  }
}

function setCache(key: string, val: WeatherCacheEntry): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore storage quota errors
  }
}

export function summarizeWeatherDays(
  hourly: OpenMeteoHourly | null | undefined,
  settings: Pick<GardenSettings, 'tmax' | 'lat' | 'lon'>,
  wxd?: Record<string, number>
): WeatherDaySummary[] {
  if (!hourly || !Array.isArray(hourly.time)) return [];
  const factors = wxd ?? weatherFactors(hourly, settings);
  const byDay: Record<string, number[]> = {};
  hourly.time.forEach((t, i) => {
    const day = t.slice(0, 10);
    const list = byDay[day] ?? [];
    list.push(i);
    byDay[day] = list;
  });

  const out: WeatherDaySummary[] = [];
  for (const day of Object.keys(byDay).sort()) {
    const ix = byDay[day];
    if (!ix || ix.length < 24) continue;
    const temps = ix.map((i) => hourly.temperature_2m[i] ?? 0);
    const tmaxC = Math.round(Math.max(...temps) * 10) / 10;
    const tminC = Math.round(Math.min(...temps) * 10) / 10;
    const dayIx = ix.filter((i) => {
      const hr = Number((hourly.time[i] ?? '').slice(11, 13));
      return hr >= 8 && hr < 20;
    });
    const activeIx = dayIx.length > 0 ? dayIx : ix;
    const rhDayAvg = Math.round(avg(activeIx.map((i) => hourly.relative_humidity_2m[i] ?? 60)));
    const cloudDayAvg = Math.round(avg(activeIx.map((i) => hourly.cloud_cover[i] ?? 50)));
    const precipMm =
      Math.round(ix.reduce((s, i) => s + (hourly.precipitation?.[i] ?? 0), 0) * 10) / 10;
    out.push({
      date: day,
      tmaxC,
      tminC,
      rhDayAvg,
      cloudDayAvg,
      precipMm,
      dryingFactor: factors[day] ?? 1
    });
  }
  return out;
}

export function summarizeWeather(
  hourly: OpenMeteoHourly | null | undefined,
  settings: Pick<GardenSettings, 'tmax' | 'lat' | 'lon'>,
  todayStr: string
): WeatherSummary | null {
  if (!hourly || !Array.isArray(hourly.time)) return null;
  const i0 = hourly.time.findIndex((t) => t.startsWith(todayStr));
  if (i0 < 0) return null;

  const slots: WeatherSlot[] = [];

  for (const [name, day, a, b, mode] of PARTS) {
    const idx: number[] = [];
    for (let k = a; k < b; k++) {
      const i = i0 + day * 24 + k;
      if (i < hourly.time.length) idx.push(i);
    }
    if (!idx.length) continue;

    const temps = idx.map((i) => hourly.temperature_2m[i] ?? 0);
    const t =
      mode === 'max' ? Math.max(...temps) : mode === 'min' ? Math.min(...temps) : avg(temps);
    const hum = avg(idx.map((i) => hourly.relative_humidity_2m[i] ?? 0));
    const cl = avg(idx.map((i) => hourly.cloud_cover[i] ?? 0));
    const pr = idx.reduce((s, i) => s + (hourly.precipitation?.[i] ?? 0), 0);
    const night = name === 'Ночь';

    const icon =
      pr >= 3
        ? '🌧️'
        : pr >= 0.3
          ? '🌦️'
          : cl >= 75
            ? '☁️'
            : cl >= 40
              ? night
                ? '☁️'
                : '⛅'
              : cl >= 15
                ? night
                  ? '🌙'
                  : '🌤️'
                : night
                  ? '🌙'
                  : '☀️';

    const skyLabel =
      cl >= 75
        ? 'пасмурно'
        : cl >= 40
          ? 'облачно'
          : cl >= 15
            ? 'малооблачно'
            : 'ясно';

    slots.push({
      name,
      dayOffset: day,
      icon,
      tempC: Math.round(t),
      humidityPct: Math.round(hum),
      precipMm: Math.round(pr * 10) / 10,
      cloudPct: Math.round(cl),
      skyLabel
    });
  }

  const wxd = weatherFactors(hourly, settings);
  const daily = summarizeWeatherDays(hourly, settings, wxd);
  const f = wxd[todayStr] ?? null;
  const pc = f === null ? 0 : Math.round((f - 1) * 100);
  const note =
    f === null
      ? ''
      : Math.abs(pc) < 5
        ? 'Погода обычная для сезона — полив по графику.'
        : pc > 0
          ? `Сегодня почва сохнет примерно на ${pc} % быстрее обычного — поливы приближаются.`
          : `Сегодня почва сохнет примерно на ${-pc} % медленнее обычного — поливы отодвигаются.`;

  return {
    slots,
    dryingFactor: f,
    dryingPct: pc,
    note,
    wxd,
    daily
  };
}

export async function loadWeather(
  settings: Pick<GardenSettings, 'lat' | 'lon' | 'timezone' | 'tmax'>,
  todayStr: string,
  onUpdate: (summary: WeatherSummary | null) => void
): Promise<void> {
  if (!hasLocation(settings)) {
    onUpdate(null);
    return;
  }

  const lat = Number(settings.lat.toFixed(3));
  const lon = Number(settings.lon.toFixed(3));
  const tz = validTimeZone(settings.timezone);
  const cacheKey = `wx_cache_${lat}_${lon}`;

  const cached = getCache(cacheKey);
  let shown = false;
  if (cached && cached.day === todayStr) {
    const rendered = summarizeWeather(cached.h, settings, todayStr);
    if (rendered) {
      shown = true;
      onUpdate(rendered);
    }
  }

  if (shown && cached && Date.now() - cached.at < 3600e3) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}` +
    `&longitude=${encodeURIComponent(lon)}` +
    `&hourly=temperature_2m,relative_humidity_2m,precipitation,cloud_cover` +
    `&timezone=${encodeURIComponent(tz)}&past_days=31&forecast_days=4`;

  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    const res = await fetch(url, { signal: ctl.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { hourly?: unknown };
    const hParsed = OpenMeteoHourlySchema.safeParse(data?.hourly);
    if (!hParsed.success) throw new Error('Invalid Open-Meteo hourly payload');

    setCache(cacheKey, { day: todayStr, at: Date.now(), h: hParsed.data });
    const rendered = summarizeWeather(hParsed.data, settings, todayStr);
    if (rendered) {
      onUpdate(rendered);
    }
  } catch (err) {
    console.warn('[weather]', err);
    if (!shown) onUpdate(null);
  }
}
