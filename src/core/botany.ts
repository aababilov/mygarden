import { z } from 'zod';
import { shiftMonthsForHemisphere } from './climate.js';
import type { Plant, PlantOrigin } from './types.js';

export const BotanicalCategorySchema = z.enum([
  'balcony-flower',
  'indoor-foliage',
  'herb-edible',
  'citrus-fruit',
  'succulent-cactus',
  'fern-palm',
  'climber-shrub',
  'orchid-epiphyte'
]);

export type BotanicalCategory = z.infer<typeof BotanicalCategorySchema>;

export const ContinentSchema = z.enum(['AF', 'AS', 'EU', 'NA', 'SA', 'OC']);

export type ContinentCode = z.infer<typeof ContinentSchema>;

export const BotanicalToxicitySchema = z.enum(['non-toxic', 'toxic-pets', 'toxic-all']);

export const ClassificationSchema = z.object({
  kingdom: z.string().optional(),
  phylum: z.string().optional(),
  class: z.string().optional(),
  order: z.string().optional(),
  family: z.string().optional(),
  genus: z.string().optional(),
  species: z.string().optional()
});

export const ProvenanceSchema = z.object({
  gbifKey: z.number().int().positive(),
  gbifStatus: z.string().min(1),
  powoId: z.string().optional(),
  powoNativeRegions: z.array(z.string()).optional(),
  wikidataId: z.string().optional(),
  wikiRuUrl: z.string().optional(),
  careSource: z.string().min(1),
  verifiedAt: z.string().min(1)
});

export const BotanicalSpeciesSchema = z.object({
  id: z.string().min(1),
  scientificName: z.string().min(1),
  synonyms: z.array(z.string()).optional(),
  family: z.string().min(1),
  classification: ClassificationSchema,
  ru: z.string().min(1),
  en: z.string().min(1),
  aliases: z.array(z.string()).optional(),
  category: BotanicalCategorySchema,
  origin: z.object({
    regionRu: z.string().min(1),
    regionEn: z.string().min(1),
    continent: ContinentSchema,
    countriesIso: z.array(z.string().regex(/^[A-Z]{2}$/))
  }),
  bloomMonthsNorth: z.array(z.number().int().min(1).max(12)),
  feedMonthsNorth: z.array(z.number().int().min(1).max(12)),
  isNonFlowering: z.boolean().optional(),
  sun: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  water: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  mist: z.boolean().optional(),
  iv: z.tuple([z.number().positive(), z.number().positive()]),
  indoorSuitable: z.boolean(),
  minTempC: z.number(),
  toxicity: BotanicalToxicitySchema.optional(),
  careHints: z.object({
    light: z.string().min(1),
    water: z.string().min(1),
    fert: z.string().min(1),
    bloom: z.string().min(1)
  }),
  commonPests: z.array(z.string()),
  provenance: ProvenanceSchema
});

export type BotanicalSpecies = z.infer<typeof BotanicalSpeciesSchema>;

export const BotanicalCatalogSchema = z.array(BotanicalSpeciesSchema);

export const CATEGORY_LABELS_RU: Record<BotanicalCategory, string> = {
  'balcony-flower': 'Балконные цветущие',
  'indoor-foliage': 'Комнатные лиственные',
  'herb-edible': 'Пряные травы и зелень',
  'citrus-fruit': 'Цитрусовые и плодовые',
  'succulent-cactus': 'Суккуленты и кактусы',
  'fern-palm': 'Папоротники и пальмы',
  'climber-shrub': 'Лианы и кустарники',
  'orchid-epiphyte': 'Орхидеи и эпифиты'
};

export const TOXICITY_LABELS_RU: Record<z.infer<typeof BotanicalToxicitySchema>, string> = {
  'non-toxic': 'Безопасно для питомцев',
  'toxic-pets': 'Токсично для животных',
  'toxic-all': 'Ядовито при попадании внутрь'
};

let cachedCatalog: BotanicalSpecies[] | null = null;
let inflightCatalog: Promise<BotanicalSpecies[]> | null = null;

