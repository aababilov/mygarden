import { describe, expect, it } from 'vitest';
import { createEmptyState, normalizeState } from '../state.js';
import type { BotanicalSpecies } from '../botany.js';
import { buildGeminiContextPack } from './context-pack.js';
import type { RawPlantAiAnalysis } from './schema.js';
import { verifyAiAnalysis } from './verifier.js';

const TODAY = { y: 2026, m: 12, d: 5, str: '2026-12-05' };

const FERN_SPECIES: BotanicalSpecies = {
  id: 'dicksonia-antarctica',
  scientificName: 'Dicksonia antarctica',
  family: 'Dicksoniaceae',
  classification: { family: 'Dicksoniaceae', genus: 'Dicksonia' },
  ru: 'Диксония антарктическая',
  en: 'Soft Tree Fern',
  category: 'fern-palm',
  origin: {
    regionRu: 'Австралия',
    regionEn: 'Australia',
    continent: 'OC',
    countriesIso: ['AU']
  },
  bloomMonthsNorth: [],
  feedMonthsNorth: [4, 6],
  isNonFlowering: true,
  sun: 1,
  water: 3,
  mist: true,
  iv: [2, 5],
  indoorSuitable: false,
  minTempC: -5,
  careHints: { light: 'Тень', water: 'Влажно', fert: 'Редко', bloom: 'Нет' },
  commonPests: ['мучнистый червец'],
  provenance: {
    gbifKey: 2650410,
    gbifStatus: 'ACCEPTED',
    careSource: 'curated',
    verifiedAt: '2026-12-01'
  }
};

function makeBaseAnalysis(overrides: Partial<RawPlantAiAnalysis> = {}): RawPlantAiAnalysis {
  return {
    developmentNarrative: [
      { date: '2026-12-01', summary: 'Зафиксирован стресс на листьях.' }
    ],
    insufficientEvidence: false,
    confidence: 'high',
    clarifyingQuestions: ['Какова влажность грунта на глубине 3 см?'],
    differentialHypotheses: [
      {
        cause: 'Пересушка или стресс корней',
        likelihood: 'medium',
        evidenceFor: ['Запись от 2026-12-01'],
        evidenceAgainst: ['Нет осмотра корней']
      }
    ],
    safeFirstSteps: ['Проверьте влажность почвы пальцем на глубине 3 см.'],
    doNotDoWarnings: [],
    scheduleProposal: null,
    ...overrides
  };
}

