import { hasLocation, weatherFactors } from './climate.js';
import { validTimeZone } from './ui-helpers.js';

const PARTS = [
  ['Утро', 0, 6, 11, 'avg'],
  ['День', 0, 11, 17, 'max'],
  ['Вечер', 0, 17, 22, 'avg'],
  ['Ночь', 0, 22, 30, 'min']
];

const fmtDec = (n) => (Math.round(n * 10) / 10).toString().replace('.', ',');
const avg = (arr) => arr.reduce((s, v) => s + v, 0) / arr.length;

function getCache(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function setCache(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore storage quota errors
  }
}

export function buildWeatherHtml(hourly, settings, todayStr) {
  if (!hourly || !Array.isArray(hourly.time)) return null;
  const i0 = hourly.time.findIndex((t) => t.startsWith(todayStr));
  if (i0 < 0) return null;

  const cells = PARTS.map(([name, day, a, b, mode]) => {
    const idx = [];
    for (let k = a; k < b; k++) {
      const i = i0 + day * 24 + k;
      if (i < hourly.time.length) idx.push(i);
    }
    if (!idx.length) return '';
    const temps = idx.map((i) => hourly.temperature_2m[i]);
    const t = mode === 'max' ? Math.max(...temps) : mode === 'min' ? Math.min(...temps) : avg(temps);
    const hum = avg(idx.map((i) => hourly.relative_humidity_2m[i]));
    const cl = avg(idx.map((i) => hourly.cloud_cover[i]));
    const pr = idx.reduce((s, i) => s + (hourly.precipitation?.[i] || 0), 0);
    const night = name === 'Ночь';
    const ic =
      pr >= 3 ? '🌧️' :
      pr >= 0.3 ? '🌦️' :
      cl >= 75 ? '☁️' :
      cl >= 40 ? (night ? '☁️' : '⛅') :
      cl >= 15 ? (night ? '🌙' : '🌤️') :
      (night ? '🌙' : '☀️');
    const sky =
      cl >= 75 ? 'пасмурно' :
      cl >= 40 ? 'облачно' :
      cl >= 15 ? 'малооблачно' : 'ясно';

    return `<div class="wx-c">
      <span class="ic" aria-hidden="true">${ic}</span>
      <span class="t">${name}${day ? ' (завтра)' : ''}</span>
      <span class="deg">${Math.round(t)} °C</span>
      <span class="d">
        <span>влажность <b>${Math.round(hum)} %</b></span>
        <span>осадки <b>${pr >= 0.1 ? `${fmtDec(pr)} мм` : 'нет'}</b></span>
        <span>${sky} <b>${Math.round(cl)} %</b></span>
      </span>
    </div>`;
  }).join('');

  const wxd = weatherFactors(hourly, settings);
  const f = wxd[todayStr];
  const pc = f == null ? 0 : Math.round((f - 1) * 100);
  const note =
    f == null ? '' :
    Math.abs(pc) < 5 ? 'Погода обычная для сезона — полив по графику.' :
    pc > 0
      ? `Сегодня почва сохнет примерно на ${pc} % быстрее обычного — поливы приближаются.`
      : `Сегодня почва сохнет примерно на ${-pc} % медленнее обычного — поливы отодвигаются.`;

  return {
    html: cells + (note ? `<div class="wx-msg">${note}</div>` : ''),
    wxd
  };
}

export async function loadWeather(settings, todayStr, onUpdate) {
  if (!hasLocation(settings)) {
    onUpdate(null, null);
    return;
  }

  const lat = Number(settings.lat.toFixed(3));
  const lon = Number(settings.lon.toFixed(3));
  const tz = validTimeZone(settings.timezone);
  const cacheKey = `wx_cache_${lat}_${lon}`;

  const cached = getCache(cacheKey);
  let shown = false;
  if (cached && cached.day === todayStr && cached.h) {
    const rendered = buildWeatherHtml(cached.h, settings, todayStr);
    if (rendered) {
      shown = true;
      onUpdate(rendered.html, rendered.wxd);
    }
  }

  if (shown && Date.now() - (cached.at || 0) < 3600e3) return;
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
    const data = await res.json();
    if (!data?.hourly) throw new Error('No hourly weather data');
    setCache(cacheKey, { day: todayStr, at: Date.now(), h: data.hourly });
    const rendered = buildWeatherHtml(data.hourly, settings, todayStr);
    if (rendered) {
      onUpdate(rendered.html, rendered.wxd);
    }
  } catch (err) {
    console.warn('[weather]', err);
    if (!shown) onUpdate(null, null);
  }
}
