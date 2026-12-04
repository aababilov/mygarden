import { pad2, addDays, validTimeZone } from './ui-helpers.js';

export const HOME_F = 1.5;

const DEFAULT_TMAX_SOUTH = [26.0, 25.5, 24.0, 21.5, 18.5, 16.0, 15.5, 17.0, 19.5, 22.0, 24.0, 25.5];
const DEFAULT_TMAX_NORTH = [7.0, 8.5, 12.0, 16.0, 20.5, 24.5, 27.0, 26.5, 22.5, 17.0, 11.5, 8.0];
const DEFAULT_UV_SOUTH = [11, 10, 8, 5, 3, 2, 3, 4, 6, 8, 10, 11];
const DEFAULT_UV_NORTH = [2, 3, 4, 6, 8, 9, 9, 8, 6, 4, 2, 1];

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

export function hasLocation(settings) {
  return (
    settings &&
    typeof settings.lat === 'number' &&
    Number.isFinite(settings.lat) &&
    typeof settings.lon === 'number' &&
    Number.isFinite(settings.lon)
  );
}

export function getTmaxCurve(settings) {
  if (Array.isArray(settings?.tmax) && settings.tmax.length === 12) {
    return settings.tmax;
  }
  const lat = hasLocation(settings) ? settings.lat : -33.87;
  return lat < 0 ? DEFAULT_TMAX_SOUTH : DEFAULT_TMAX_NORTH;
}

export function getUvCurve(settings) {
  if (Array.isArray(settings?.uv) && settings.uv.length === 12) {
    return settings.uv;
  }
  const lat = hasLocation(settings) ? settings.lat : -33.87;
  return lat < 0 ? DEFAULT_UV_SOUTH : DEFAULT_UV_NORTH;
}

export function dayOfYear(y, m, d) {
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 864e5);
}

export function solar(y, m, d, lat, lon) {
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
  const t = (min) => new Date(base + min * 6e4);

  return {
    rise: t(noon - 4 * ha),
    noon: t(noon),
    set: t(noon + 4 * ha),
    maxAlt: 90 - Math.abs(lat - deg(decl)),
    dayLen: (8 * ha) / 60
  };
}

export function directSunWindow(s, facing = 'west') {
  if (facing === 'east') {
    return { start: s.rise, end: s.noon, label: 'восточного солнца' };
  }
  if (facing === 'south' || facing === 'north') {
    return { start: s.rise, end: s.set, label: 'прямого солнца' };
  }
  return { start: s.noon, end: s.set, label: 'западного солнца' };
}

export function fmtTimeTz(dt, tz) {
  return dt.toLocaleTimeString('ru-RU', {
    timeZone: validTimeZone(tz),
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function minsLocalTz(dt, tz) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: validTimeZone(tz),
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(dt);
  const hr = Number(parts.find((x) => x.type === 'hour').value);
  const min = Number(parts.find((x) => x.type === 'minute').value);
  return hr * 60 + min;
}

export function season(m, lat = -33.87) {
  const southern = lat == null || lat < 0;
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

export function tNorm(y, m, d, settings) {
  const tmax = getTmaxCurve(settings);
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const f = (d - 15) / dim;
  const i = m - 1;
  const j = f >= 0 ? (i + 1) % 12 : (i + 11) % 12;
  return tmax[i] + (tmax[j] - tmax[i]) * Math.abs(f);
}

export function kSeason(y, m, d, settings) {
  const tmax = getTmaxCurve(settings);
  const minT = Math.min(...tmax);
  const maxT = Math.max(...tmax);
  const span = Math.max(0.1, maxT - minT);
  const t = tNorm(y, m, d, settings);
  return Math.pow(Math.min(1, Math.max(0, (t - minT) / span)), 0.7);
}

export function interval(plant, k, isHome = false) {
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

export function intervalText(plant, k, isHome = false, pluralFn = null) {
  const v = interval(plant, k, isHome);
  const lo = Math.max(1, Math.floor(v));
  if (v < 1.25) return 'ежедневно';
  const word = pluralFn
    ? pluralFn(lo + 2, ['день', 'дня', 'дней'])
    : 'дней';
  return `раз в ${lo}–${lo + 2} ${word}`;
}

export function nextWin(plant, lastYmd, settings, isHome = false, wxd = null) {
  const [y, m, d] = lastYmd.split('-').map(Number);
  const lo = Math.max(1, Math.floor(interval(plant, kSeason(y, m, d, settings), isHome)));
  let n = lo;
  if (wxd && !isHome) {
    let acc = 0;
    n = 0;
    while (acc < lo - 1e-9 && n < 90) {
      n++;
      const f = wxd[addDays(lastYmd, n)];
      acc += f == null ? 1 : f;
    }
  }
  return [addDays(lastYmd, n), addDays(lastYmd, n + 1), addDays(lastYmd, n + 2)];
}

export function weatherFactors(hourly, settings) {
  if (!hourly || !Array.isArray(hourly.time)) return {};
  const avg = (arr) => arr.reduce((s, v) => s + v, 0) / arr.length;
  const out = {};
  const byDay = {};
  hourly.time.forEach((t, i) => {
    const day = t.slice(0, 10);
    (byDay[day] = byDay[day] || []).push(i);
  });
  for (const [day, ix] of Object.entries(byDay)) {
    if (ix.length < 24) continue;
    const tmax = Math.max(...ix.map((i) => hourly.temperature_2m[i]));
    const dayIx = ix.filter((i) => {
      const hr = Number(hourly.time[i].slice(11, 13));
      return hr >= 8 && hr < 20;
    });
    if (!dayIx.length) continue;
    const rh = avg(dayIx.map((i) => hourly.relative_humidity_2m[i]));
    const cl = avg(dayIx.map((i) => hourly.cloud_cover[i]));
    const [y, m, d] = day.split('-').map(Number);
    const f = 1 + 0.04 * (tmax - tNorm(y, m, d, settings)) - 0.006 * (rh - 60) - 0.003 * (cl - 50);
    out[day] = Math.round(Math.min(1.5, Math.max(0.6, f)) * 100) / 100;
  }
  return out;
}

export function feedMonths(plant) {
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

export function feedState(plant, feedDates, today, feedStart = '2026-09') {
  const ms = feedMonths(plant);
  if (!ms.length) return null;
  const ym = (y, m) => `${y}-${pad2(m)}`;
  const cur = ym(today.y, today.m);
  const fed = Array.isArray(feedDates) ? feedDates : [];
  const prevYm = (s) => {
    let y = Number(s.slice(0, 4));
    let m = Number(s.slice(5, 7)) - 1;
    if (m < 1) {
      m = 12;
      y--;
    }
    return ym(y, m);
  };
  const fedSince = (start) => fed.some((d) => d.slice(0, 7) >= prevYm(start));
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