describe('AI safety & citation verifier', () => {
  it('catches fabricated dates, sets invalid narrative date to null, and downgrades confidence', async () => {
    const state = normalizeState({
      ...createEmptyState(),
      plants: [{ id: 'p1', ru: 'Папоротник', iv: [2, 5] }],
      watering: { p1: ['2026-12-03'] },
      observations: [
        {
          id: 'o1',
          plantId: 'p1',
          date: '2026-12-01',
          text: 'Сухие кончики',
          tags: ['проблема'],
          photoIds: [],
          healthStatus: 'stressed',
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-01T10:00:00.000Z',
          deleted: false
        }
      ]
    });
    const pack = await buildGeminiContextPack({
      plant: state.plants[0]!,
      state,
      plantObservations: state.observations,
      today: TODAY,
      weather: null,
      species: FERN_SPECIES
    });

    const raw = makeBaseAnalysis({
      developmentNarrative: [
        { date: '2026-12-01', summary: 'Замечены сухие кончики.' },
        { date: '2026-11-11', summary: 'Якобы была пересадка 2026-10-10.' }
      ],
      confidence: 'high'
    });

    const verified = verifyAiAnalysis(raw, [], pack);
    expect(verified.unverifiedDates).toEqual(['2026-10-10', '2026-11-11']);
    expect(verified.analysis.developmentNarrative[1]?.date).toBeNull();
    expect(verified.analysis.confidence).toBe('low');
    expect(verified.flags.some((f) => f.kind === 'unverified-date')).toBe(true);
  });

  it('injects safety warnings and scrubs unsafe fertilizing step during acute stress', async () => {
    const state = normalizeState({
      ...createEmptyState(),
      plants: [{ id: 'p1', ru: 'Диксония', iv: [2, 5], mist: true }],
      observations: [
        {
          id: 'o1',
          plantId: 'p1',
          date: '2026-12-01',
          text: 'Вянет и желтеет',
          tags: ['проблема'],
          photoIds: [],
          healthStatus: 'stressed',
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-01T10:00:00.000Z',
          deleted: false
        }
      ]
    });
    const pack = await buildGeminiContextPack({
      plant: state.plants[0]!,
      state,
      plantObservations: state.observations,
      today: TODAY,
      weather: null,
      species: FERN_SPECIES
    });

    const raw = makeBaseAnalysis({
      differentialHypotheses: [
        {
          cause: 'Перелив и переувлажнение',
          likelihood: 'high',
          evidenceFor: ['2026-12-01'],
          evidenceAgainst: []
        }
      ],
      safeFirstSteps: [
        'Подкормите комплексным удобрением для роста.',
        'Не подкармливайте до осмотра корней.',
        'Проверьте дренажные отверстия.'
      ],
      doNotDoWarnings: []
    });

    const verified = verifyAiAnalysis(raw, [], pack);
    expect(verified.analysis.safeFirstSteps).toEqual([
      'Не подкармливайте до осмотра корней.',
      'Проверьте дренажные отверстия.'
    ]);
    expect(verified.flags.some((f) => f.kind === 'scrubbed-unsafe-step')).toBe(true);
    expect(
      verified.analysis.doNotDoWarnings.some((w) => /удобр/i.test(w))
    ).toBe(true);
    expect(
      verified.analysis.doNotDoWarnings.some((w) => /сырым|перелив/i.test(w))
    ).toBe(true);
    expect(
      verified.analysis.doNotDoWarnings.some((w) => /мыл|масл/i.test(w))
    ).toBe(true);
  });

  it('rejects out-of-bounds schedule proposals and enforces sparse-history restraint', async () => {
    const state = normalizeState({
      ...createEmptyState(),
      plants: [{ id: 'p1', ru: 'Растение', iv: [3, 7] }]
    });
    const pack = await buildGeminiContextPack({
      plant: state.plants[0]!,
      state,
      plantObservations: [],
      today: TODAY,
      weather: null,
      species: null
    });

    const raw = makeBaseAnalysis({
      developmentNarrative: [],
      differentialHypotheses: [],
      confidence: 'high',
      scheduleProposal: {
        summerDays: 10,
        winterDays: 2,
        rationale: 'Зимой чаще'
      }
    });

    const verified = verifyAiAnalysis(raw, [], pack);
    expect(verified.analysis.scheduleProposal).toBeNull();
    expect(verified.flags.some((f) => f.kind === 'rejected-schedule-proposal')).toBe(true);
    expect(verified.analysis.confidence).toBe('low');
    expect(verified.analysis.insufficientEvidence).toBe(true);
  });

  it('injects overwatering warning on wet-soil symptom even with Russian word-order variations', async () => {
    const state = normalizeState({
      ...createEmptyState(),
      plants: [{ id: 'p1', ru: 'Крассула', iv: [7, 14] }],
      observations: [
        {
          id: 'o1',
          plantId: 'p1',
          date: '2026-12-04',
          text: 'Мягкие листья при влажной почве',
          tags: ['проблема'],
          photoIds: [],
          healthStatus: 'stressed',
          symptoms: ['вянет (влажная почва)'],
          createdAt: '2026-12-04T10:00:00.000Z',
          updatedAt: '2026-12-04T10:00:00.000Z',
          deleted: false
        }
      ]
    });
    const pack = await buildGeminiContextPack({
      plant: state.plants[0]!,
      state,
      plantObservations: state.observations,
      today: TODAY,
      weather: null,
      species: null
    });

    const raw = makeBaseAnalysis({
      developmentNarrative: [{ date: '2026-12-04', summary: 'Листья мягкие.' }],
      differentialHypotheses: [
        {
          cause: 'Переувлажнение',
          likelihood: 'high',
          evidenceFor: ['2026-12-04'],
          evidenceAgainst: []
        }
      ],
      doNotDoWarnings: []
    });

    const verified = verifyAiAnalysis(raw, [], pack);
    const warningsText = verified.analysis.doNotDoWarnings.join('\n');
    expect(warningsText).toMatch(
      /перелив|залив|мокр|сыр|влажн.*(почв|грунт)|(почв|грунт).*влажн|полив.*просох/i
    );
  });
});
