import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  createEmptyState,
  getActiveObservations,
  getActivePlants,
  mergeStates,
  normalizeState,
  parseGardenState
} from './state.js';

describe('state normalization and LWW merging', () => {
  it('normalizes schemaVersion 1 plants and observations losslessly', () => {
    const raw = {
      schemaVersion: 1,
      settings: {
        title: 'Балкон',
        lat: -33.87,
        lon: 151.21,
        timezone: 'Australia/Sydney',
        facing: 'west',
        updatedAt: '2026-12-01T00:00:00.000Z'
      },
      plants: [
        {
          id: 'treefern',
          idx: '001',
          order: 0,
          ru: 'Древовидный папоротник',
          lat: 'Dicksonia antarctica',
          iv: [2, 5],
          photos: { own: 'own_treefern', ref: null, flw: null },
          updatedAt: '2026-12-01T00:00:00.000Z'
        }
      ],
      observations: [
        {
          id: 'obs_1',
          plantId: 'treefern',
          date: '2026-11-21',
          text: 'Новые вайи',
          tags: ['рост'],
          healthStatus: 'recovering',
          symptoms: ['новые вайи'],
          photoIds: ['obs_1_1'],
          createdAt: '2026-11-21T08:00:00.000Z',
          updatedAt: '2026-11-21T08:00:00.000Z'
        }
      ],
      watering: { treefern: ['2026-12-01', 'invalid-date', '2026-11-29'] }
    };

    const state = parseGardenState(raw);
    expect(state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(getActivePlants(state)).toHaveLength(1);
    expect(state.watering.treefern).toEqual(['2026-11-29', '2026-12-01']);

    const obs = getActiveObservations(state, 'treefern');
    expect(obs).toHaveLength(1);
    expect(obs[0]?.healthStatus).toBe('recovering');
    expect(obs[0]?.symptoms).toEqual(['новые вайи']);
  });

  it('rejects unknown or legacy localserver JSON formats', () => {
    expect(() =>
      parseGardenState({
        format: 'balcony-garden-history',
        version: 3,
        history: { '001': ['2026-10-01'] }
      })
    ).toThrow();
    expect(() => parseGardenState({ random: true })).toThrow();
  });

  it('merges two states using LWW per entity and set union for dates', () => {
    const a = normalizeState({
      ...createEmptyState(),
      plants: [
        {
          id: 'p1',
          ru: 'Старое имя',
          order: 0,
          updatedAt: '2026-12-01T00:00:00.000Z'
        }
      ],
      watering: { p1: ['2026-12-01'] },
      home: { p1: { value: false, updatedAt: '2026-12-01T00:00:00.000Z' } }
    });

    const b = normalizeState({
      ...createEmptyState(),
      plants: [
        {
          id: 'p1',
          ru: 'Новое имя',
          order: 0,
          updatedAt: '2026-12-02T00:00:00.000Z'
        }
      ],
      watering: { p1: ['2026-12-03'] },
      home: { p1: { value: true, updatedAt: '2026-12-02T00:00:00.000Z' } }
    });

    const merged = mergeStates(a, b);
    expect(merged.plants[0]?.ru).toBe('Новое имя');
    expect(merged.watering.p1).toEqual(['2026-12-01', '2026-12-03']);
    expect(merged.home.p1?.value).toBe(true);
  });
});
