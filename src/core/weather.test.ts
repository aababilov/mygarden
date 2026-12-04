import { describe, expect, it } from 'vitest';
import { summarizeWeather } from './weather.js';
import { defaultSettings } from './state.js';

describe('weather summary', () => {
  it('builds 4 day-part slots and drying note from Open-Meteo hourly payload', () => {
    const times: string[] = [];
    const temps: number[] = [];
    const rhs: number[] = [];
    const clouds: number[] = [];
    const precip: number[] = [];

    for (let d = 0; d < 2; d++) {
      const dayStr = d === 0 ? '2026-12-05' : '2026-12-06';
      for (let h = 0; h < 24; h++) {
        times.push(`${dayStr}T${String(h).padStart(2, '0')}:00`);
        temps.push(h >= 11 && h < 17 ? 31 : 21);
        rhs.push(45);
        clouds.push(10);
        precip.push(0);
      }
    }

    const summary = summarizeWeather(
      {
        time: times,
        temperature_2m: temps,
        relative_humidity_2m: rhs,
        cloud_cover: clouds,
        precipitation: precip
      },
      { ...defaultSettings(), lat: -33.87, lon: 151.21 },
      '2026-12-05'
    );

    expect(summary).not.toBeNull();
    expect(summary?.slots).toHaveLength(4);
    expect(summary?.slots[0]?.name).toBe('Утро');
    expect(summary?.slots[1]?.tempC).toBe(31);
    expect((summary?.dryingPct ?? 0) > 0).toBe(true);
    expect(summary?.note).toContain('быстрее');
    expect(summary?.daily).toHaveLength(2);
    expect(summary?.daily[0]).toEqual({
      date: '2026-12-05',
      tmaxC: 31,
      tminC: 21,
      rhDayAvg: 45,
      cloudDayAvg: 10,
      precipMm: 0,
      dryingFactor: summary?.wxd['2026-12-05']
    });
    expect(summary?.daily[1]?.date).toBe('2026-12-06');
    expect(summary?.daily[1]?.dryingFactor).toBe(summary?.wxd['2026-12-06']);
  });
});
