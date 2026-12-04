import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BotanicalCatalogSchema,
  getSpeciesById,
  matchPlantToSpecies,
  normalizeQuery,
  searchSpecies,
  speciesToPlantDefaults
} from './botany.js';
import { ISO2_TO_NUMERIC, type WorldMapData } from './world-map.js';

const catalogPath = fileURLToPath(
  new URL('../../public/data/botanical-db.json', import.meta.url)
);
const worldMapPath = fileURLToPath(
  new URL('../../public/data/world-map.json', import.meta.url)
);

const rawCatalog = JSON.parse(fs.readFileSync(catalogPath, 'utf-8')) as unknown;
const catalog = BotanicalCatalogSchema.parse(rawCatalog);
const worldMap = JSON.parse(fs.readFileSync(worldMapPath, 'utf-8')) as WorldMapData;

describe('botanical database & lookup helpers', () => {
  it('validates the full generated catalog and world-map ISO bindings', () => {
    expect(catalog.length).toBeGreaterThanOrEqual(200);
    expect(catalog.length).toBe(267);

    const ids = new Set<string>();
    const sciNames = new Set<string>();

    for (const sp of catalog) {
      expect(ids.has(sp.id)).toBe(false);
      ids.add(sp.id);

      expect(sciNames.has(sp.scientificName)).toBe(false);
      sciNames.add(sp.scientificName);

      expect(sp.origin.regionRu.length).toBeGreaterThan(0);
      expect(sp.origin.regionEn.length).toBeGreaterThan(0);
      expect(sp.classification.kingdom).toBe('Plantae');
      expect(sp.provenance.gbifKey).toBeGreaterThan(0);

      const normSci = normalizeQuery(sp.scientificName);
      for (const syn of sp.synonyms ?? []) {
        expect(normalizeQuery(syn)).not.toBe(normSci);
      }

      for (const iso2 of sp.origin.countriesIso) {
        const numericKey = ISO2_TO_NUMERIC[iso2];
        expect(numericKey).toBeDefined();
        expect(numericKey ? worldMap.world[numericKey] : undefined).toBeTruthy();
      }
    }
  });

  it('searches by Russian, ё/е normalization, Latin, hybrid, and English queries', () => {
    const monstera = searchSpecies(catalog, 'монстера', 5);
    expect(monstera.some((s) => s.id === 'monstera-deliciosa')).toBe(true);
    expect(searchSpecies(catalog, 'монстера деликатесная', 5)[0]?.id).toBe('monstera-deliciosa');

    const yoNorm = searchSpecies(catalog, 'тещин язык', 5);
    expect(yoNorm.some((s) => s.id === 'dracaena-trifasciata')).toBe(true);

    const latin = searchSpecies(catalog, 'Dicksonia antarctica', 5);
    expect(latin[0]?.id).toBe('dicksonia-antarctica');

    const hybrid = searchSpecies(catalog, 'Citrus sinensis', 8);
    expect(hybrid.some((s) => s.id === 'citrus-sinensis')).toBe(true);

    const english = searchSpecies(catalog, 'lemon', 8);
    expect(english.some((s) => s.id === 'citrus-limon')).toBe(true);
  });

  it('matches existing garden plants by speciesId, lat, en, or ru/aliases', () => {
    expect(
      matchPlantToSpecies({ speciesId: 'monstera-deliciosa', lat: '', en: '', ru: '' }, catalog)?.id
    ).toBe('monstera-deliciosa');

    expect(
      matchPlantToSpecies({ speciesId: null, lat: 'Dicksonia antarctica', en: '', ru: '' }, catalog)?.id
    ).toBe('dicksonia-antarctica');

    expect(
      matchPlantToSpecies({ speciesId: null, lat: '', en: 'Sweet Orange', ru: '' }, catalog)?.id
    ).toBe('citrus-sinensis');

    expect(
      matchPlantToSpecies({ speciesId: null, lat: '', en: '', ru: 'Тёщин язык' }, catalog)?.id
    ).toBe('dracaena-trifasciata');
  });

  it('shifts bloom and feed months for Southern Hemisphere and handles non-flowering species', () => {
    const lemon = getSpeciesById(catalog, 'citrus-limon');
    expect(lemon).not.toBeNull();
    if (lemon) {
      const north = speciesToPlantDefaults(lemon, 55.75);
      const south = speciesToPlantDefaults(lemon, -33.87);
      expect(north.bloom).toEqual(lemon.bloomMonthsNorth);
      expect(south.bloom).toEqual(
        lemon.bloomMonthsNorth.map((m) => ((m - 1 + 6) % 12) + 1).sort((a, b) => a - b)
      );
      expect(north.origin.c).toEqual(lemon.origin.countriesIso);
    }

    const fern = getSpeciesById(catalog, 'dicksonia-antarctica');
    expect(fern).not.toBeNull();
    if (fern) {
      const defaults = speciesToPlantDefaults(fern, -33.87);
      expect(defaults.bloom).toEqual([]);
      expect(defaults.cont).toBe('OC');
    }
  });
});
