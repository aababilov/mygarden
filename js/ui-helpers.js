export const MONTHS = [
  'январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
  'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'
];

export const MONTHS_GEN = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'
];

export const MONTHS_PREP = [
  'январе', 'феврале', 'марте', 'апреле', 'мае', 'июне',
  'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'
];

export const MON_SHORT = [
  'Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн',
  'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'
];

export const MON_FULL = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
];

const ESC_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

/** Escape untrusted text before inserting into HTML strings. */
export function esc(v) {
  if (v === null || v === undefined) return '';
  return String(v).replace(/[&<>"']/g, (ch) => ESC_MAP[ch]);
}

/** Validate hex color string for inline styles. */
export function safeColor(c) {
  const s = String(c || '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : '#79BD95';
}

/** Sanitize SVG path `d` attribute data. */
export function safePathD(d) {
  return String(d || '').replace(/[^0-9A-Za-z .,\-]/g, '');
}

export function plural(n, forms) {
  const abs = Math.abs(n) % 100;
  const n1 = abs % 10;
  if (abs > 10 && abs < 20) return forms[2];
  if (n1 > 1 && n1 < 5) return forms[1];
  if (n1 === 1) return forms[0];
  return forms[2];
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function isYmd(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

export function ymdToUTC(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function utcToYmd(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(ymd, delta) {
  return utcToYmd(ymdToUTC(ymd) + delta * 864e5);
}

export function validTimeZone(tz) {
  if (!tz || typeof tz !== 'string') return 'UTC';
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

export function todayInTz(tz) {
  const safeTz = validTimeZone(tz);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const get = (t) => Number(parts.find((x) => x.type === t).value);
  const y = get('year');
  const m = get('month');
  const d = get('day');
  return { y, m, d, str: `${y}-${pad2(m)}-${pad2(d)}` };
}

export function formatDateRu(ymd) {
  if (!isYmd(ymd)) return String(ymd || '');
  const [y, m, d] = ymd.split('-').map(Number);
  if (!MONTHS_GEN[m - 1]) return ymd;
  return `${d} ${MONTHS_GEN[m - 1]} ${y}`;
}

export function genId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
