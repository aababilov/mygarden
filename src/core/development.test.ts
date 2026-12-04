import { describe, expect, it } from 'vitest';
import type { BotanicalSpecies } from './botany.js';
import {
  buildIssueArcs,
  buildPlantDevelopmentSummary,
  computeBloomSummary,
  evaluateGardenHealthAlerts,
  selectComparisonPhotos
} from './development.js';
import { createEmptyState, normalizeState } from './state.js';
import type { Observation, Plant } from './types.js';
import type { WeatherDaySummary, WeatherSummary } from './weather.js';

function makePlant(overrides: Partial<Plant> = {}): Plant {
  const base = normalizeState({
    ...createEmptyState(),
    plants: [
      {
        id: 'p1',
        ru: 'Диксония антарктическая',
        en: 'Dicksonia antarctica',
        lat: 'Dicksonia antarctica',
        sun: 1,
        iv: [2, 6],
        bloom: []
      }
    ]
  }).plants[0]!;
  return { ...base, ...overrides };
}

function makeObs(overrides: Partial<Observation> & { id: string; date: string }): Observation {
  return {
    plantId: 'p1',
    text: '',
    tags: [],
    photoIds: [],
    createdAt: `${overrides.date}T10:00:00.000Z`,
    updatedAt: `${overrides.date}T10:00:00.000Z`,
    deleted: false,
    ...overrides
  };
}

function makeWeather(days: WeatherDaySummary[]): WeatherSummary {
  const wxd: Record<string, number> = {};
  for (const d of days) wxd[d.date] = d.dryingFactor;
  return {
    slots: [],
    dryingFactor: days[0]?.dryingFactor ?? null,
    dryingPct: 0,
    note: '',
    wxd,
    daily: days
  };
}

const FERN_SPECIES: BotanicalSpecies = {
  id: 'dicksonia-antarctica',
  scientificName: 'Dicksonia antarctica',
  family: 'Dicksoniaceae',
  classification: { family: 'Dicksoniaceae', genus: 'Dicksonia' },
  ru: 'Диксония антарктическая',
  en: 'Soft Tree Fern',
  category: 'fern-palm',
  origin: {
    regionRu: 'Восточная Австралия',
    regionEn: 'Eastern Australia',
    continent: 'OC',
    countriesIso: ['AU']
  },
  bloomMonthsNorth: [],
  feedMonthsNorth: [4, 6, 8],
  isNonFlowering: true,
  sun: 1,
  water: 3,
  iv: [2, 5],
  indoorSuitable: false,
  minTempC: -5,
  careHints: {
    light: 'Полутень',
    water: 'Влажно',
    fert: 'Редко',
    bloom: 'Не цветёт'
  },
  commonPests: ['мучнистый червец', 'щитовка'],
  provenance: {
    gbifKey: 2650410,
    gbifStatus: 'ACCEPTED',
    careSource: 'curated',
    verifiedAt: '2026-12-01'
  }
};

const TODAY = { y: 2026, m: 12, d: 5, str: '2026-12-05' };

