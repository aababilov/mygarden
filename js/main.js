import {
  MONTHS, MONTHS_GEN, MONTHS_PREP, MON_SHORT, MON_FULL,
  esc, safeColor, safePathD, plural, pad2, ymdToUTC, utcToYmd, addDays,
  todayInTz, formatDateRu, genId
} from './ui-helpers.js';
import {
  createEmptyState, normalizeState, getActivePlants, getActiveFertilizers,
  getActiveObservations, isPlantHome, nextPlantIndex, exportHistoryJson, exportFullGardenJson
} from './state.js';
import {
  hasLocation, getTmaxCurve, getUvCurve, solar, directSunWindow,
  fmtTimeTz, minsLocalTz, season, kSeason, interval, intervalText,
  nextWin, feedMonths, feedState
} from './climate.js';
import { loadWeather } from './weather.js';
import {
  loadState, saveState, loadMeta, saveMeta, requestPersistentStorage, clearAllData
} from './idb.js';
import {
  compressImageFile, saveLocalPhoto, hydrateImages, getPhotoUrl, clearAllPhotoUrls
} from './photos.js';
import {
  importJsonData, importPhotoFiles, buildBackupZip, importBackupZip
} from './migrate.js';

/* ===================== App State ===================== */
let state = createEmptyState();
let meta = {};
let worldMap = { world: {}, contIds: {}, ruEu: '', ruAs: '', contName: {} };
let today = todayInTz(state.settings.timezone);
let view = { y: today.y, m: today.m, d: today.d };
let filter = 'all';
let histMode = loadLocalPref('histMode') || 'cal';
let wxd = null;
let weatherHtml = null;

const rodState = { hov: null, pin: null, phov: null, ppin: null, built: false };
let pendingObsFiles = []; // [{ tempId, blob, previewUrl }]
let pendingPlantSlotBlobs = { own: null, ref: null, flw: null };
let activeSlotUpload = null; // { plantId, kind }

function loadLocalPref(k) {
  try { return localStorage.getItem(`mg_${k}`); } catch { return null; }
}
function saveLocalPref(k, v) {
  try { localStorage.setItem(`mg_${k}`, v); } catch { /* ignore */ }
}

function getTodayUtc() {
  return Date.UTC(today.y, today.m - 1, today.d);
}

function refreshToday() {
  today = todayInTz(state.settings.timezone);
  if (view.m === today.m && view.y !== today.y) {
    view = { y: today.y, m: today.m, d: today.d };
  }
}

/* ===================== Status & Persistence ===================== */
function ioMsg(text, kind = '') {
  const el = document.getElementById('ioMsg');
  if (!el) return;
  el.textContent = text;
  el.dataset.kind = kind;
  clearTimeout(ioMsg._t);
  if (text) ioMsg._t = setTimeout(() => { el.textContent = ''; }, 7000);
}

function renderBackupStatus() {
  const el = document.getElementById('syncStatus');
  if (!el) return;
  const count = getActivePlants(state).length;
  if (!count) {
    el.textContent = 'Хранение: только это устройство';
    el.dataset.state = 'local';
    return;
  }
  if (meta.lastBackupAt && !meta.dirtySinceBackup) {
    const dt = new Date(meta.lastBackupAt);
    const fmt = Number.isNaN(dt.getTime())
      ? ''
      : dt.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    el.textContent = fmt ? `Локально · бэкап ${fmt}` : 'Локально · бэкап актуален';
    el.dataset.state = 'ok';
    return;
  }
  if (meta.lastBackupAt && meta.dirtySinceBackup) {
    el.textContent = 'Локально · есть изменения после бэкапа';
    el.dataset.state = 'offline';
    return;
  }
  el.textContent = 'Локально · бэкап ещё не создан';
  el.dataset.state = 'offline';
}

async function persistState({ markDirty = true } = {}) {
  await saveState(state);
  if (markDirty) {
    meta.dirtySinceBackup = true;
    await saveMeta(meta);
  }
  renderBackupStatus();
}

/* ===================== Geography & Origin Map ===================== */
function hasCountryIso(id) {
  return Boolean(worldMap.world && worldMap.world[String(id)]);
}

function natPath(plant) {
  const o = plant.origin || {};
  const countryPaths = (o.c || []).map((c) => worldMap.world[String(c)] || '').join('');
  return safePathD(countryPaths + (plant.nativePath || ''));
}

function natDots(plant, cls, r) {
  const o = plant.origin || {};
  const pts = Array.isArray(o.pt) ? o.pt : [];
  if (pts.length) {
    return pts
      .filter((q) => Array.isArray(q) && q.length >= 2)
      .map(([lo, la]) => `<circle class="${cls}" cx="${Number(lo) + 180}" cy="${85 - Number(la)}" r="${r}"/>`)
      .join('');
  }
  return '';
}

