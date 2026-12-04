import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { normalizeState } from './state.js';
import { getPlantNativePath, resolveCountryKey, type WorldMapData } from './world-map.js';

const worldMapPath = fileURLToPath(
  new URL('../../public/data/world-map.json', import.meta.url)
);
const worldMap = JSON.parse(fs.readFileSync(worldMapPath, 'utf-8')) as WorldMapData;

describe('world-map country key resolution', () => {
  it('resolves both alpha-2 strings and numeric IDs to world-map keys', () => {
    expect(resolveCountryKey('AU')).toBe('36');
    expect(resolveCountryKey('au')).toBe('36');
    expect(resolveCountryKey(36)).toBe('36');
    expect(resolveCountryKey('Somaliland')).toBe('Somaliland');
  });

  it('renders identical native SVG paths for v2 alpha-2 codes and legacy v1 numeric codes', () => {
    const baseState = normalizeState({
      plants: [
        { id: 'v2', ru: 'Ферн', order: 0, origin: { t: 'Океания', c: ['AU', 'NZ'] } },
        { id: 'v1', ru: 'Ферн', order: 1, origin: { t: 'Океания', c: [36, 554] } }
      ]
    });

    const v2Plant = baseState.plants[0];
    const v1Plant = baseState.plants[1];
    expect(v2Plant).toBeDefined();
    expect(v1Plant).toBeDefined();
    if (v2Plant && v1Plant) {
      const pathV2 = getPlantNativePath(v2Plant, worldMap);
      const pathV1 = getPlantNativePath(v1Plant, worldMap);
      expect(pathV2.length).toBeGreaterThan(20);
      expect(pathV2).toBe(pathV1);
    }
  });
});
