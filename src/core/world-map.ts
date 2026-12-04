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

export const ISO2_TO_NUMERIC: Record<string, string> = {
  // Oceania
  AU: '36', FJ: '242', NC: '540', NZ: '554', PG: '598', SB: '90', TL: '626', VU: '548',
  // South America
  AR: '32', BO: '68', BR: '76', CL: '152', CO: '170', EC: '218', FK: '238', GY: '328',
  PE: '604', PY: '600', SR: '740', UY: '858', VE: '862',
  // North & Central America
  BS: '44', BZ: '84', CA: '124', CR: '188', CU: '192', DO: '214', GL: '304', GT: '320',
  HN: '340', HT: '332', JM: '388', MX: '484', NI: '558', PA: '591', PR: '630', SV: '222',
  TT: '780', US: '840',
  // Europe
  AL: '8', AT: '40', BA: '70', BE: '56', BG: '100', BY: '112', CH: '756', CY: '196',
  CZ: '203', DE: '276', DK: '208', EE: '233', ES: '724', FI: '246', FR: '250', GB: '826',
  GR: '300', HR: '191', HU: '348', IE: '372', IS: '352', IT: '380', LT: '440', LU: '442',
  LV: '428', MD: '498', ME: '499', MK: '807', NL: '528', NO: '578', PL: '616', PT: '620',
  RO: '642', RS: '688', SE: '752', SI: '705', SK: '703', UA: '804',
  // Africa
  AO: '24', BF: '854', BI: '108', BJ: '204', BW: '72', CD: '180', CF: '140', CG: '178',
  CI: '384', CM: '120', DJ: '262', DZ: '12', EG: '818', EH: '732', ER: '232', ET: '231',
  GA: '266', GH: '288', GM: '270', GN: '324', GQ: '226', GW: '624', KE: '404', LR: '430',
  LS: '426', LY: '434', MA: '504', MG: '450', ML: '466', MR: '478', MW: '454', MZ: '508',
  NA: '516', NE: '562', NG: '566', RW: '646', SD: '729', SL: '694', SN: '686', SO: '706',
  SS: '728', SZ: '748', TD: '148', TG: '768', TN: '788', TZ: '834', UG: '800', ZA: '710',
  ZM: '894', ZW: '716',
  // Asia
  AE: '784', AF: '4', AM: '51', AZ: '31', BD: '50', BN: '96', BT: '64', CN: '156',
  GE: '268', ID: '360', IL: '376', IN: '356', IQ: '368', IR: '364', JO: '400', JP: '392',
  KG: '417', KH: '116', KP: '408', KR: '410', KW: '414', KZ: '398', LA: '418', LB: '422',
  LK: '144', MM: '104', MN: '496', MY: '458', NP: '524', OM: '512', PH: '608', PK: '586',
  PS: '275', QA: '634', SA: '682', SY: '760', TH: '764', TJ: '762', TM: '795', TR: '792',
  TW: '158', UZ: '860', VN: '704', YE: '887'
};

export function resolveCountryKey(code: unknown): string {
  if (typeof code === 'string') {
    const trimmed = code.trim();
    const mapped = ISO2_TO_NUMERIC[trimmed.toUpperCase()];
    return mapped ?? trimmed;
  }
  return String(code);
}

export function getPlantNativePath(plant: Plant, map: WorldMapData): string {
  const countries = plant.origin.c ?? [];
  const countryPaths = countries.map((c) => map.world[resolveCountryKey(c)] ?? '').join('');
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