describe('plant development & deterministic health engine', () => {
  it('flags stale problems at >= 14 days while keeping 13 days as active-problem', () => {
    const plant = makePlant();
    const state = normalizeState({
      ...createEmptyState(),
      settings: { lat: -33.87, lon: 151.21, facing: 'west' },
      plants: [plant]
    });

    const obs13 = [
      makeObs({
        id: 'o13',
        date: '2026-11-22',
        tags: ['проблема'],
        healthStatus: 'stressed',
        symptoms: ['сухие кончики']
      })
    ];
    const sum13 = buildPlantDevelopmentSummary(plant, state, obs13, TODAY, null, FERN_SPECIES);
    expect(sum13.alerts.some((a) => a.kind === 'active-problem')).toBe(true);
    expect(sum13.alerts.some((a) => a.kind === 'stale-problem')).toBe(false);

    const obs14 = [
      makeObs({
        id: 'o14',
        date: '2026-11-21',
        tags: ['проблема'],
        healthStatus: 'stressed',
        symptoms: ['сухие кончики']
      })
    ];
    const sum14 = buildPlantDevelopmentSummary(plant, state, obs14, TODAY, null, FERN_SPECIES);
    const stale = sum14.alerts.find((a) => a.kind === 'stale-problem');
    expect(stale).toBeDefined();
    expect(stale?.citedDates).toContain('2026-11-21');
    expect(stale?.reason).toContain('14 дн.');
  });

  it('groups explicit linkedObservationId chains and legacy unlinked arcs', () => {
    const explicitObs = [
      makeObs({
        id: 'p_root',
        date: '2026-09-06',
        tags: ['проблема'],
        healthStatus: 'stressed',
        symptoms: ['белый налёт']
      }),
      makeObs({
        id: 'p_treat',
        date: '2026-09-10',
        tags: ['обрезка'],
        linkedObservationId: 'p_root',
        text: 'Удалил старую вайю'
      }),
      makeObs({
        id: 'p_ok',
        date: '2026-10-01',
        tags: ['рост'],
        healthStatus: 'thriving',
        linkedObservationId: 'p_treat',
        symptoms: ['новые побеги']
      })
    ];

    const explicitArcs = buildIssueArcs(explicitObs, '2026-12-05');
    expect(explicitArcs).toHaveLength(1);
    expect(explicitArcs[0]?.status).toBe('resolved');
    expect(explicitArcs[0]?.entries).toHaveLength(3);
    expect(explicitArcs[0]?.isImplicit).toBe(false);
    expect(explicitArcs[0]?.daysOpen).toBe(25);

    const legacyUnlinked = [
      makeObs({
        id: 'u1',
        date: '2026-08-01',
        tags: ['проблема'],
        text: 'Старая заметка без healthStatus'
      }),
      makeObs({
        id: 'u2',
        date: '2026-08-15',
        tags: ['рост'],
        text: 'Отошло'
      }),
      makeObs({
        id: 'u3',
        date: '2026-11-28',
        tags: ['проблема'],
        text: 'Новая проблема'
      })
    ];
    const implicitArcs = buildIssueArcs(legacyUnlinked, '2026-12-05');
    expect(implicitArcs).toHaveLength(2);
    expect(implicitArcs[0]?.id).toBe('u3');
    expect(implicitArcs[0]?.status).toBe('open');
    expect(implicitArcs[1]?.id).toBe('u1');
    expect(implicitArcs[1]?.status).toBe('resolved');
  });

  it('triggers heat-uv-shade alert for outdoor west fern and suppresses indoors or for sun plants', () => {
    const fern = makePlant({ id: 'fern', sun: 1 });
    const citrus = makePlant({
      id: 'cit',
      ru: 'Лимон',
      en: 'Lemon',
      lat: 'Citrus limon',
      sun: 3
    });
    const weather = makeWeather([
      {
        date: '2026-12-05',
        tmaxC: 28.5,
        tminC: 19,
        rhDayAvg: 45,
        cloudDayAvg: 15,
        precipMm: 0,
        dryingFactor: 1.25
      }
    ]);

    const outdoorState = normalizeState({
      ...createEmptyState(),
      settings: { lat: -33.87, lon: 151.21, facing: 'west' },
      plants: [fern, citrus],
      watering: { fern: ['2026-12-05'], cit: ['2026-12-05'] }
    });

    const alertsOutdoor = evaluateGardenHealthAlerts(
      outdoorState,
      [fern, citrus],
      [],
      TODAY,
      weather,
      [FERN_SPECIES]
    );
    expect(alertsOutdoor.some((a) => a.plantId === 'fern' && a.kind === 'heat-uv-shade')).toBe(true);
    expect(alertsOutdoor.some((a) => a.plantId === 'cit' && a.kind === 'heat-uv-shade')).toBe(false);

    const indoorState = normalizeState({
      ...outdoorState,
      home: { fern: { value: true, updatedAt: '2026-12-01T00:00:00.000Z' } }
    });
    const alertsIndoor = evaluateGardenHealthAlerts(
      indoorState,
      [fern],
      [],
      TODAY,
      weather,
      [FERN_SPECIES]
    );
    expect(alertsIndoor.some((a) => a.kind === 'heat-uv-shade')).toBe(false);
  });

  it('detects overwatering risk in cool/humid conditions and water-stress in hot overdue gaps', () => {
    const succulent = makePlant({ id: 'suc', ru: 'Крассула', iv: [7, 14], sun: 3 });
    const coolDays: WeatherDaySummary[] = Array.from({ length: 7 }, (_, i) => ({
      date: `2026-11-${String(29 + i).padStart(2, '0')}`.replace('2026-11-31', '2026-12-01'),
      tmaxC: 17,
      tminC: 12,
      rhDayAvg: 85,
      cloudDayAvg: 85,
      precipMm: 4,
      dryingFactor: 0.72
    }));
    // Use exact sequential dates
    const exactCoolDays: WeatherDaySummary[] = [
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05'
    ].map((date) => ({
      date,
      tmaxC: 17,
      tminC: 12,
      rhDayAvg: 85,
      cloudDayAvg: 85,
      precipMm: 4,
      dryingFactor: 0.72
    }));
    void coolDays;

    const overwaterState = normalizeState({
      ...createEmptyState(),
      settings: { lat: -33.87, lon: 151.21, facing: 'west' },
      plants: [succulent],
      watering: {
        suc: ['2026-11-28', '2026-11-30', '2026-12-02', '2026-12-04']
      }
    });
    const overSum = buildPlantDevelopmentSummary(
      succulent,
      overwaterState,
      [],
      TODAY,
      makeWeather(exactCoolDays),
      null
    );
    expect(overSum.alerts.some((a) => a.kind === 'overwatering-risk')).toBe(true);
    expect(overSum.rollup.adherenceLabel).toBe('Чаще графика');

    // Now test hot overdue water-stress
    const thirsty = makePlant({ id: 'basil', ru: 'Базилик', iv: [2, 5], sun: 3 });
    const hotDays: WeatherDaySummary[] = [
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05'
    ].map((date) => ({
      date,
      tmaxC: 33,
      tminC: 22,
      rhDayAvg: 35,
      cloudDayAvg: 5,
      precipMm: 0,
      dryingFactor: 1.35
    }));
    const overdueState = normalizeState({
      ...createEmptyState(),
      settings: { lat: -33.87, lon: 151.21, facing: 'west' },
      plants: [thirsty],
      watering: { basil: ['2026-11-30'] }
    });
    const stressSum = buildPlantDevelopmentSummary(
      thirsty,
      overdueState,
      [],
      TODAY,
      makeWeather(hotDays),
      null
    );
    expect(stressSum.rollup.waterStress.level).toBe('high');
    expect(stressSum.alerts.some((a) => a.kind === 'water-stress')).toBe(true);
  });

  it('selects baseline vs latest comparison photos and handles single-photo plants', () => {
    const withOwn = makePlant({ photos: { own: 'own_p1', ref: null, flw: null } });
    const single = selectComparisonPhotos(withOwn, []);
    expect(single.before?.photoId).toBe('own_p1');
    expect(single.after).toBeNull();

    const obs = [
      makeObs({ id: 'o1', date: '2026-09-08', photoIds: ['obs_1_1'] }),
      makeObs({ id: 'o2', date: '2026-12-01', photoIds: ['obs_2_1'] })
    ];
    const pair = selectComparisonPhotos(withOwn, obs);
    expect(pair.allPhotos).toHaveLength(3);
    expect(pair.before?.photoId).toBe('own_p1');
    expect(pair.after?.photoId).toBe('obs_2_1');
  });

  it('summarizes year-over-year blooms with hemisphere-shifted species defaults', () => {
    const jasmine = makePlant({
      id: 'jas',
      ru: 'Жасмин',
      bloom: []
    });
    const jasmineSpecies: BotanicalSpecies = {
      ...FERN_SPECIES,
      id: 'jasminum',
      isNonFlowering: false,
      bloomMonthsNorth: [6, 7, 8]
    };
    const obs = [
      makeObs({ id: 'b1', plantId: 'jas', date: '2025-12-10', tags: ['цветение'] }),
      makeObs({ id: 'b2', plantId: 'jas', date: '2026-01-14', tags: ['цветение'] }),
      makeObs({ id: 'b3', plantId: 'jas', date: '2026-12-02', tags: ['цветение'] })
    ];

    const southBloom = computeBloomSummary(jasmine, obs, { lat: -33.87 }, jasmineSpecies);
    expect(southBloom.expectedMonths).toEqual([1, 2, 12]);
    expect(southBloom.byYear).toEqual([
      { year: 2026, observedMonths: [1, 12] },
      { year: 2025, observedMonths: [12] }
    ]);

    const northBloom = computeBloomSummary(jasmine, obs, { lat: 55.75 }, jasmineSpecies);
    expect(northBloom.expectedMonths).toEqual([6, 7, 8]);
  });
});
