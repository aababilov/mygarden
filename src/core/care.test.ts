import { describe, expect, it } from 'vitest';
import {
  computeAvgActualInterval,
  formatDueLabel,
  getPlantCareStatus,
  hasActiveProblem,
  nextFeedText
} from './care.js';
import { createEmptyState, normalizeState } from './state.js';
import type { Observation, Plant } from './types.js';

function makePlant(overrides: Partial<Plant> = {}): Plant {
  const base = normalizeState({
    ...createEmptyState(),
    plants: [{ id: 'p1', ru: 'Папоротник', iv: [2, 5], feed: [9, 1], bloom: [12] }]
  }).plants[0]!;
  return { ...base, ...overrides };
}

describe('care helpers', () => {
  it('detects due status and formats labels including misting and overdue', () => {
    const plant = makePlant();
    const state = normalizeState({
      ...createEmptyState(),
      settings: {
        lat: -33.87,
        lon: 151.21,
        timezone: 'Australia/Sydney',
        feedStart: '2026-09'
      },
      plants: [plant],
      watering: { p1: ['2026-12-01', '2026-12-03'] }
    });

    const todayDue = getPlantCareStatus(plant, state, {
      y: 2026,
      m: 12,
      d: 5,
      str: '2026-12-05'
    });
    expect(todayDue.lastWatered).toBe('2026-12-03');
    expect(todayDue.daysUntilDue).toBe(-1);
    expect(todayDue.isDue).toBe(true);
    expect(todayDue.isBloomMonth).toBe(true);
    expect(formatDueLabel(plant, todayDue)).toBe('Полить (+1 дн.)');

    const mistPlant = makePlant({ mist: true });
    expect(formatDueLabel(mistPlant, { daysUntilDue: 0 })).toBe('Пора опрыскать');
    expect(formatDueLabel(mistPlant, { daysUntilDue: 3 })).toBe('Опрыскать через 3 дня');
    expect(formatDueLabel(plant, { daysUntilDue: null })).toBe('Нет записей');
  });

  it('computes average actual watering interval', () => {
    expect(computeAvgActualInterval(['2026-12-01'])).toBeNull();
    expect(computeAvgActualInterval(['2026-12-01', '2026-12-04', '2026-12-06'])).toBe(2.5);
  });

  it('evaluates active vs resolved problem arcs chronologically', () => {
    const problemObs: Observation = {
      id: 'o1',
      plantId: 'p1',
      date: '2026-09-06',
      text: 'Мучнистый червец',
      tags: ['проблема'],
      photoIds: [],
      healthStatus: 'stressed',
      createdAt: '2026-09-06T10:00:00.000Z',
      updatedAt: '2026-09-06T10:00:00.000Z',
      deleted: false
    };
    expect(hasActiveProblem([problemObs])).toBe(true);

    const growthObs: Observation = {
      id: 'o2',
      plantId: 'p1',
      date: '2026-11-21',
      text: 'Новые вайи',
      tags: ['рост'],
      photoIds: [],
      healthStatus: 'recovering',
      createdAt: '2026-11-21T10:00:00.000Z',
      updatedAt: '2026-11-21T10:00:00.000Z',
      deleted: false
    };
    expect(hasActiveProblem([problemObs, growthObs])).toBe(false);
  });

  it('formats next feeding month text', () => {
    const plant = makePlant({ feed: [9, 1] });
    expect(nextFeedText(plant, 12)).toContain('январе');
    expect(nextFeedText(makePlant({ feed: [] }), 12)).toContain('не нужна');
  });
});