function miniMap(plant) {
  const phz = document.documentElement.classList.contains('phone');
  const o = plant.origin || {};
  const nat = natPath(plant);
  const dots = natDots(plant, 'dot', phz ? 1.6 : 5);
  let vb = '0 0 360 143';
  if (phz) {
    const pts = [];
    (o.r || []).forEach(([lo, la]) => pts.push([lo + 180, 85 - la]));
    (o.pt || []).forEach(([lo, la]) => pts.push([lo + 180, 85 - la]));
    (o.c || []).forEach((c) => {
      const n = (worldMap.world[String(c)] || '').match(/-?[\d.]+/g) || [];
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (let i = 0; i + 1 < n.length; i += 2) {
        const x = +n[i], y = +n[i + 1];
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
      if (x1 >= x0) pts.push([(x0 + x1) / 2, (y0 + y1) / 2]);
    });
    if (pts.length) {
      const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      const w = 90, h = 56;
      vb = `${Math.min(360 - w, Math.max(0, cx - w / 2)).toFixed(1)} ${Math.min(143 - h, Math.max(0, cy - h / 2)).toFixed(1)} ${w} ${h}`;
    }
  }
  return `<svg viewBox="${vb}" role="img" aria-label="Карта ареала: ${esc(o.t || plant.ru)}"><use href="#landShape" class="land"/><path class="native" d="${nat}"/>${dots}</svg>`;
}

function buildRodina(force = false) {
  const plants = getActivePlants(state);
  const body = document.getElementById('rodBody');
  if (!body) return;
  if (!plants.length) {
    document.getElementById('rodMap').innerHTML = '';
    document.getElementById('rodList').innerHTML = '';
    document.getElementById('rodCap').innerHTML = '<span>Нет растений</span>';
    return;
  }
  if (rodState.built && !force) return;
  rodState.built = true;

  const cts = Object.entries(worldMap.contIds || {}).map(([k, ids]) => {
    const base = ids.map((i) => worldMap.world[String(i)] || '').join('');
    const extra = k === 'EU' ? (worldMap.ruEu || '') : k === 'AS' ? (worldMap.ruAs || '') : '';
    return `<path class="ct" data-c="${esc(k)}" d="${safePathD(base + extra)}"/>`;
  }).join('');

  const nat = plants.map((p) => {
    const d = natPath(p);
    return d ? `<path class="native" d="${d}"/>` : '';
  }).join('');
  const dots = plants.map((p) => natDots(p, 'dot', 2.2)).join('');

  document.getElementById('rodMap').innerHTML =
    `<svg viewBox="0 0 360 143" role="img" aria-label="Карта: откуда родом растения сада"><use href="#landShape" class="land"/>${cts}${nat}${dots}<path class="sel" id="rodSel" d=""/><g id="rodSelDots"></g></svg>`;

  document.getElementById('rodList').innerHTML = plants.map((p, i) =>
    `<li><button type="button" data-id="${esc(p.id)}" title="${esc(p.ru)} — ${esc(p.origin?.t || '')}"><span class="n">${i + 1}</span><span class="t">${esc(p.ru)}</span></button></li>`
  ).join('');

  rodRender();
}

async function rodPopup(pid) {
  const pop = document.getElementById('rodPop');
  if (!pop) return;
  const plants = getActivePlants(state);
  const p = pid && plants.find((x) => x.id === pid);
  const b = pid && document.querySelector(`#rodList button[data-id="${CSS.escape(pid)}"]`);
  if (!b || !p) {
    pop.hidden = true;
    return;
  }
  const photoId = getPrimaryPhotoId(p);
  if (!photoId) {
    pop.hidden = true;
    return;
  }
  const url = await getPhotoUrl(photoId);
  if (!url) {
    pop.hidden = true;
    return;
  }
  if (pop.dataset.id !== pid || pop.dataset.photoId !== photoId) {
    pop.innerHTML = `<img src="${url}" alt="">`;
    pop.dataset.id = pid;
    pop.dataset.photoId = photoId;
  }
  pop.hidden = false;
  const wrap = pop.parentElement;
  const W = wrap.clientWidth, w = pop.offsetWidth, h = pop.offsetHeight;
  const li = b.parentElement, t = b.querySelector('.t');
  const right = li.offsetLeft + Math.min(b.offsetWidth, (t ? t.offsetLeft + t.scrollWidth : b.offsetWidth) + 8) + 6;
  const left = right + w <= W ? right : Math.max(0, li.offsetLeft - w - 6);
  pop.style.left = `${left}px`;
  pop.style.top = `${Math.max(0, li.offsetTop + li.offsetHeight / 2 - h / 2)}px`;
}

function rodRender() {
  const plants = getActivePlants(state);
  const cont = rodState.hov || rodState.pin;
  const pid = rodState.ppin || rodState.phov;
  const listEl = document.getElementById('rodList');
  if (listEl) listEl.classList.toggle('pinned', Boolean(rodState.ppin));

  document.querySelectorAll('#rodMap .ct').forEach((el) => {
    el.classList.toggle('pin', el.dataset.c === rodState.pin);
    el.classList.toggle('hov', el.dataset.c === rodState.hov && rodState.hov !== rodState.pin);
  });

  let n = 0;
  document.querySelectorAll('#rodList button').forEach((b) => {
    const p = plants.find((x) => x.id === b.dataset.id);
    const on = Boolean(cont && p && (p.cont || '').split(' ').includes(cont));
    if (on) n++;
    b.classList.toggle('on', on);
    b.classList.toggle('sel', b.dataset.id === pid);
  });

  const p = pid && plants.find((x) => x.id === pid);
  const selEl = document.getElementById('rodSel');
  const dotsEl = document.getElementById('rodSelDots');
  if (selEl) selEl.setAttribute('d', p ? natPath(p) : '');
  if (dotsEl) dotsEl.innerHTML = p ? natDots(p, 'sel', 2.6) : '';

  rodPopup(pid);

  const cap = document.getElementById('rodCap');
  if (cap) {
    cap.innerHTML = p
      ? `<span><b>${esc(p.ru)}</b> — ${esc(p.origin?.t || 'ареал не указан')}</span>`
      : cont
        ? `<span><b>${esc(worldMap.contName?.[cont] || cont)}</b> · растений: ${n}</span>`
        : '<span>Наведите или нажмите на континент или растение</span>';
  }
}

/* ===================== Today & Solar Panel ===================== */
function drawDay(s, facing, tz) {
  const ph = document.documentElement.classList.contains('phone');
  const FS = ph ? 18 : 11;
  const B = FS + 14;
  const H = B + 36 + FS;
  const svg = document.getElementById('dayline');
  if (!svg) return;
  const x0 = ph ? 54 : 30;
  const x1 = ph ? 586 : 610;
  svg.setAttribute('viewBox', `0 0 640 ${H}`);
  const X = (min) => x0 + ((x1 - x0) * min) / 1440;
  const r = minsLocalTz(s.rise, tz);
  const win = directSunWindow(s, facing);
  const ws = minsLocalTz(win.start, tz);
  const we = minsLocalTz(win.end, tz);
  const st = minsLocalTz(s.set, tz);
  const T = (x, y, c, t) =>
    `<text x="${x}" y="${y}" text-anchor="middle" font-size="${FS}" font-family="IBM Plex Mono, monospace" fill="${c}">${esc(t)}</text>`;

  let h = `<rect x="${x0}" y="${B}" width="${x1 - x0}" height="14" rx="7" fill="var(--surface-2)"/>`;
  h += `<rect x="${X(r)}" y="${B}" width="${Math.max(2, X(st) - X(r))}" height="14" rx="7" fill="var(--daylight)"/>`;
  h += `<rect x="${X(ws)}" y="${B}" width="${Math.max(2, X(we) - X(ws))}" height="14" rx="7" fill="var(--sun)"/>`;
  for (let t = 0; t <= 24; t += (ph ? 6 : 3)) {
    h += `<line x1="${X(t * 60)}" x2="${X(t * 60)}" y1="${B + 18}" y2="${B + 23}" stroke="var(--muted)" stroke-width="1"/>`;
    h += T(X(t * 60), B + 26 + FS, 'var(--muted)', `${String(t).padStart(2, '0')}:00`);
  }
  h += T(X(r), FS + 2, 'var(--ink)', fmtTimeTz(s.rise, tz));
  h += T(X(minsLocalTz(s.noon, tz)), FS + 2, 'var(--sun)', fmtTimeTz(s.noon, tz));
  h += T(X(st), FS + 2, 'var(--ink)', fmtTimeTz(s.set, tz));
  svg.innerHTML = h;
}

function renderToday() {
  const { y, m, d } = view;
  const isToday = m === today.m;
  const settings = state.settings;
  const locOk = hasLocation(settings);
  const lat = locOk ? settings.lat : -33.87;
  const tmaxCurve = getTmaxCurve(settings);
  const uvCurve = getUvCurve(settings);
  const k = kSeason(y, m, d, settings);

  document.getElementById('gardenTitle').textContent = settings.title || 'Мой Сад';
  document.title = settings.title || 'Мой Сад';
  document.getElementById('when').textContent =
    `${isToday ? 'Сегодня, ' : 'Пример: '}${d} ${MONTHS_GEN[m - 1]} · ${season(m, lat)}`;
  document.getElementById('monthOut').textContent = MONTHS[m - 1];
  document.getElementById('month').value = m;

  document.getElementById('locHint').hidden = locOk;
  document.getElementById('daylineWrap').hidden = !locOk;

  if (locOk) {
    const s = solar(y, m, d, settings.lat, settings.lon);
    const win = directSunWindow(s, settings.facing);
    const directHrs = Math.max(0, (win.end - win.start) / 36e5);
    const facts = [
      [`${fmtTimeTz(s.rise, settings.timezone)}–${fmtTimeTz(s.set, settings.timezone)}`, 'восход — закат'],
      [`${fmtTimeTz(win.start, settings.timezone)}–${fmtTimeTz(win.end, settings.timezone)}`, 'прямое солнце'],
      [`${s.dayLen.toFixed(1).replace('.', ',')}ч`, 'световой день', `${directHrs.toFixed(1).replace('.', ',')}ч`, win.label],
      [`${s.dayLen.toFixed(1).replace('.', ',')}ч`, 'световой день', null, null, 'only-wide'],
      [`${directHrs.toFixed(1).replace('.', ',')}ч`, win.label, null, null, 'only-wide'],
      [`${Math.round(s.maxAlt)}°`, 'высота солнца в полдень'],
      [`УФ ${uvCurve[m - 1]}`, 'типичный пик месяца'],
      [`${tmaxCurve[m - 1].toFixed(0)} °C`, 'средний максимум']
    ];
    document.getElementById('facts').innerHTML = facts.map((f) =>
      f[2]
        ? `<div class="fact two only-phone"><div class="half"><b>${esc(f[0])}</b><span>${esc(f[1])}</span></div><div class="half r"><b>${esc(f[2])}</b><span>${esc(f[3])}</span></div></div>`
        : `<div class="fact ${f[4] || ''}"><b>${esc(f[0])}</b><span>${esc(f[1])}</span></div>`
    ).join('');
    drawDay(s, settings.facing, settings.timezone);
  } else {
    document.getElementById('facts').innerHTML = '';
  }

  const adv = [];
  const curSeason = season(m, lat);
  if (k > 0.8) {
    adv.push(
      'Пик жары. Поливать лучше рано утром: вечерний полив на прогретом балконе быстро испаряется, а влажные листья к ночи повышают риск грибка.',
      'В жаркие дни выше 32 °C влаголюбивые растения поливают чаще, а горшки у солнечных перил полезно притенять или отодвигать вглубь.',
      'Тёмные пластиковые горшки на прямом солнце перегревают корни — светлое кашпо снижает нагрев.'
    );
  } else if (k > 0.5) {
    adv.push(
      curSeason === 'весна'
        ? 'Весна: солнце стоит выше, температура растёт, интервалы полива сокращаются. Время регулярных подкормок.'
        : 'Осень: жара спадает, испарение снижается, интервалы полива постепенно растут.'
    );
  } else if (k > 0.2) {
    adv.push(
      curSeason === 'весна' || curSeason === 'зима'
        ? 'Прохладный сезон / переход к весне: поливайте умеренно после подсыхания верхнего слоя.'
        : 'Переход к прохладному сезону: полив реже, подкормки сокращаются.'
    );
  } else {
    adv.push(
      'Зима: рост замедлен, суккуленты поливают редко. Лучше поливать днём, чтобы к холодной ночи субстрат не оставался мокрым.'
    );
  }
  document.getElementById('advice').innerHTML = adv.map((a) =>
    `<li>${a.split(/(?<=\.) /).map((t) => (t.length < 50 ? `<span class="nw">${esc(t)}</span>` : esc(t))).join(' ')}</li>`
  ).join('');

  const wxEl = document.getElementById('wx');
  if (wxEl) {
    if (weatherHtml) {
      wxEl.innerHTML = weatherHtml;
      wxEl.hidden = false;
    } else {
      wxEl.innerHTML = '';
      wxEl.hidden = true;
    }
  }
}

/* ===================== Cards & Histories ===================== */
const icon = (id, cls = '') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const SUN_TXT = ['тень', 'рассеянный свет', 'полутень, мягкое солнце', 'прямое солнце'];
const WAT_TXT = ['', 'мало, после просыхания', 'умеренно', 'обильно, не пересушивать'];

function getPrimaryPhotoId(plant) {
  const kind = plant.primaryPhotoKind || 'own';
  return plant.photos?.[kind] || plant.photos?.own || plant.photos?.ref || plant.photos?.flw || null;
}

function sunMeter(p) {
  if (p.sun === 0) return `<div class="row">${icon('shade', 'shade')}</div>`;
  let s = '';
  for (let i = 1; i <= 3; i++) s += icon('sun', i <= p.sun ? 'on' : 'off');
  return `<div class="row sun">${s}</div>`;
}

function waterMeter(p) {
  if (p.mist) return `<div class="row water">${icon('mist', 'on')}</div>`;
  let s = '';
  for (let i = 1; i <= 3; i++) s += icon('drop', i <= p.water ? 'on' : 'off');
  return `<div class="row water">${s}</div>`;
}

function photoSlotHtml(plant, kind, caption, emptyLabel) {
  const photoId = plant.photos?.[kind];
  if (kind === 'ref' && plant.noRef && !photoId) {
    return `<div class="ph none"><div>Эталонное фото<br><button class="ph-add" type="button" data-upload-slot="${esc(plant.id)}:${kind}">+ Загрузить</button></div></div>`;
  }
  if (kind === 'flw' && !photoId && !plant.bloom?.length) {
    return `<div class="ph none"><div>${icon('noflower')}<br>${esc(plant.flwNote || 'Не цветёт')}<br><button class="ph-add" type="button" data-upload-slot="${esc(plant.id)}:${kind}" style="margin-top:6px">+ Фото</button></div></div>`;
  }
  if (!photoId) {
    return `<figure class="ph is-missing">
      <button class="ph-edit" type="button" data-upload-slot="${esc(plant.id)}:${kind}">${esc(emptyLabel)}</button>
    </figure>`;
  }
  return `<figure class="ph is-missing">
    <img data-photo-id="${esc(photoId)}" alt="${esc(caption)}: ${esc(plant.ru)}" loading="lazy" decoding="async" hidden>
    <span class="ph-cap">${esc(caption)}</span>
    <button class="ph-edit" type="button" data-upload-slot="${esc(plant.id)}:${kind}" title="Заменить фото">${esc(emptyLabel)}</button>
  </figure>`;
}

function fertFig(plant) {
  const fid = plant.fertPlan?.[0];
  if (!fid) return '';
  const f = getActiveFertilizers(state).find((x) => x.id === fid);
  if (!f || !f.photoId) return '';
  return `<img class="fz-fi" data-photo-id="${esc(f.photoId)}" alt="${esc(f.name)}" title="${esc(f.name)}" loading="lazy" hidden>`;
}

function obsMiniItemHtml(o) {
  return `<div class="obs-mini">
    <div class="obs-meta">
      <span class="obs-date">${esc(formatDateRu(o.date))}</span>
      <span class="obs-tags">${(o.tags || []).map((t) => `<span class="obs-tag">${esc(t)}</span>`).join('')}</span>
      <button class="obs-del" type="button" data-del-obs="${esc(o.id)}" title="Удалить наблюдение">Удалить</button>
    </div>
    ${o.text ? `<p class="obs-text">${esc(o.text)}</p>` : ''}
    ${o.photoIds?.length ? `<div class="obs-photos">${o.photoIds.map((pid) => `<div class="obs-thumb is-missing"><img data-photo-id="${esc(pid)}" alt="Фото наблюдения" loading="lazy" hidden></div>`).join('')}</div>` : ''}
  </div>`;
}

function renderObsMiniHtml(plant) {
  const obs = getActiveObservations(state, plant.id);
  const shown = obs.slice(0, 3);
  const rest = obs.slice(3);
  const itemsHtml = shown.length
    ? `<div class="obs-mini-list">${shown.map(obsMiniItemHtml).join('')}</div>`
    : `<p class="obs-empty">Пока нет наблюдений. Нажмите «+ Заметка», чтобы добавить фото или запись.</p>`;

  const moreHtml = rest.length
    ? `<div class="obs-mini-list obs-more" hidden>${rest.map(obsMiniItemHtml).join('')}</div>
       <div class="obs-meta"><button class="btn sm" type="button" data-toggle-obs-more="${obs.length}">Показать все (${obs.length})</button></div>`
    : '';
  return `<section class="box obs">
    <div class="box-head">
      ${icon('note', 'bi')}
      <div class="status">Наблюдения${obs.length ? ` (${obs.length})` : ''}</div>
      <button class="btn sm" type="button" data-add-obs="${esc(plant.id)}" style="margin-left:auto">+ Заметка</button>
    </div>
    ${itemsHtml}
    ${moreHtml}
  </section>`;
}

function card(p, idx) {
  return `<article class="plant" id="p-${esc(p.id)}" data-id="${esc(p.id)}">
    <span class="num" aria-label="Номер ${idx + 1}">${idx + 1}</span>
    <div class="photos">
      ${photoSlotHtml(p, 'own', 'Наше фото', '+ Наше фото')}
      ${photoSlotHtml(p, 'ref', 'Эталон', '+ Эталон')}
      ${photoSlotHtml(p, 'flw', 'Цветок', '+ Цветок')}
    </div>
    <div class="body">
      <div class="names">
        <h3><button class="cfold" type="button" aria-expanded="true" aria-label="Свернуть карточку" title="Свернуть / развернуть"><span class="chev" aria-hidden="true"></span></button>${esc(p.ru)}</h3>
        <div class="en">${esc(p.en)}</div>
        <div class="lat">${esc(p.lat)}</div>
        <div class="card-actions">
          <button class="icon-btn" type="button" data-add-obs="${esc(p.id)}" title="Добавить наблюдение">${icon('camera')}Заметка</button>
          <button class="icon-btn" type="button" data-edit-plant="${esc(p.id)}" title="Редактировать растение">${icon('edit')}</button>
        </div>
      </div>
      <div class="origin">${miniMap(p)}<div><h4>Родина</h4><p>${esc(p.origin?.t || 'Не указана')}</p></div></div>
      <div class="boxes">
        <section class="box light">
          <div class="box-head"><div class="meter">${sunMeter(p)}<span class="txt">${SUN_TXT[p.sun] || SUN_TXT[2]}</span></div></div>
          ${p.light ? `<p>${esc(p.light)}</p>` : ''}
          ${p.west ? `<p class="place"><b>На балконе:</b> ${esc(p.west)}</p>` : ''}
          ${p.indoor ? `<p class="indoor">${icon('home')}<span><b class="in-lbl">В квартире:</b> можно ${esc(p.indoor)}</span></p>` : ''}
        </section>
        <section class="box water">
          <div class="box-head">
            <div class="meter">${waterMeter(p)}<span class="txt" data-wstatus></span></div>
            <button class="ffold wfold" type="button" data-hist-toggle="${esc(p.id)}" aria-expanded="false" aria-label="История полива" title="История полива"><span class="chev" aria-hidden="true"></span></button>
          </div>
          ${p.wat ? `<p>${esc(p.wat)}</p>` : ''}
          <div class="wbtns">
            <button class="water-btn" type="button" data-water="${esc(p.id)}"></button>
            <button class="home-btn" type="button" data-home="${esc(p.id)}" aria-pressed="false" title="Растение стоит дома: поливы реже">${icon('home')}Дома</button>
          </div>
        </section>
        <section class="box hist" data-hist="${esc(p.id)}" hidden>
          <div class="box-head hhead">
            <h4>История полива</h4>
            <span class="hcount"></span>
            <div class="hmode" role="group" aria-label="Вид истории">
              <button type="button" data-mode="cal">Календарь</button>
              <button type="button" data-mode="tl">Таймлайн</button>
            </div>
          </div>
          <div class="hbody"></div>
        </section>
        <section class="box bloom">
          <div class="box-head">${icon('flower', 'bi')}<div class="status" data-bstatus></div></div>
          ${p.blm ? `<p>${esc(p.blm)}</p>` : ''}
        </section>
        <section class="box feed">
          <div class="box-head">
            ${icon('feed', 'bi')}
            <div class="status" data-fstatus></div>
            ${feedMonths(p).length ? `<button class="ffold" type="button" data-fhist-toggle="${esc(p.id)}" aria-expanded="false" aria-label="История подкормки" title="История подкормки"><span class="chev" aria-hidden="true"></span></button>` : ''}
          </div>
          <p>${fertFig(p)}${esc(p.fert || '')}</p>
          <div class="fhist" data-fhist="${esc(p.id)}" hidden>
            <div class="box-head hhead"><h4>История подкормки</h4><span class="hcount"></span></div>
            <div class="hbody"></div>
          </div>
        </section>
        ${renderObsMiniHtml(p)}
      </div>
    </div>
  </article>`;
}

function lastWateredDate(id) {
  const arr = state.watering[id];
  return arr && arr.length ? arr[arr.length - 1] : null;
}

function statusFor(p) {
  const { y, m, d } = view;
  const k = kSeason(y, m, d, state.settings);
  const home = isPlantHome(state, p.id);
  const iv = interval(p, k, home);
  const lw = lastWateredDate(p.id);
  let due = null;
  if (lw) {
    const win = nextWin(p, lw, state.settings, home, wxd);
    due = Math.round((ymdToUTC(win[0]) - getTodayUtc()) / 864e5);
  }
  return {
    iv,
    k,
    lw,
    due,
    feed: feedMonths(p).includes(m),
    bloom: (p.bloom || []).includes(m)
  };
}

const daysLabel = (n) => `${n} ${plural(n, ['день', 'дня', 'дней'])}`;

function btnLabel(p, st) {
  const verb = p.mist ? 'Опрыскал' : 'Полил';
  if (st.due === null) return verb;
  if (st.due <= 0) return p.mist ? 'Пора опрыскать' : 'Пора полить';
  return `${p.mist ? 'Опрыскать' : 'Полить'} через ${daysLabel(st.due)}`;
}

function nextFeedText(p, m) {
  const ms = feedMonths(p);
  if (!ms.length) return 'Подкормка гранулами не нужна';
  for (let k = 1; k <= 12; k++) {
    const x = ((m - 1 + k) % 12) + 1;
    if (ms.includes(x)) return `Следующая подкормка в ${MONTHS_PREP[x - 1]}`;
  }
  return '';
}

function placeFrame() {
  const g = document.getElementById('calGrid');
  const f = document.getElementById('calFrame');
  if (!g || !f) return;
  const hd = g.querySelectorAll('.mh')[view.m - 1];
  if (!hd) return;
  f.style.left = `${hd.offsetLeft - 3}px`;
  f.style.width = `${hd.offsetWidth + 6}px`;
}

function renderCal() {
  const plants = getActivePlants(state);
  const m = view.m;
  const bloomingPlants = plants.filter((p) => (p.bloom || []).length > 0);
  const gridEl = document.getElementById('calGrid');
  if (!bloomingPlants.length) {
    gridEl.innerHTML = '<div style="grid-column:1/-1;color:var(--muted)">Нет растений с указанными месяцами цветения</div>';
    document.getElementById('calGalH').textContent = '';
    document.getElementById('calGal').innerHTML = '';
    return;
  }

  let h = `<div></div>${MON_SHORT.map((t, i) => `<div class="mh${i + 1 === m ? ' cur' : ''}">${t}</div>`).join('')}`;
  plants.forEach((p, i) => {
    if (!(p.bloom || []).length) return;
    const dots = (p.flowerColors || []).map((c) => `<i class="fdot" style="background:${safeColor(c)}"></i>`).join('');
    h += `<a href="#p-${esc(p.id)}" title="${esc(p.ru)}"${p.bloom.includes(m) ? ' class="bl"' : ''}><b>${String(i + 1).padStart(2, '0')}</b><span class="fdots" aria-hidden="true">${dots}</span><span class="nm">${esc(p.ru)}</span></a>`;
    for (let k = 1; k <= 12; k++) {
      h += `<div class="c${p.bloom.includes(k) ? ' on' : ''}" title="${esc(p.ru)}: ${MONTHS[k - 1]}${p.bloom.includes(k) ? ' — цветёт' : ''}"></div>`;
    }
  });
  h += '<div class="cal-frame" id="calFrame"></div>';
  gridEl.innerHTML = h;

  const bl = plants.map((p, i) => [p, i]).filter(([p]) => (p.bloom || []).includes(m) && (p.photos?.flw || getPrimaryPhotoId(p)));
  document.getElementById('calGalH').textContent = `Цветут в ${MONTHS_PREP[m - 1]} · ${bl.length}`;
  const galEl = document.getElementById('calGal');
  galEl.innerHTML = bl.map(([p, i]) => {
    const pid = p.photos?.flw || getPrimaryPhotoId(p);
    return `<a class="is-missing" href="#p-${esc(p.id)}" title="${i + 1}. ${esc(p.ru)}"><img data-photo-id="${esc(pid)}" alt="${esc(p.ru)}" loading="lazy" hidden><b>${i + 1}</b></a>`;
  }).join('');
  hydrateImages(galEl);
  placeFrame();
}

function renderDynamic() {
  renderCal();
  const plants = getActivePlants(state);
  const { m } = view;
  const cur = view.m === today.m;
  let shown = 0;

  for (const p of plants) {
    const el = document.getElementById(`p-${p.id}`);
    if (!el) continue;
    const st = statusFor(p);
    const home = isPlantHome(state, p.id);
    const isDue = cur && st.due !== null && st.due <= 0;

    const wst = el.querySelector('[data-wstatus]');
    wst.innerHTML =
      `${p.mist ? 'опрыскивание' : WAT_TXT[p.water]}, ${intervalText(p, st.k, home, plural)}` +
      (cur ? '' : ` <span style="font-weight:400;color:var(--muted)">(${MONTHS[m - 1]})</span>`) +
      (home ? ' <span class="at-home">· дома</span>' : '');

    const hb = el.querySelector('[data-home]');
    if (hb) hb.setAttribute('aria-pressed', String(home));

    const b = el.querySelector('[data-water]');
    b.textContent = btnLabel(p, st);
    b.classList.toggle('done', st.due !== null && st.due > 0);

    el.querySelector('[data-fstatus]').textContent = st.feed ? 'В этом месяце — подкармливать' : nextFeedText(p, m);
    el.querySelector('[data-bstatus]').textContent = (p.bloom || []).length
      ? (st.bloom ? 'Цветёт сейчас' : 'Сейчас не сезон')
      : (p.rare ? `Цветёт ${p.rare}` : 'Не цветёт');

    const ok =
      filter === 'all' ||
      (filter === 'due' && isDue) ||
      (filter === 'bloom' && st.bloom) ||
      (filter === 'feed' && st.feed) ||
      (filter === `sun${p.sun}`) ||
      (filter === `w${p.water}`) ||
      (filter === 'indoor' && Boolean(p.indoor));
    el.hidden = !ok;
    if (ok) shown++;
  }

  document.getElementById('count').textContent = `${shown} из ${plants.length}`;
}

/* ===================== Individual Plant Histories ===================== */
function histCalendar(p) {
  const set = new Set(state.watering[p.id] || []);
  const home = isPlantHome(state, p.id);
  let h = '<div class="hcal">';
  const nx = {};
  (state.watering[p.id] || []).filter((w) => w <= today.str).slice(-1).forEach((w) => {
    const win = nextWin(p, w, state.settings, home, wxd);
    nx[win[0]] = nx[win[0]] || 1;
    nx[win[2]] = nx[win[2]] || 1;
    nx[win[1]] = 2;
  });

  for (let back = 5; back >= 0; back--) {
    let y = today.y, m = today.m - back;
    while (m < 1) { m += 12; y--; }
    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const off = (first + 6) % 7;
    h += `<div class="hmon"><div class="hmon-t">${MON_FULL[m - 1]} ${y}</div><div class="hgrid">${['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((w) => `<i class="hw">${w}</i>`).join('')}`;
    for (let i = 0; i < off; i++) h += '<i></i>';
    for (let d = 1; d <= dim; d++) {
      const s = `${y}-${pad2(m)}-${pad2(d)}`;
      const cls = (set.has(s) ? 'on' : '') + (s === today.str ? ' tdy' : '') + (s > today.str && !nx[s] ? ' fut' : '') + (nx[s] ? ` nx${nx[s]}` : '');
      h += `<i class="hd ${cls}" title="${d} ${MONTHS_GEN[m - 1]}${set.has(s) ? ' — полив' : nx[s] ? ' — время следующего полива' : ''}">${d}</i>`;
    }
    h += '</div></div>';
  }
  return `${h}</div>`;
}

function histTimeline(p) {
  const ph = document.documentElement.classList.contains('phone');
  const D = ph ? 26 : 22, H = ph ? 88 : 74, cy = ph ? 48 : 40, r = ph ? 7.5 : 6.5, bh = ph ? 14 : 12;
  const start = addDays(today.str, -182);
  const list = (state.watering[p.id] || []).filter((s) => s >= start && s <= today.str);
  const home = isPlantHome(state, p.id);
  const lastWin = list.length ? nextWin(p, list[list.length - 1], state.settings, home, wxd)[2] : today.str;
  const end = lastWin > addDays(today.str, 7) ? lastWin : addDays(today.str, 7);
  const N = Math.round((ymdToUTC(end) - ymdToUTC(start)) / 864e5) + 1;
  const W = N * D + 20;
  const X = (s) => 10 + Math.round((ymdToUTC(s) - ymdToUTC(start)) / 864e5) * D + D / 2;

  let g = `<line x1="10" x2="${W - 10}" y1="${cy}" y2="${cy}" stroke="var(--line)" stroke-width="2"/>`;
  for (let i = 0; i < N; i++) {
    const s = addDays(start, i), x = X(s), dd = Number(s.slice(8));
    g += `<line x1="${x}" x2="${x}" y1="${cy + (dd === 1 ? -14 : -3)}" y2="${cy + 3}" stroke="var(--muted)" stroke-opacity="${dd === 1 ? .8 : .35}"/>`;
    if (dd === 1) g += `<text x="${x + 4}" y="${ph ? 16 : 14}" font-size="${ph ? 13 : 11}" fill="var(--muted)" font-family="IBM Plex Mono,monospace">${MON_FULL[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}</text>`;
    g += `<text x="${x}" y="${cy + (ph ? 28 : 24)}" text-anchor="middle" font-size="${ph ? 12 : 10}" fill="${s === today.str ? 'var(--sun)' : 'var(--muted)'}" font-family="IBM Plex Mono,monospace">${dd}</text>`;
  }
  list.slice(-1).forEach((s) => {
    const w = nextWin(p, s, state.settings, home, wxd);
    g += `<rect x="${X(w[0]) - D / 2}" y="${cy - bh / 2}" width="${3 * D}" height="${bh}" rx="${bh / 2}" fill="url(#nextGrad)"><title>Время следующего полива: ${Number(w[0].slice(8))}–${Number(w[2].slice(8))} ${MONTHS_GEN[Number(w[2].slice(5, 7)) - 1]}</title></rect>`;
  });
  g += `<line x1="${X(today.str)}" x2="${X(today.str)}" y1="${cy - 20}" y2="${cy + 14}" stroke="var(--sun)" stroke-width="2"/>`;
  list.forEach((s) => {
    g += `<circle cx="${X(s)}" cy="${cy}" r="${r}" fill="var(--water)"><title>Полив ${Number(s.slice(8))} ${MONTHS_GEN[Number(s.slice(5, 7)) - 1]}</title></circle>`;
  });
  return `<div class="htl" data-scroll-end data-today-x="${X(today.str)}"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Таймлайн поливов за 6 месяцев">${g}</svg></div>
    <div class="hleg"><span><i class="lg-dot"></i>полив</span><span><i class="lg-bar"></i>время следующего полива</span><span><i class="lg-now"></i>сегодня</span></div>`;
}

function renderHistory(el) {
  const p = getActivePlants(state).find((x) => x.id === el.dataset.hist);
  if (!p) return;
  const n = (state.watering[p.id] || []).filter((s) => s >= addDays(today.str, -182)).length;
  el.querySelector('.hbody').innerHTML = histMode === 'cal' ? histCalendar(p) : histTimeline(p);
  el.querySelector('.hcount').textContent = n ? `${n} ${plural(n, ['полив', 'полива', 'поливов'])} за 6 месяцев` : 'За 6 месяцев поливов не отмечено';
  el.querySelectorAll('.hmode button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === histMode)));
  const sc = el.querySelector('[data-scroll-end]');
  if (sc) {
    const tx = Number(sc.dataset.todayX) || sc.scrollWidth;
    sc.scrollLeft = Math.max(0, tx - sc.clientWidth * 0.72);
  }
}

function feedTimeline(p) {
  const ph = document.documentElement.classList.contains('phone');
  const M = ph ? 54 : 48, H = ph ? 88 : 74, cy = ph ? 46 : 38, r = ph ? 7.5 : 6.5, bh = ph ? 14 : 12;
  const mAdd = (y, m, k) => {
    const t = y * 12 + (m - 1) + k;
    return [Math.floor(t / 12), (t % 12) + 1];
  };
  const [sy, sm] = mAdd(today.y, today.m, -12);
  const N = 19, W = N * M + 20, X = (k) => 10 + k * M + M / 2;
  const idx = (y, m) => (y * 12 + m - 1) - (sy * 12 + sm - 1);

  let g = `<line x1="10" x2="${W - 10}" y1="${cy}" y2="${cy}" stroke="var(--line)" stroke-width="2"/>`;
  for (let k = 0; k < N; k++) {
    const [y, m] = mAdd(sy, sm, k), x0 = 10 + k * M;
    g += `<line x1="${x0}" x2="${x0}" y1="${cy + (m === 1 ? -14 : -4)}" y2="${cy + 4}" stroke="var(--muted)" stroke-opacity="${m === 1 ? .8 : .35}"/>`;
    if (m === 1 || k === 0) g += `<text x="${x0 + 4}" y="${ph ? 16 : 14}" font-size="${ph ? 13 : 11}" fill="var(--muted)" font-family="IBM Plex Sans,sans-serif">${y}</text>`;
    g += `<text x="${X(k)}" y="${cy + (ph ? 28 : 24)}" text-anchor="middle" font-size="${ph ? 12 : 10.5}" fill="${y === today.y && m === today.m ? 'var(--sun)' : 'var(--muted)'}" font-family="IBM Plex Sans,sans-serif">${MON_SHORT[m - 1]}</text>`;
  }

  const ms = feedMonths(p);
  const st = feedState(p, state.feeding[p.id], today, state.settings.feedStart);
  for (let k = 12; k < N; k++) {
    const [y, m] = mAdd(sy, sm, k);
    if (!ms.includes(m)) continue;
    if (k === 12 && st !== 'due') continue;
    g += `<rect x="${X(k) - M}" y="${cy - bh / 2}" width="${2 * M}" height="${bh}" rx="${bh / 2}" fill="url(#feedGrad)"><title>Время подкормки: ${MONTHS_GEN[m - 1]} ${y}</title></rect>`;
  }

  const dayX = X(12) - M / 2 + (M * (today.d - 1)) / new Date(Date.UTC(today.y, today.m, 0)).getUTCDate();
  g += `<line x1="${dayX}" x2="${dayX}" y1="${cy - 20}" y2="${cy + 14}" stroke="var(--sun)" stroke-width="2"/>`;

  const fedM = new Map();
  (state.feeding[p.id] || []).forEach((s) => {
    const k = idx(Number(s.slice(0, 4)), Number(s.slice(5, 7)));
    if (k >= 0 && k < N) {
      if (!fedM.has(k)) fedM.set(k, []);
      fedM.get(k).push(s);
    }
  });
  fedM.forEach((arr, k) => {
    g += `<circle cx="${X(k)}" cy="${cy}" r="${r}" fill="var(--leaf)"><title>Подкормка: ${arr.map((s) => `${Number(s.slice(8))} ${MONTHS_GEN[Number(s.slice(5, 7)) - 1]}`).join(', ')}</title></circle>`;
  });

  return `<div class="htl" data-scroll-end data-today-x="${dayX}"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Таймлайн подкормок">${g}</svg></div>
    <div class="hleg"><span><i class="lg-fdot"></i>подкормка</span><span><i class="lg-fbar"></i>время следующей подкормки</span><span><i class="lg-now"></i>сегодня</span></div>`;
}

function renderFeedHistory(el) {
  const p = getActivePlants(state).find((x) => x.id === el.dataset.fhist);
  if (!p) return;
  const n = (state.feeding[p.id] || []).filter((s) => s.slice(0, 7) >= `${today.y - 1}-${pad2(today.m)}` && s <= today.str).length;
  el.querySelector('.hbody').innerHTML = feedTimeline(p);
  el.querySelector('.hcount').textContent = n ? `${n} ${plural(n, ['подкормка', 'подкормки', 'подкормок'])} за 12 месяцев` : 'За 12 месяцев подкормок не отмечено';
  const sc = el.querySelector('[data-scroll-end]');
  if (sc) sc.scrollLeft = Math.max(0, Number(sc.dataset.todayX) - sc.clientWidth * 0.66);
}

function refreshOpenHistory() {
  document.querySelectorAll('.box.hist:not([hidden])').forEach(renderHistory);
}
function refreshOpenFeed() {
  document.querySelectorAll('.fhist:not([hidden])').forEach(renderFeedHistory);
}

/* ===================== Multi-plant Watering History Chart ===================== */
function renderWH() {
  const wrap = document.getElementById('whBody');
  if (!wrap || wrap.hidden) return;
  const plants = getActivePlants(state);
  const scroll = document.getElementById('whScroll');
  const names = document.getElementById('whNames');
  if (!plants.length) {
    scroll.innerHTML = '<div style="padding:14px;color:var(--muted)">Нет растений</div>';
    names.innerHTML = '';
    return;
  }

  const ph = document.documentElement.classList.contains('phone');
  const RH = ph ? 48 : 30, HH = ph ? 44 : 36, visible = ph ? 28 : 31;
  const grid = scroll.parentElement;
  let DW;
  if (ph) {
    const total = grid.clientWidth || 320;
    DW = Math.max(5, Math.floor((total - 135) / 31));
    grid.style.gridTemplateColumns = `${Math.max(115, total - 28 * DW)}px minmax(0,1fr)`;
  } else {
    grid.style.gridTemplateColumns = '';
    DW = Math.max(5, Math.floor((scroll.clientWidth || 640) / visible)) || 20;
  }

  const start = addDays(today.str, -182), N = 198, W = N * DW, H = HH + plants.length * RH + 4;
  const X = (s) => Math.round((ymdToUTC(s) - ymdToUTC(start)) / 864e5) * DW;
  let g = '', mi = 0, ms = start;
  for (let i = 0; i <= N; i++) {
    const s = addDays(start, i);
    if (i === N || (i > 0 && s.slice(8) === '01')) {
      const x0 = X(ms), x1 = i === N ? W : X(s);
      g += `<rect x="${x0}" y="0" width="${x1 - x0}" height="${H}" fill="${mi % 2 ? 'var(--month-alt)' : 'var(--surface)'}"/>`;
      g += `<text x="${x0 + 6}" y="${ph ? 18 : 14}" font-size="${ph ? 14 : 11.5}" font-weight="600" fill="var(--ink)" font-family="IBM Plex Sans,sans-serif">${MON_FULL[Number(ms.slice(5, 7)) - 1]}${x1 - x0 > DW * 20 ? ` ${ms.slice(0, 4)}` : ''}</text>`;
      mi++;
      ms = s;
    }
  }
  for (let i = 0; i < N; i++) {
    const s = addDays(start, i), dd = Number(s.slice(8)), x = X(s) + DW / 2;
    if (DW >= 14 || dd % 7 === 1) {
      g += `<text x="${x}" y="${HH - 8}" text-anchor="middle" font-size="${ph ? 11 : 10}" fill="var(--muted)" font-family="IBM Plex Mono,monospace">${dd}</text>`;
    }
  }
  plants.forEach((_, r) => {
    const y = HH + r * RH;
    g += `<line x1="0" x2="${W}" y1="${y + RH}" y2="${y + RH}" stroke="var(--line)" stroke-opacity=".6"/>`;
  });
  const tx = X(today.str) + DW / 2;
  g += `<line x1="${tx}" x2="${tx}" y1="${HH - 4}" y2="${H}" stroke="var(--sun)" stroke-width="2" stroke-opacity=".7"/>`;
  const rr = Math.max(2.5, Math.min(DW * 0.42, ph ? 8.5 : 7)), bh = Math.max(6, Math.min(RH * 0.5, 14));
  plants.forEach((p, r) => {
    const cy = HH + r * RH + RH / 2;
    const home = isPlantHome(state, p.id);
    (state.watering[p.id] || []).filter((s) => s <= today.str).slice(-1).forEach((s) => {
      if (s < start) return;
      const w = nextWin(p, s, state.settings, home, wxd);
      if (w[0] > addDays(start, N - 1)) return;
      g += `<rect x="${X(w[0])}" y="${cy - bh / 2}" width="${3 * DW}" height="${bh}" rx="${bh / 2}" fill="url(#nextGrad)"><title>${esc(p.ru)}: время следующего полива ${Number(w[0].slice(8))}–${Number(w[2].slice(8))} ${MONTHS_GEN[Number(w[2].slice(5, 7)) - 1]}</title></rect>`;
    });
    (state.watering[p.id] || []).forEach((s) => {
      if (s >= start && s <= today.str) {
        g += `<circle cx="${X(s) + DW / 2}" cy="${cy}" r="${rr}" fill="var(--water)"><title>${esc(p.ru)}: полив ${Number(s.slice(8))} ${MONTHS_GEN[Number(s.slice(5, 7)) - 1]}</title></circle>`;
      }
    });
  });

  scroll.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="История поливов всех растений за 6 месяцев">${g}</svg>`;
  names.style.setProperty('--rh', `${RH}px`);
  names.style.setProperty('--hh', `${HH}px`);
  names.innerHTML = plants.map((p, i) => {
    const pid = getPrimaryPhotoId(p);
    return `<a class="is-missing" href="#p-${esc(p.id)}">${pid ? `<img data-photo-id="${esc(pid)}" alt="" loading="lazy" hidden>` : ''}<b>${String(i + 1).padStart(2, '0')}</b>${esc(p.ru)}</a>`;
  }).join('');
  hydrateImages(names);
  scroll.scrollLeft = scroll.scrollWidth;
}

/* ===================== Fertilizers Dashboard ===================== */
const FST_TIP = {
  due: 'Пора удобрить в этом месяце',
  ok: 'Удобрено или время ещё не пришло',
  late: 'Месяц подкормки прошёл, отметки нет'
};

function renderFeedStatus() {
  refreshOpenFeed();
  const plantsById = new Map(getActivePlants(state).map((p) => [p.id, p]));
  document.querySelectorAll('[data-fst]').forEach((el) => {
    const p = plantsById.get(el.dataset.fst);
    if (!p) return;
    const st = feedState(p, state.feeding[p.id], today, state.settings.feedStart);
    el.className = `fst${st ? ` ${st}` : ''}`;
    el.title = st ? FST_TIP[st] : '';
    if (!st) {
      el.innerHTML = '';
    } else if (st === 'late') {
      el.innerHTML = `<svg aria-label="${esc(FST_TIP[st])}"><use href="#i-wilt"/></svg>`;
    } else {
      el.innerHTML = `<svg aria-label="${esc(FST_TIP[st])}"><use href="#i-${st === 'due' ? 'feed' : 'check'}"/></svg>`;
    }
  });
}

function fzTable(rows) {
  return `<table class="fz-t">${(rows || []).map(([a, b, sub, gap]) =>
    `<tr class="${sub ? 'sub' : ''}${gap ? ' gap' : ''}"><td>${esc(a)}</td><td>${esc(b)}</td></tr>`
  ).join('')}</table>`;
}

function buildFert() {
  const body = document.getElementById('fzBody');
  if (!body || body.hidden) return;
  const ferts = getActiveFertilizers(state);
  const fertMap = new Map(ferts.map((f) => [f.id, f]));
  const prodsEl = document.getElementById('fzProds');

  prodsEl.innerHTML = ferts.length
    ? ferts.map((f) => `<article class="fz-prod">
      <div class="fz-l">
        <span class="fz-img is-missing">${f.photoId ? `<img data-photo-id="${esc(f.photoId)}" alt="${esc(f.name)}" loading="lazy" hidden>` : ''}</span>
        <h4>${esc(f.name)}</h4>
        <p class="fz-for">${esc(f.for)}</p>
      </div>
      <div class="fz-r">
        <div class="fz-sec comp"><h5>Состав</h5>${fzTable(f.comp)}</div>
        <div class="fz-sec dose"><h5>Доза</h5>${fzTable(f.dose)}<p class="fz-when">${esc(f.when)}</p>${f.warn ? `<p class="fz-warn">${esc(f.warn)}</p>` : ''}</div>
      </div>
    </article>`).join('')
    : '<p style="color:var(--muted);margin:0">Справочник удобрений пуст (подкормки по месяцам всё равно работают).</p>';

  const plants = getActivePlants(state);
  const order = ferts.map((f) => f.id);
  const rows = plants.map((p, i) => ({
    p,
    n: i + 1,
    fid: p.fertPlan?.[0] || null,
    doseText: p.fertPlan?.[1] || (feedMonths(p).length ? `Месяцы: ${feedMonths(p).map((m) => MON_SHORT[m - 1]).join(', ')}` : 'Не требуется')
  })).sort((a, b) => {
    const ia = a.fid ? order.indexOf(a.fid) : 999;
    const ib = b.fid ? order.indexOf(b.fid) : 999;
    return (ia < 0 ? 998 : ia) - (ib < 0 ? 998 : ib) || a.n - b.n;
  });

  const fzPlantsEl = document.getElementById('fzPlants');
  fzPlantsEl.innerHTML = rows.map(({ p, n, fid, doseText }) => {
    const f = fid ? fertMap.get(fid) : null;
    const pid = getPrimaryPhotoId(p);
    const hasFeed = feedMonths(p).length > 0;
    return `<div class="fz-row">
      <img class="fz-pimg" ${pid ? `data-photo-id="${esc(pid)}"` : ''} alt="" loading="lazy" hidden>
      <a href="#p-${esc(p.id)}"><span class="n">${n}</span>${esc(p.ru)}</a>
      <span class="dz">${esc(doseText)}</span>
      <span class="fst" data-fst="${esc(p.id)}"></span>
      ${hasFeed ? `<button class="fz-add" type="button" data-fadd="${esc(p.id)}" title="Удобрил сегодня" aria-label="Отметить подкормку: ${esc(p.ru)}">+</button>` : '<span></span>'}
      ${f?.photoId ? `<span class="fz-img is-missing"><img data-photo-id="${esc(f.photoId)}" alt="${esc(f.name)}" title="${esc(f.name)}" loading="lazy" hidden></span>` : '<span class="fz-img none"></span>'}
    </div>`;
  }).join('');

  renderFeedStatus();
  hydrateImages(body);
}

/* ===================== Observations Feed ===================== */
function renderObservationsFeed() {
  const plants = getActivePlants(state);
  const plantMap = new Map(plants.map((p) => [p.id, p]));

  const pSelect = document.getElementById('obsPlantFilter');
  const prevP = pSelect.value;
  pSelect.innerHTML = `<option value="">Все растения</option>${plants.map((p) => `<option value="${esc(p.id)}">${esc(p.ru)}</option>`).join('')}`;
  if (prevP && plantMap.has(prevP)) pSelect.value = prevP;

  const filterPlant = pSelect.value;
  const filterTag = document.getElementById('obsTagFilter').value;

  const list = getActiveObservations(state).filter((o) => {
    if (filterPlant && o.plantId !== filterPlant) return false;
    if (filterTag && !(o.tags || []).includes(filterTag)) return false;
    return true;
  });

  const container = document.getElementById('obsFeedList');
  if (!list.length) {
    container.innerHTML = `<p class="obs-empty">${plants.length ? 'Пока нет наблюдений по выбранным фильтрам.' : 'Добавьте растение, чтобы вести журнал наблюдений с фото.'}</p>`;
    return;
  }

  container.innerHTML = list.slice(0, 50).map((o) => {
    const p = plantMap.get(o.plantId);
    const pName = p ? p.ru : 'Удалённое растение';
    return `<article class="obs-item">
      <div class="obs-meta">
        <span class="obs-date">${esc(formatDateRu(o.date))}</span>
        ${p ? `<a class="obs-plant-link" href="#p-${esc(p.id)}">${esc(pName)}</a>` : `<span>${esc(pName)}</span>`}
        <span class="obs-tags">${(o.tags || []).map((t) => `<span class="obs-tag">${esc(t)}</span>`).join('')}</span>
        <button class="obs-del" type="button" data-del-obs="${esc(o.id)}">Удалить</button>
      </div>
      ${o.text ? `<p class="obs-text">${esc(o.text)}</p>` : ''}
      ${o.photoIds?.length ? `<div class="obs-photos">${o.photoIds.map((pid) => `<div class="obs-thumb is-missing"><img data-photo-id="${esc(pid)}" alt="Фото наблюдения" loading="lazy" hidden></div>`).join('')}</div>` : ''}
    </article>`;
  }).join('');

  hydrateImages(container);
}

/* ===================== Master Render ===================== */
function renderPlantList() {
  const plants = getActivePlants(state);
  document.getElementById('emptyBanner').hidden = plants.length > 0;
  const listEl = document.getElementById('list');
  listEl.innerHTML = plants.map((p, i) => card(p, i)).join('');

  const cardsOpen = loadLocalPref('cardsOpen') !== '0';
  document.querySelectorAll('.plant').forEach((el) => setCardOpen(el, cardsOpen));
  const g = document.getElementById('foldAll');
  if (g) g.setAttribute('aria-expanded', String(cardsOpen));

  document.querySelectorAll('.photos').forEach((ph) => {
    if (ph.querySelector('.ph.none')) ph.classList.add('noflw');
  });

  hydrateImages(listEl);
}

function renderAll() {
  refreshToday();
  renderToday();
  renderPlantList();
  renderDynamic();
  renderFeedStatus();
  renderObservationsFeed();
  renderWH();
  buildFert();
  if (!document.getElementById('rodBody').hidden) buildRodina(true);
  renderBackupStatus();
}

function setCardOpen(el, open) {
  el.classList.toggle('collapsed', !open);
  const b = el.querySelector('.cfold');
  if (b) {
    b.setAttribute('aria-expanded', String(open));
    b.setAttribute('aria-label', open ? 'Свернуть карточку' : 'Развернуть карточку');
  }
}

function setAllOpen(open) {
  document.querySelectorAll('.plant').forEach((el) => setCardOpen(el, open));
  const g = document.getElementById('foldAll');
  if (g) {
    g.setAttribute('aria-expanded', String(open));
    g.setAttribute('aria-label', open ? 'Свернуть все карточки' : 'Развернуть все карточки');
  }
  saveLocalPref('cardsOpen', open ? '1' : '0');
}

/* ===================== Mutations ===================== */
async function markWatered(ids) {
  const valid = ids.filter(Boolean);
  if (!valid.length) return;
  for (const id of valid) {
    state.watering[id] = state.watering[id] || [];
    if (!state.watering[id].includes(today.str)) {
      state.watering[id].push(today.str);
      state.watering[id].sort();
    }
  }
  renderDynamic();
  refreshOpenHistory();
  renderWH();
  await persistState();
}

async function markFed(ids) {
  const valid = ids.filter(Boolean);
  if (!valid.length) return;
  for (const id of valid) {
    state.feeding[id] = state.feeding[id] || [];
    if (!state.feeding[id].includes(today.str)) {
      state.feeding[id].push(today.str);
      state.feeding[id].sort();
    }
  }
  renderFeedStatus();
  renderDynamic();
  await persistState();
}

async function toggleHome(id) {
  const nextVal = !isPlantHome(state, id);
  state.home[id] = { value: nextVal, updatedAt: new Date().toISOString() };
  renderDynamic();
  refreshOpenHistory();
  renderWH();
  await persistState();
}

async function deleteObservation(obsId) {
  const obs = state.observations.find((o) => o.id === obsId);
  if (!obs) return;
  if (!window.confirm('Удалить это наблюдение?')) return;
  const nowIso = new Date().toISOString();
  obs.deleted = true;
  obs.updatedAt = nowIso;
  for (const pid of obs.photoIds || []) {
    if (state.photoIndex[pid]) {
      state.photoIndex[pid].deleted = true;
      state.photoIndex[pid].updatedAt = nowIso;
    }
  }
  renderPlantList();
  renderDynamic();
  renderObservationsFeed();
  await persistState();
}

/* ===================== Modals & Forms ===================== */
function openObsModal(defaultPlantId = null) {
  const plants = getActivePlants(state);
  if (!plants.length) {
    ioMsg('Add at least one plant first', 'err');
    openPlantModal(null);
    return;
  }

  const sel = document.getElementById('obsPlant');
  sel.innerHTML = plants.map((p) => `<option value="${esc(p.id)}">${esc(p.ru)}</option>`).join('');
  if (defaultPlantId && plants.some((p) => p.id === defaultPlantId)) {
    sel.value = defaultPlantId;
  }
  document.getElementById('obsDate').value = today.str;
  document.getElementById('obsText').value = '';
  document.getElementById('obsSetMain').checked = false;
  document.querySelectorAll('#obsTags .tag-pick').forEach((b) => b.setAttribute('aria-pressed', 'false'));

  clearPendingObsPhotos();
  document.getElementById('obsModal').showModal();
}

function clearPendingObsPhotos() {
  pendingObsFiles.forEach((x) => URL.revokeObjectURL(x.previewUrl));
  pendingObsFiles = [];
  renderObsPreviews();
}

function renderObsPreviews() {
  const strip = document.getElementById('obsPreview');
  strip.innerHTML = pendingObsFiles.map((item, i) => `
    <div class="preview-item">
      <img src="${item.previewUrl}" alt="Предпросмотр">
      <button class="preview-rm" type="button" data-rm-obs-photo="${i}" aria-label="Убрать фото">&times;</button>
    </div>
  `).join('');
}

async function addObsFiles(fileList) {
  for (const file of Array.from(fileList || [])) {
    try {
      const blob = await compressImageFile(file, 1280, 0.82);
      const previewUrl = URL.createObjectURL(blob);
      pendingObsFiles.push({ tempId: genId('obs'), blob, previewUrl, name: file.name });
    } catch (err) {
      ioMsg(`Failed to process photo: ${err.message}`, 'err');
    }
  }
  renderObsPreviews();
}

function buildMonthCheckboxes(containerId, prefix) {
  const el = document.getElementById(containerId);
  el.innerHTML = MON_SHORT.map((mName, idx) => `
    <label class="month-check"><input type="checkbox" name="${prefix}" value="${idx + 1}"><span>${mName}</span></label>
  `).join('');
}

function openPlantModal(plantId = null) {
  const form = document.getElementById('plantForm');
  form.reset();
  pendingPlantSlotBlobs = { own: null, ref: null, flw: null };
  document.getElementById('pfPhotoStatus').textContent = '';

  const p = plantId ? getActivePlants(state).find((x) => x.id === plantId) : null;
  document.getElementById('plantModalTitle').textContent = p ? `Редактировать: ${p.ru}` : 'Добавить растение';
  document.getElementById('pfId').value = p ? p.id : '';
  document.getElementById('pfDeleteBtn').hidden = !p;

  document.getElementById('pfRu').value = p?.ru || '';
  document.getElementById('pfEn').value = p?.en || '';
  document.getElementById('pfLat').value = p?.lat || '';
  document.getElementById('pfCont').value = p?.cont?.split(' ')[0] || '';
  document.getElementById('pfSun').value = String(p?.sun ?? 2);
  document.getElementById('pfWater').value = String(p?.water ?? 2);
  document.getElementById('pfIvSum').value = String(p?.iv?.[0] ?? 3);
  document.getElementById('pfIvWin').value = String(p?.iv?.[1] ?? 7);
  document.getElementById('pfMist').checked = Boolean(p?.mist);
  document.getElementById('pfOriginT').value = p?.origin?.t || '';
  document.getElementById('pfLight').value = p?.light || '';
  document.getElementById('pfWat').value = p?.wat || '';
  document.getElementById('pfWest').value = p?.west || '';
  document.getElementById('pfIndoor').value = p?.indoor || '';
  document.getElementById('pfFert').value = p?.fert || '';
  document.getElementById('pfBlm').value = p?.blm || '';

  const bloomSet = new Set(p?.bloom || []);
  document.querySelectorAll('#pfBloomMonths input').forEach((cb) => {
    cb.checked = bloomSet.has(Number(cb.value));
  });
  const feedSet = new Set(p ? feedMonths(p) : []);
  document.querySelectorAll('#pfFeedMonths input').forEach((cb) => {
    cb.checked = feedSet.has(Number(cb.value));
  });

  document.getElementById('plantModal').showModal();
}

function formatLocSummary(lat, lon, tz) {
  return lat != null && lon != null
    ? `Текущее: ${lat}, ${lon} · ${tz || 'UTC'}`
    : 'Местоположение не задано';
}

function requestDeviceCoords() {
  if (!navigator.geolocation) {
    return Promise.reject(new Error('Геолокация не поддерживается этим браузером'));
  }
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Math.round(pos.coords.latitude * 100) / 100;
        const lon = Math.round(pos.coords.longitude * 100) / 100;
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
        resolve({ lat, lon, timezone });
      },
      (err) => {
        if (err.code === 1) reject(new Error('Доступ к геолокации запрещён — разрешите доступ или укажите координаты вручную'));
        else if (err.code === 2) reject(new Error('Не удалось определить местоположение устройства'));
        else if (err.code === 3) reject(new Error('Превышено время ожидания геолокации'));
        else reject(new Error(err.message || 'Ошибка геолокации'));
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 }
    );
  });
}

function coordsMovedFar(prevSettings, lat, lon) {
  if (lat == null || lon == null) return true;
  if (prevSettings.lat == null || prevSettings.lon == null) return false;
  return Math.abs(prevSettings.lat - lat) > 2 || Math.abs(prevSettings.lon - lon) > 2;
}

function applyCoordsToSettings(lat, lon, timezone) {
  const moved = coordsMovedFar(state.settings, lat, lon);
  state.settings = {
    ...state.settings,
    locationName: '',
    lat,
    lon,
    timezone: timezone || state.settings.timezone || 'UTC',
    tmax: moved ? null : state.settings.tmax,
    uv: moved ? null : state.settings.uv,
    updatedAt: new Date().toISOString()
  };
}

function openSettingsModal() {
  const s = state.settings;
  document.getElementById('cfgTitle').value = s.title || 'Мой Сад';
  document.getElementById('cfgFacing').value = s.facing || 'west';
  document.getElementById('cfgLat').value = s.lat != null ? String(s.lat) : '';
  document.getElementById('cfgLon').value = s.lon != null ? String(s.lon) : '';
  document.getElementById('cfgTimezone').value = s.timezone || 'UTC';
  document.getElementById('cfgLocSummary').textContent = formatLocSummary(s.lat, s.lon, s.timezone);
  document.getElementById('locStatus').textContent = '';
  document.getElementById('manualLocDetails').open = false;
  document.getElementById('cfgFeedStart').value = s.feedStart || '';
  document.getElementById('zipReplaceCheck').checked = false;
  document.getElementById('backupProgress').textContent = '';
  document.getElementById('importProgress').textContent = '';
  document.getElementById('settingsModal').showModal();
}

/* ===================== Setup & Listeners ===================== */
function detectLayout() {
  const ua = navigator.userAgent || '';
  const mobileUA = /Android.+Mobile|iPhone|iPod|Windows Phone/i.test(ua);
  document.documentElement.classList.toggle('phone', mobileUA || window.innerWidth <= 640);
}

function setupFold(btnId, bodyId, key, defOpen, onOpen) {
  const b = document.getElementById(btnId);
  const body = document.getElementById(bodyId);
  if (!b || !body) return;
  const v = loadLocalPref(key);
  const open = v === null ? defOpen : v === '1';
  const apply = (o) => {
    body.hidden = !o;
    b.setAttribute('aria-expanded', String(o));
    if (o && onOpen) onOpen();
  };
  apply(open);
  b.addEventListener('click', () => {
    const o = body.hidden;
    saveLocalPref(key, o ? '1' : '0');
    apply(o);
  });
}

function scrollToPlant(targetHref) {
  if (!targetHref || !targetHref.startsWith('#p-')) return;
  const el = document.getElementById(targetHref.slice(1));
  if (!el) return;
  if (el.hidden) {
    filter = 'all';
    document.querySelectorAll('.chip[data-f]').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.f === 'all')));
    renderDynamic();
  }
  el.scrollIntoView({ block: 'start' });
}

function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 1000);
}

function downloadJson(filename, obj) {
  downloadBlob(filename, new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' }));
}

async function handleExportZip({ preferShare = true } = {}) {
  const prog = document.getElementById('backupProgress');
  try {
    const { blob, filename, photoCount } = await buildBackupZip(state, (msg) => {
      if (prog) prog.textContent = msg;
      ioMsg(msg);
    });
    const zipFile = new File([blob], filename, { type: 'application/zip' });

    if (
      preferShare &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [zipFile] })
    ) {
      try {
        await navigator.share({
          files: [zipFile],
          title: state.settings.title || 'MyGarden Backup'
        });
      } catch (err) {
        if (err && err.name === 'AbortError') {
          if (prog) prog.textContent = 'Отменено';
          ioMsg('Бэкап отменён');
          return;
        }
        downloadBlob(filename, blob);
      }
    } else {
      downloadBlob(filename, blob);
    }

    meta.lastBackupAt = new Date().toISOString();
    meta.dirtySinceBackup = false;
    await saveMeta(meta);
    renderBackupStatus();

    const sizeMb = (blob.size / (1024 * 1024)).toFixed(2);
    const summary = `Бэкап создан: ${photoCount} фото, ${sizeMb} МБ`;
    if (prog) prog.textContent = summary;
    ioMsg(summary, 'ok');
  } catch (err) {
    console.warn('[zip-backup]', err);
    const msg = `ZIP backup error: ${err.message}`;
    if (prog) prog.textContent = msg;
    ioMsg(msg, 'err');
  }
}

async function handleRestoreZip(file) {
  if (!file) return;
  const prog = document.getElementById('backupProgress');
  const replace = Boolean(document.getElementById('zipReplaceCheck').checked);
  try {
    const res = await importBackupZip(state, file, {
      replace,
      onProgress: (msg) => {
        if (prog) prog.textContent = msg;
      }
    });
    state = res.state;
    rodState.built = false;
    renderAll();
    loadWeather(state.settings, today.str, (html, nextWxd) => {
      weatherHtml = html;
      wxd = nextWxd;
      renderToday();
      renderDynamic();
      refreshOpenHistory();
      renderWH();
    });
    await saveState(state);
    meta.lastBackupAt = meta.lastBackupAt || new Date().toISOString();
    meta.dirtySinceBackup = false;
    await saveMeta(meta);
    renderBackupStatus();

    const summary = `Восстановлено из ZIP: растений ${res.plantsCount}, наблюдений ${res.observationsCount}, фото ${res.photosImported}`;
    if (prog) prog.textContent = summary;
    ioMsg(summary, 'ok');
  } catch (err) {
    console.warn('[zip-restore]', err);
    const msg = `ZIP restore error: ${err.message}`;
    if (prog) prog.textContent = msg;
    ioMsg(msg, 'err');
  }
}

function setupPhotoZoomAndSwipe() {
  const isPhone = () => document.documentElement.classList.contains('phone');
  const list = document.getElementById('list');
  let t0 = null;
  let swiped = 0;
  let Z = null;

  list.addEventListener('touchstart', (e) => {
    const ph = e.target.closest('.photos');
    t0 = ph && e.touches.length === 1 ? { ph, x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  }, { passive: true });

  list.addEventListener('touchend', (e) => {
    if (!t0 || !isPhone()) return;
    const c = e.changedTouches[0];
    const dx = c.clientX - t0.x;
    const dy = c.clientY - t0.y;
    const ph = t0.ph;
    t0 = null;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.2 || ph.classList.contains('noflw')) return;
    swiped = Date.now();
    if (dx < 0) ph.appendChild(ph.firstElementChild);
    else ph.insertBefore(ph.lastElementChild, ph.firstElementChild);
  }, { passive: true });

  function closeZoom() {
    if (!Z) return;
    const z = Z;
    Z = null;
    z.img.style.transform = 'none';
    z.bg.style.opacity = '0';
    setTimeout(() => {
      z.bg.remove();
      z.img.remove();
      z.src.style.visibility = '';
    }, 230);
  }

  document.addEventListener('click', (e) => {
    if (Z) {
      e.preventDefault();
      e.stopPropagation();
      closeZoom();
      return;
    }
    if (Date.now() - swiped < 400) return;
    if (e.target.closest('.ph-edit')) return;
    const im = e.target.closest('#list .ph img, .obs-thumb img');
    if (!im || !im.getAttribute('src')) return;
    const r = im.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const s = Math.min(innerWidth / r.width, innerHeight / r.height);
    const bg = document.createElement('div');
    bg.className = 'zoom-bg';
    const c = im.cloneNode();
    c.className = 'zoom-img';
    c.removeAttribute('loading');
    c.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
    document.body.append(bg, c);
    im.style.visibility = 'hidden';
    Z = { bg, img: c, src: im };
    requestAnimationFrame(() => {
      bg.style.opacity = '1';
      const dx = (innerWidth - r.width * s) / 2 - r.left;
      const dy = (innerHeight - r.height * s) / 2 - r.top;
      c.style.transform = `translate(${dx}px,${dy}px) scale(${s})`;
    });
  }, true);

  addEventListener('scroll', () => { if (Z) closeZoom(); }, { passive: true });
}

function bindEvents() {
  // Close modals
  document.addEventListener('click', (e) => {
    const closeBtn = e.target.closest('[data-close-modal]');
    if (closeBtn) {
      document.getElementById(closeBtn.dataset.closeModal)?.close();
    }
  });

  // Top & empty actions
  document.getElementById('addPlantBtn').addEventListener('click', () => openPlantModal(null));
  document.getElementById('emptyAddPlantBtn').addEventListener('click', () => openPlantModal(null));
  document.getElementById('addObsBtn').addEventListener('click', () => openObsModal(null));
  document.getElementById('obsQuickAdd').addEventListener('click', () => openObsModal(null));
  document.getElementById('openSettingsBtn').addEventListener('click', openSettingsModal);
  document.getElementById('emptyOpenImportBtn').addEventListener('click', openSettingsModal);
  document.getElementById('locHintBtn').addEventListener('click', openSettingsModal);
  document.getElementById('locHintDetectBtn').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const { lat, lon, timezone } = await requestDeviceCoords();
      applyCoordsToSettings(lat, lon, timezone);
      weatherHtml = null;
      wxd = null;
      renderAll();
      loadWeather(state.settings, today.str, (html, nextWxd) => {
        weatherHtml = html;
        wxd = nextWxd;
        renderToday();
        renderDynamic();
        refreshOpenHistory();
        renderWH();
      });
      await persistState();
      ioMsg('Местоположение определено', 'ok');
    } catch (err) {
      ioMsg(err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('backupQuickBtn').addEventListener('click', () => handleExportZip({ preferShare: true }));

  // Month slider
  document.getElementById('month').addEventListener('input', (e) => {
    const m = Number(e.target.value);
    view = { y: today.y, m, d: m === today.m ? today.d : 15 };
    renderToday();
    renderDynamic();
  });
  document.getElementById('resetMonth').addEventListener('click', () => {
    view = { ...today };
    renderToday();
    renderDynamic();
  });

  // Filter bar
  document.querySelector('.bar').addEventListener('click', (e) => {
    const b = e.target.closest('.chip[data-f]');
    if (!b) return;
    filter = b.dataset.f;
    document.querySelectorAll('.chip[data-f]').forEach((c) => c.setAttribute('aria-pressed', String(c === b)));
    renderDynamic();
    const L = document.getElementById('list');
    if (L.getBoundingClientRect().top < 0) L.scrollIntoView({ block: 'start' });
  });

  document.getElementById('foldAll').addEventListener('click', (e) => {
    e.stopPropagation();
    setAllOpen(document.getElementById('foldAll').getAttribute('aria-expanded') !== 'true');
  });

  document.getElementById('waterAll').addEventListener('click', async (e) => {
    const vis = [...document.querySelectorAll('.plant')].filter((el) => !el.hidden).map((el) => el.dataset.id);
    const b = e.currentTarget;
    await markWatered(vis);
    b.textContent = `Отмечено: ${vis.length}`;
    setTimeout(() => { b.textContent = 'Полил'; }, 1800);
  });

  document.getElementById('feedAll').addEventListener('click', async (e) => {
    const plantsById = new Map(getActivePlants(state).map((p) => [p.id, p]));
    const vis = [...document.querySelectorAll('.plant')]
      .filter((el) => !el.hidden)
      .map((el) => el.dataset.id)
      .filter((id) => feedMonths(plantsById.get(id)).length > 0);
    const b = e.currentTarget;
    await markFed(vis);
    b.textContent = `Отмечено: ${vis.length}`;
    setTimeout(() => { b.textContent = 'Удобрил'; }, 1800);
  });

  // Plant list delegation
  document.getElementById('list').addEventListener('click', async (e) => {
    const foldBtn = e.target.closest('.names h3');
    if (foldBtn) {
      const el = foldBtn.closest('.plant');
      setCardOpen(el, el.classList.contains('collapsed'));
      return;
    }
    const w = e.target.closest('[data-water]');
    if (w) { await markWatered([w.dataset.water]); return; }

    const hb = e.target.closest('[data-home]');
    if (hb) { await toggleHome(hb.dataset.home); return; }

    const obsBtn = e.target.closest('[data-add-obs]');
    if (obsBtn) { openObsModal(obsBtn.dataset.addObs); return; }

    const editBtn = e.target.closest('[data-edit-plant]');
    if (editBtn) { openPlantModal(editBtn.dataset.editPlant); return; }

    const delObsBtn = e.target.closest('[data-del-obs]');
    if (delObsBtn) { await deleteObservation(delObsBtn.dataset.delObs); return; }

    const toggleObsMore = e.target.closest('[data-toggle-obs-more]');
    if (toggleObsMore) {
      const obsBox = toggleObsMore.closest('.box.obs');
      const more = obsBox && obsBox.querySelector('.obs-more');
      if (more) {
        more.hidden = !more.hidden;
        const total = toggleObsMore.dataset.toggleObsMore;
        toggleObsMore.textContent = more.hidden ? `Показать все (${total})` : 'Свернуть';
        if (!more.hidden) hydrateImages(more);
      }
      return;
    }

    const slotBtn = e.target.closest('[data-upload-slot]');
    if (slotBtn) {
      const [plantId, kind] = slotBtn.dataset.uploadSlot.split(':');
      activeSlotUpload = { plantId, kind };
      document.getElementById('slotPhotoInput').click();
      return;
    }

    const fh = e.target.closest('.box.feed .box-head');
    const ft = fh && fh.querySelector('[data-fhist-toggle]');
    if (ft) {
      const box = document.querySelector(`.fhist[data-fhist="${CSS.escape(ft.dataset.fhistToggle)}"]`);
      box.hidden = !box.hidden;
      ft.setAttribute('aria-expanded', String(!box.hidden));
      if (!box.hidden) renderFeedHistory(box);
      return;
    }

    const whd = e.target.closest('.box.water .box-head');
    const t = whd && whd.querySelector('[data-hist-toggle]');
    if (t) {
      const box = document.querySelector(`.box.hist[data-hist="${CSS.escape(t.dataset.histToggle)}"]`);
      box.hidden = !box.hidden;
      t.setAttribute('aria-expanded', String(!box.hidden));
      if (!box.hidden) renderHistory(box);
      return;
    }

    const m = e.target.closest('.hmode button');
    if (m) {
      histMode = m.dataset.mode;
      saveLocalPref('histMode', histMode);
      refreshOpenHistory();
    }
  });

  // Slot photo direct upload
  document.getElementById('slotPhotoInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeSlotUpload) return;
    const { plantId, kind } = activeSlotUpload;
    activeSlotUpload = null;
    const plant = state.plants.find((p) => p.id === plantId && !p.deleted);
    if (!plant) return;
    try {
      const blob = await compressImageFile(file, 1280, 0.82);
      const photoId = `${kind}_${plant.id}`;
      const saved = await saveLocalPhoto(photoId, blob, `${photoId}.jpg`);
      plant.photos = plant.photos || { own: null, ref: null, flw: null };
      plant.photos[kind] = photoId;
      if (kind === 'ref') plant.noRef = false;
      plant.updatedAt = saved.updatedAt;
      const prevIdx = state.photoIndex[photoId] || {};
      state.photoIndex[photoId] = {
        driveFileId: prevIdx.driveFileId || null,
        md5: null,
        mimeType: 'image/jpeg',
        updatedAt: saved.updatedAt,
        deleted: false
      };
      renderPlantList();
      renderDynamic();
      renderWH();
      buildFert();
      await persistState();
      ioMsg('Фото сохранено', 'ok');
    } catch (err) {
      ioMsg(`Photo error: ${err.message}`, 'err');
    }
  });

  // Links scrolling to plant cards
  ['calGrid', 'calGal', 'whNames', 'obsFeedList'].forEach((id) => {
    document.getElementById(id).addEventListener('click', async (e) => {
      const del = e.target.closest('[data-del-obs]');
      if (del) {
        await deleteObservation(del.dataset.delObs);
        return;
      }
      const a = e.target.closest('a[href^="#p-"]');
      if (a) {
        e.preventDefault();
        scrollToPlant(a.getAttribute('href'));
      }
    });
  });

  // Observations feed filters
  document.getElementById('obsPlantFilter').addEventListener('change', renderObservationsFeed);
  document.getElementById('obsTagFilter').addEventListener('change', renderObservationsFeed);

  // Fertilizers delegation
  document.getElementById('fzProds').addEventListener('click', (e) => {
    if (e.target.closest('.fz-l>.fz-img,.fz-l>h4')) {
      e.currentTarget.classList.toggle('compact');
    }
  });
  document.getElementById('fzPlants').addEventListener('click', async (e) => {
    const ad = e.target.closest('[data-fadd]');
    if (ad) {
      await markFed([ad.dataset.fadd]);
      ad.classList.add('done');
      ad.textContent = '✓';
      setTimeout(() => { ad.classList.remove('done'); ad.textContent = '+'; }, 1500);
      return;
    }
    const a = e.target.closest('a[href^="#p-"]');
    if (a) {
      e.preventDefault();
      scrollToPlant(a.getAttribute('href'));
    }
  });

  // Origin map interactions
  const rodMapEl = document.getElementById('rodMap');
  const rodListEl = document.getElementById('rodList');
  rodMapEl.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const c = e.target.closest('.ct');
    rodState.hov = c ? c.dataset.c : null;
    rodRender();
  });
  rodMapEl.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse') return;
    rodState.hov = null;
    rodRender();
  });
  rodListEl.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const b = e.target.closest('button');
    rodState.phov = b ? b.dataset.id : null;
    rodRender();
  });
  rodListEl.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse') return;
    rodState.phov = null;
    rodRender();
  });
  rodListEl.addEventListener('focusin', (e) => {
    const b = e.target.closest('button');
    if (b && b.matches(':focus-visible')) {
      rodState.phov = b.dataset.id;
      rodRender();
    }
  });
  rodListEl.addEventListener('focusout', () => {
    rodState.phov = null;
    rodRender();
  });
  document.addEventListener('click', (e) => {
    if (document.getElementById('rodBody').hidden) return;
    const c = e.target.closest('#rodMap .ct');
    const b = e.target.closest('#rodList button');
    if (c) {
      rodState.pin = c.dataset.c;
      if (e.pointerType === 'touch') rodState.hov = null;
    } else if (b) {
      rodState.ppin = rodState.ppin === b.dataset.id ? null : b.dataset.id;
      if (e.pointerType === 'touch') rodState.phov = null;
    } else {
      if (!rodState.pin && !rodState.ppin) return;
      rodState.pin = null;
      rodState.ppin = null;
    }
    rodRender();
  });

  // Observation modal
  document.getElementById('obsTags').addEventListener('click', (e) => {
    const b = e.target.closest('.tag-pick');
    if (!b) return;
    b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
  });
  document.getElementById('obsCamInput').addEventListener('change', async (e) => {
    await addObsFiles(e.target.files);
    e.target.value = '';
  });
  document.getElementById('obsGalInput').addEventListener('change', async (e) => {
    await addObsFiles(e.target.files);
    e.target.value = '';
  });
  document.getElementById('obsPreview').addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm-obs-photo]');
    if (!rm) return;
    const idx = Number(rm.dataset.rmObsPhoto);
    const [removed] = pendingObsFiles.splice(idx, 1);
    if (removed) URL.revokeObjectURL(removed.previewUrl);
    renderObsPreviews();
  });
  document.getElementById('obsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const plantId = document.getElementById('obsPlant').value;
    const date = document.getElementById('obsDate').value || today.str;
    const text = document.getElementById('obsText').value.trim();
    const tags = [...document.querySelectorAll('#obsTags .tag-pick[aria-pressed="true"]')].map((b) => b.dataset.tag);
    if (!text && !pendingObsFiles.length && !tags.length) {
      ioMsg('Add text, a tag, or a photo for the observation', 'err');
      return;
    }

    const nowIso = new Date().toISOString();
    const photoIds = [];
    for (const item of pendingObsFiles) {
      const saved = await saveLocalPhoto(item.tempId, item.blob, item.name || `${item.tempId}.jpg`);
      state.photoIndex[item.tempId] = {
        driveFileId: null,
        md5: null,
        mimeType: 'image/jpeg',
        updatedAt: saved.updatedAt,
        deleted: false
      };
      photoIds.push(item.tempId);
    }

    if (document.getElementById('obsSetMain').checked && pendingObsFiles.length > 0) {
      const plant = state.plants.find((p) => p.id === plantId && !p.deleted);
      if (plant) {
        const ownId = `own_${plant.id}`;
        const savedOwn = await saveLocalPhoto(ownId, pendingObsFiles[0].blob, `${ownId}.jpg`);
        plant.photos = plant.photos || { own: null, ref: null, flw: null };
        plant.photos.own = ownId;
        plant.updatedAt = savedOwn.updatedAt;
        const prevIdx = state.photoIndex[ownId] || {};
        state.photoIndex[ownId] = {
          driveFileId: prevIdx.driveFileId || null,
          md5: null,
          mimeType: 'image/jpeg',
          updatedAt: savedOwn.updatedAt,
          deleted: false
        };
      }
    }

    state.observations.push({
      id: genId('obs'),
      plantId,
      date,
      text,
      tags,
      photoIds,
      createdAt: nowIso,
      updatedAt: nowIso,
      deleted: false
    });

    clearPendingObsPhotos();
    document.getElementById('obsModal').close();
    renderPlantList();
    renderDynamic();
    renderObservationsFeed();
    renderWH();
    await persistState();
    ioMsg('Наблюдение добавлено', 'ok');
  });

  // Plant modal photo inputs & submit
  const bindSlotFile = (inputId, kind) => {
    document.getElementById(inputId).addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      e.target.value = '';
      if (!f) return;
      try {
        pendingPlantSlotBlobs[kind] = await compressImageFile(f, 1280, 0.82);
        const ready = Object.entries(pendingPlantSlotBlobs).filter(([, b]) => Boolean(b)).map(([k]) => k);
        document.getElementById('pfPhotoStatus').textContent = `Готовы к сохранению фото: ${ready.join(', ')}`;
      } catch (err) {
        document.getElementById('pfPhotoStatus').textContent = `Photo error: ${err.message}`;
      }
    });
  };
  bindSlotFile('pfOwnInput', 'own');
  bindSlotFile('pfRefInput', 'ref');
  bindSlotFile('pfFlwInput', 'flw');

  document.getElementById('plantForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = document.getElementById('pfId').value.trim();
    const nowIso = new Date().toISOString();
    const bloom = [...document.querySelectorAll('#pfBloomMonths input:checked')].map((cb) => Number(cb.value));
    const feed = [...document.querySelectorAll('#pfFeedMonths input:checked')].map((cb) => Number(cb.value));

    let plant = editId ? state.plants.find((p) => p.id === editId) : null;
    if (!plant) {
      const activeCount = getActivePlants(state).length;
      plant = {
        id: genId('p'),
        idx: nextPlantIndex(state),
        order: activeCount,
        photos: { own: null, ref: null, flw: null },
        flowerColors: [],
        fertPlan: null,
        primaryPhotoKind: 'own',
        nativePath: '',
        rare: '',
        flwNote: '',
        noRef: false,
        deleted: false
      };
      state.plants.push(plant);
    }

    plant.ru = document.getElementById('pfRu').value.trim();
    plant.en = document.getElementById('pfEn').value.trim();
    plant.lat = document.getElementById('pfLat').value.trim();
    plant.cont = document.getElementById('pfCont').value.trim();
    plant.sun = Number(document.getElementById('pfSun').value);
    plant.water = Number(document.getElementById('pfWater').value);
    plant.iv = [
      Math.max(0.5, Number(document.getElementById('pfIvSum').value) || 3),
      Math.max(0.5, Number(document.getElementById('pfIvWin').value) || 7)
    ];
    plant.mist = document.getElementById('pfMist').checked;
    plant.bloom = bloom;
    plant.feed = feed;
    if (plant.fertPlan && feed.length === 0) plant.fertPlan = null;
    plant.origin = { ...(plant.origin || {}), t: document.getElementById('pfOriginT').value.trim() };
    plant.light = document.getElementById('pfLight').value.trim();
    plant.wat = document.getElementById('pfWat').value.trim();
    plant.west = document.getElementById('pfWest').value.trim();
    plant.indoor = document.getElementById('pfIndoor').value.trim();
    plant.fert = document.getElementById('pfFert').value.trim();
    plant.blm = document.getElementById('pfBlm').value.trim();
    plant.updatedAt = nowIso;

    for (const kind of ['own', 'ref', 'flw']) {
      const blob = pendingPlantSlotBlobs[kind];
      if (!blob) continue;
      const photoId = `${kind}_${plant.id}`;
      const saved = await saveLocalPhoto(photoId, blob, `${photoId}.jpg`);
      plant.photos = plant.photos || { own: null, ref: null, flw: null };
      plant.photos[kind] = photoId;
      if (kind === 'ref') plant.noRef = false;
      const prevIdx = state.photoIndex[photoId] || {};
      state.photoIndex[photoId] = {
        driveFileId: prevIdx.driveFileId || null,
        md5: null,
        mimeType: 'image/jpeg',
        updatedAt: saved.updatedAt,
        deleted: false
      };
    }

    document.getElementById('plantModal').close();
    rodState.built = false;
    renderAll();
    await persistState();
    ioMsg(editId ? 'Растение обновлено' : 'Растение добавлено', 'ok');
  });

  document.getElementById('pfDeleteBtn').addEventListener('click', async () => {
    const editId = document.getElementById('pfId').value.trim();
    const plant = state.plants.find((p) => p.id === editId);
    if (!plant) return;
    if (!window.confirm(`Удалить растение «${plant.ru}»?`)) return;
    plant.deleted = true;
    plant.updatedAt = new Date().toISOString();
    document.getElementById('plantModal').close();
    rodState.built = false;
    renderAll();
    await persistState();
    ioMsg('Растение удалено', 'ok');
  });

  // Settings, ZIP Backup & Migration modal
  document.getElementById('detectLocBtn').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const status = document.getElementById('locStatus');
    btn.disabled = true;
    status.textContent = 'Определяю местоположение…';
    try {
      const { lat, lon, timezone } = await requestDeviceCoords();
      document.getElementById('cfgLat').value = String(lat);
      document.getElementById('cfgLon').value = String(lon);
      document.getElementById('cfgTimezone').value = timezone;
      document.getElementById('cfgLocSummary').textContent = formatLocSummary(lat, lon, timezone);
      status.textContent = 'Определено (нажмите «Сохранить настройки»)';
    } catch (err) {
      status.textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('clearLocBtn').addEventListener('click', () => {
    document.getElementById('cfgLat').value = '';
    document.getElementById('cfgLon').value = '';
    document.getElementById('cfgLocSummary').textContent = formatLocSummary(null, null, '');
    document.getElementById('locStatus').textContent = 'Координаты сброшены (нажмите «Сохранить настройки»)';
  });

  document.getElementById('saveSettingsBtn').addEventListener('click', async () => {
    const latRaw = document.getElementById('cfgLat').value.trim();
    const lonRaw = document.getElementById('cfgLon').value.trim();
    const lat = latRaw !== '' && Number.isFinite(Number(latRaw)) ? Number(latRaw) : null;
    const lon = lonRaw !== '' && Number.isFinite(Number(lonRaw)) ? Number(lonRaw) : null;
    const feedStart = document.getElementById('cfgFeedStart').value.trim();
    const moved = coordsMovedFar(state.settings, lat, lon);

    state.settings = {
      ...state.settings,
      title: document.getElementById('cfgTitle').value.trim() || 'Мой Сад',
      locationName: '',
      facing: document.getElementById('cfgFacing').value || 'west',
      lat,
      lon,
      timezone: document.getElementById('cfgTimezone').value.trim() || 'UTC',
      tmax: moved ? null : state.settings.tmax,
      uv: moved ? null : state.settings.uv,
      feedStart: /^\d{4}-\d{2}$/.test(feedStart) ? feedStart : state.settings.feedStart,
      updatedAt: new Date().toISOString()
    };

    weatherHtml = null;
    wxd = null;
    document.getElementById('settingsModal').close();
    renderAll();
    loadWeather(state.settings, today.str, (html, nextWxd) => {
      weatherHtml = html;
      wxd = nextWxd;
      renderToday();
      renderDynamic();
      refreshOpenHistory();
      renderWH();
    });
    await persistState();
    ioMsg('Настройки сохранены', 'ok');
  });

  document.getElementById('shareZipBtn').addEventListener('click', () => handleExportZip({ preferShare: true }));
  document.getElementById('downloadZipBtn').addEventListener('click', () => handleExportZip({ preferShare: false }));
  document.getElementById('restoreZipBtn').addEventListener('click', () => document.getElementById('impZipFile').click());
  document.getElementById('impZipFile').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    await handleRestoreZip(f);
  });

  // Import / Export
  document.getElementById('impJsonBtn').addEventListener('click', () => document.getElementById('impFile').click());
  document.getElementById('impFile').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const prog = document.getElementById('importProgress');
    try {
      const parsed = JSON.parse(await f.text());
      const res = importJsonData(state, parsed);
      state = res.state;
      rodState.built = false;
      renderAll();
      loadWeather(state.settings, today.str, (html, nextWxd) => {
        weatherHtml = html;
        wxd = nextWxd;
        renderToday();
        renderDynamic();
        refreshOpenHistory();
        renderWH();
      });
      await persistState();
      const msg = res.kind === 'garden'
        ? `Импортирован сад: растений ${res.plantsCount}, наблюдений ${res.observationsCount}`
        : `Импортирована история: добавлено ${res.added}, уже было ${res.skipped}`;
      prog.textContent = msg;
      ioMsg(msg, 'ok');
    } catch (err) {
      prog.textContent = `Import error: ${err.message}`;
      ioMsg(`Import error: ${err.message}`, 'err');
    }
  });

  const handleBulkPhotos = async (fileList) => {
    if (!fileList?.length) return;
    const prog = document.getElementById('importProgress');
    try {
      const res = await importPhotoFiles(state, fileList, (m) => { prog.textContent = m; });
      state = res.state;
      renderAll();
      await persistState();
      const msg = `Загружено фото: ${res.imported}, пропущено: ${res.skipped}`;
      prog.textContent = msg;
      ioMsg(msg, 'ok');
    } catch (err) {
      prog.textContent = `Photo import error: ${err.message}`;
      ioMsg(`Photo import error: ${err.message}`, 'err');
    }
  };

  document.getElementById('impPhotosBtn').addEventListener('click', () => document.getElementById('bulkPhotosFiles').click());
  document.getElementById('impFolderBtn').addEventListener('click', () => document.getElementById('bulkPhotosFolder').click());
  document.getElementById('bulkPhotosFiles').addEventListener('change', async (e) => {
    await handleBulkPhotos(e.target.files);
    e.target.value = '';
  });
  document.getElementById('bulkPhotosFolder').addEventListener('change', async (e) => {
    await handleBulkPhotos(e.target.files);
    e.target.value = '';
  });

  document.getElementById('expFullBtn').addEventListener('click', () => {
    downloadJson(`mygarden-backup-${today.str}.json`, exportFullGardenJson(state));
  });
  document.getElementById('expHistBtn').addEventListener('click', () => {
    downloadJson(`balcony-watering-${today.str}.json`, exportHistoryJson(state));
  });
  document.getElementById('clearDbBtn').addEventListener('click', async () => {
    if (!window.confirm('Удалить все локальные растения, историю, наблюдения и фото на этом устройстве?')) return;
    await clearAllData();
    clearAllPhotoUrls();
    state = createEmptyState();
    meta.lastBackupAt = null;
    meta.dirtySinceBackup = false;
    await saveMeta(meta);
    weatherHtml = null;
    wxd = null;
    rodState.built = false;
    renderAll();
    document.getElementById('importProgress').textContent = 'Локальная база очищена';
    ioMsg('Локальная база очищена', 'ok');
  });

  // Scroll to top button
  const toTopBtn = document.getElementById('toTop');
  const toggleTop = () => toTopBtn.classList.toggle('show', scrollY > 400);
  addEventListener('scroll', toggleTop, { passive: true });
  toggleTop();
  toTopBtn.addEventListener('click', () => scrollTo({ top: 0, behavior: 'smooth' }));

  // Resize handlers
  let whTimer;
  window.addEventListener('resize', () => {
    detectLayout();
    placeFrame();
    clearTimeout(whTimer);
    whTimer = setTimeout(renderWH, 200);
  });
}

/* ===================== Boot ===================== */
async function boot() {
  detectLayout();
  buildMonthCheckboxes('pfBloomMonths', 'pfBloom');
  buildMonthCheckboxes('pfFeedMonths', 'pfFeed');

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('[sw]', err));
  }
  requestPersistentStorage();

  try {
    const res = await fetch('./data/world-map.json');
    if (res.ok) worldMap = await res.json();
  } catch (err) {
    console.warn('[world-map]', err);
  }

  state = await loadState();
  meta = await loadMeta();
  refreshToday();
  view = { y: today.y, m: today.m, d: today.d };

  const land = Object.values(worldMap.world || {}).join('');
  document.getElementById('landShape')?.setAttribute('d', safePathD(land));

  bindEvents();
  setupPhotoZoomAndSwipe();

  setupFold('obsFold', 'obsBody', 'obsOpen', true);
  setupFold('calFold', 'calBody', 'calOpen', true, placeFrame);
  setupFold('whFold', 'whBody', 'whOpen', false, renderWH);
  setupFold('rodFold', 'rodBody', 'rodOpen', false, () => buildRodina(false));
  setupFold('fzFold', 'fzBody', 'fzOpen', false, buildFert);

  renderAll();

  loadWeather(state.settings, today.str, (html, nextWxd) => {
    weatherHtml = html;
    wxd = nextWxd;
    renderToday();
    renderDynamic();
    refreshOpenHistory();
    renderWH();
  });
}

boot();
