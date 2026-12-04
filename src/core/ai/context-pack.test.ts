import { describe, expect, it } from 'vitest';
import { buildPlantDevelopmentSummary } from '../development.js';
import { createEmptyState, normalizeState } from '../state.js';
import { buildGeminiContextPack, selectContextPhotoPoints } from './context-pack.js';

const TODAY = { y: 2026, m: 12, d: 5, str: '2026-12-05' };

describe('Gemini context pack builder', () => {
  it('computes deterministic contextHash, privacy-safe latBand, and <= 3 selected photos', async () => {
    const state = normalizeState({
      ...createEmptyState(),
      settings: {
        lat: -33.8688,
        lon: 151.2093,
        facing: 'west',
        timezone: 'Australia/Sydney'
      },
      plants: [
        {
          id: 'p1',
          ru: 'Жасмин',
          iv: [3, 6],
          photos: { own: 'own_p1', ref: null, flw: null }
        }
      ],
      watering: { p1: ['2026-12-01', '2026-12-04'] },
      feeding: { p1: ['2026-11-15'] },
      observations: [
        {
          id: 'o1',
          plantId: 'p1',
          date: '2026-10-01',
          text: 'Проблема с листьями',
          tags: ['проблема'],
          photoIds: ['obs_p1_1'],
          healthStatus: 'stressed',
          createdAt: '2026-10-01T08:00:00.000Z',
          updatedAt: '2026-10-01T08:00:00.000Z',
          deleted: false
        },
        {
          id: 'o2',
          plantId: 'p1',
          date: '2026-11-20',
          text: 'Новые побеги',
          tags: ['рост'],
          photoIds: ['obs_p1_2'],
          healthStatus: 'recovering',
          createdAt: '2026-11-20T08:00:00.000Z',
          updatedAt: '2026-11-20T08:00:00.000Z',
          deleted: false
        },
        {
          id: 'o3',
          plantId: 'p1',
          date: '2026-12-02',
          text: 'Свежие листья',
          tags: ['рост'],
          photoIds: ['obs_p1_3'],
          healthStatus: 'thriving',
          createdAt: '2026-12-02T08:00:00.000Z',
          updatedAt: '2026-12-02T08:00:00.000Z',
          deleted: false
        }
      ]
    });

    const plant = state.plants[0]!;
    const dev = buildPlantDevelopmentSummary(plant, state, state.observations, TODAY, null, null);
    const selections = selectContextPhotoPoints(dev);
    expect(selections.length).toBeLessThanOrEqual(3);
    expect(selections.map((s) => s.point.photoId)).toEqual(['own_p1', 'obs_p1_1', 'obs_p1_3']);

    const pack1 = await buildGeminiContextPack({
      plant,
      state,
      plantObservations: state.observations,
      today: TODAY,
      weather: null,
      species: null
    });
    const pack2 = await buildGeminiContextPack({
      plant,
      state,
      plantObservations: state.observations,
      today: TODAY,
      weather: null,
      species: null
    });
    expect(pack1.contextHash).toBe(pack2.contextHash);
    expect(pack1.environment.latBand).toBe('~34°S');
    expect(pack1.environment.hemisphere).toBe('south');
    expect(pack1.validDates).toEqual([
      '2026-10-01',
      '2026-11-15',
      '2026-11-20',
      '2026-12-01',
      '2026-12-02',
      '2026-12-04',
      '2026-12-05'
    ]);

    const packWithAnswers = await buildGeminiContextPack({
      plant,
      state,
      plantObservations: state.observations,
      today: TODAY,
      weather: null,
      species: null,
      clarifyingAnswers: [{ question: 'Грунт влажный?', answer: 'Да, влажный на 3 см' }]
    });
    expect(packWithAnswers.contextHash).not.toBe(pack1.contextHash);
  });
});