export function normalizeQuery(s: string): string {
  return s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[×✕]/g, 'x')
    .replace(/['"«»`’.,()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripCultivar(latin: string): string {
  return latin
    .replace(/'[^']*'/g, '')
    .replace(/"[^"]*"/g, '')
    .replace(/\b(cv\.|var\.|subsp\.|ssp\.)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function loadBotanicalDb(): Promise<BotanicalSpecies[]> {
  if (cachedCatalog) return cachedCatalog;
  if (inflightCatalog) return inflightCatalog;

  inflightCatalog = fetch('./data/botanical-db.json')
    .then(async (res) => {
      if (!res.ok) return [];
      const raw = (await res.json()) as unknown;
      const parsed = BotanicalCatalogSchema.safeParse(raw);
      if (!parsed.success) {
        console.warn('[botany] invalid catalog schema', parsed.error.issues[0]);
        return [];
      }
      cachedCatalog = parsed.data;
      return parsed.data;
    })
    .catch(() => []);

  return inflightCatalog;
}

export function getSpeciesById(
  catalog: readonly BotanicalSpecies[],
  speciesId: string | null | undefined
): BotanicalSpecies | null {
  if (!speciesId) return null;
  return catalog.find((s) => s.id === speciesId) ?? null;
}

function scoreField(field: string, q: string, exactPts: number, prefixPts: number, subPts: number): number {
  const nf = normalizeQuery(field);
  if (!nf) return 0;
  if (nf === q) return exactPts;
  if (nf.startsWith(q)) return prefixPts;
  if (nf.includes(` ${q}`)) return prefixPts - 5;
  if (nf.includes(q)) return subPts;
  return 0;
}

export function searchSpecies(
  catalog: readonly BotanicalSpecies[],
  query: string,
  limit = 12
): BotanicalSpecies[] {
  const q = normalizeQuery(query);
  if (!q) return catalog.slice(0, limit);

  const tokens = q.split(' ').filter(Boolean);
  const scored: Array<{ species: BotanicalSpecies; score: number }> = [];

  for (const sp of catalog) {
    const allFields = [
      sp.ru,
      sp.en,
      sp.scientificName,
      sp.family,
      ...(sp.aliases ?? []),
      ...(sp.synonyms ?? [])
    ];
    const joined = normalizeQuery(allFields.join(' '));
    if (!tokens.every((t) => joined.includes(t))) continue;

    let best = Math.max(
      scoreField(sp.ru, q, 120, 95, 65),
      scoreField(sp.scientificName, q, 115, 90, 60),
      scoreField(sp.en, q, 110, 85, 55),
      scoreField(sp.family, q, 60, 45, 30)
    );

    for (const alias of sp.aliases ?? []) {
      best = Math.max(best, scoreField(alias, q, 100, 80, 50));
    }
    for (const syn of sp.synonyms ?? []) {
      best = Math.max(best, scoreField(syn, q, 95, 75, 45));
    }

    if (best === 0 && tokens.length > 1) {
      best = 40;
    }

    if (best > 0) {
      scored.push({ species: sp, score: best });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.species.ru.localeCompare(b.species.ru, 'ru'));
  return scored.slice(0, limit).map((x) => x.species);
}

export function matchPlantToSpecies(
  plant: Pick<Plant, 'speciesId' | 'lat' | 'en' | 'ru'>,
  catalog: readonly BotanicalSpecies[]
): BotanicalSpecies | null {
  if (plant.speciesId) {
    const direct = getSpeciesById(catalog, plant.speciesId);
    if (direct) return direct;
  }

  const latClean = normalizeQuery(stripCultivar(plant.lat || ''));
  if (latClean && latClean !== 'уточнить вид' && !latClean.endsWith(' sp')) {
    const byLat = catalog.find((sp) => {
      if (normalizeQuery(sp.scientificName) === latClean) return true;
      return (sp.synonyms ?? []).some((syn) => normalizeQuery(syn) === latClean);
    });
    if (byLat) return byLat;
  }

  const enClean = normalizeQuery(plant.en || '');
  if (enClean) {
    const byEn = catalog.find(
      (sp) =>
        normalizeQuery(sp.en) === enClean ||
        (sp.aliases ?? []).some((a) => normalizeQuery(a) === enClean)
    );
    if (byEn) return byEn;
  }

  const ruClean = normalizeQuery(plant.ru || '');
  if (ruClean) {
    const byRu = catalog.find(
      (sp) =>
        normalizeQuery(sp.ru) === ruClean ||
        (sp.aliases ?? []).some((a) => normalizeQuery(a) === ruClean)
    );
    if (byRu) return byRu;
  }

  return null;
}

export interface SpeciesPlantDefaults {
  speciesId: string;
  ru: string;
  en: string;
  lat: string;
  cont: ContinentCode;
  origin: PlantOrigin;
  sun: 0 | 1 | 2 | 3;
  water: 1 | 2 | 3;
  mist: boolean;
  iv: [number, number];
  bloom: number[];
  feed: number[];
  light: string;
  wat: string;
  fert: string;
  blm: string;
}

export function speciesToPlantDefaults(
  species: BotanicalSpecies,
  lat: number | null
): SpeciesPlantDefaults {
  return {
    speciesId: species.id,
    ru: species.ru,
    en: species.en,
    lat: species.scientificName,
    cont: species.origin.continent,
    origin: {
      t: species.origin.regionRu,
      c: species.origin.countriesIso.slice()
    },
    sun: species.sun,
    water: species.water,
    mist: Boolean(species.mist),
    iv: [species.iv[0], species.iv[1]],
    bloom: species.isNonFlowering
      ? []
      : shiftMonthsForHemisphere(species.bloomMonthsNorth, lat),
    feed: shiftMonthsForHemisphere(species.feedMonthsNorth, lat),
    light: species.careHints.light,
    wat: species.careHints.water,
    fert: species.careHints.fert,
    blm: species.careHints.bloom
  };
}
