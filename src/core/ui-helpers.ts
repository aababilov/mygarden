export const MONTHS: readonly string[] = [
  'январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
  'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'
];

export const MONTHS_GEN: readonly string[] = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабрь'
].map((m, idx) => (idx === 11 ? 'декабря' : m));

export const MONTHS_PREP: readonly string[] = [
  'январе', 'феврале', 'марте', 'апреле', 'мае', 'июне',
  'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'
];

export const MON_SHORT: readonly string[] = [
  'Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн',
  'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'
];

export const MON_FULL: readonly string[] = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
];

const ESC_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

/** Escape untrusted text before inserting into HTML strings. */
export function esc(v: unknown): string {
  if (v === null || v === undefined) return '';
  return String(v).replace(/[&<>"']/g, (ch) => ESC_MAP[ch] ?? ch);
}

/** Validate hex color string for inline styles. */
export function safeColor(c: unknown): string {
  const s = String(c ?? '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : '#79BD95';
}

/** Sanitize SVG path `d` attribute data. */
export function safePathD(d: unknown): string {
  return String(d ?? '').replace(/[^0-9A-Za-z .,\-]/g, '');
}

export function plural(n: number, forms: readonly [string, string, string]): string {
  const abs = Math.abs(n) % 100;
  const n1 = abs % 10;
  if (abs > 10 && abs < 20) return forms[2];
  if (n1 > 1 && n1 < 5) return forms[1];
  if (n1 === 1) return forms[0];
  return forms[2];
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function isYmd(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

export function ymdToUTC(s: string): number {
  const parts = String(s).split('-').map(Number);
  const y = parts[0] ?? 1970;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  return Date.UTC(y, m - 1, d);
}

export function utcToYmd(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(ymd: string, delta: number): string {
  return utcToYmd(ymdToUTC(ymd) + delta * 864e5);
}

export function validTimeZone(tz: unknown): string {
  if (!tz || typeof tz !== 'string') return 'UTC';
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

export interface YmdParts {
  y: number;
  m: number;
  d: number;
  str: string;
}

export function todayInTz(tz?: string | null): YmdParts {
  const safeTz = validTimeZone(tz);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const get = (t: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((x) => x.type === t)?.value ?? '0');
  const y = get('year');
  const m = get('month');
  const d = get('day');
  return { y, m, d, str: `${y}-${pad2(m)}-${pad2(d)}` };
}

export function formatDateRu(ymd: string): string {
  if (!isYmd(ymd)) return String(ymd || '');
  const parts = ymd.split('-').map(Number);
  const y = parts[0];
  const m = parts[1];
  const d = parts[2];
  if (!y || !m || !d) return ymd;
  const monthName = MONTHS_GEN[m - 1];
  if (!monthName) return ymd;
  return `${d} ${monthName} ${y}`;
}

export function genId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
