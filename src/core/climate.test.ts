import { describe, expect, it } from 'vitest';
import {
  HOME_F,
  directSunWindow,
  feedState,
  interval,
  kSeason,
  nextWin,
  season,
  shiftMonthsForHemisphere,
  solar,
  weatherFactors
} from './climate.js';
import { defaultSettings } from './state.js';

describe('climate calculations', () => {
  it('detects Southern and Northern hemisphere seasons accurately', () => {
    expect(season(12, -33.87)).toBe('лето');
    expect(season(7, -33.87)).toBe('зима');
    expect(season(12, 55.75)).toBe('зима');
    expect(season(7, 55.75)).toBe('лето');
  });

  it('computes solar timings and direct sun window by balcony facing', () => {
    const s = solar(2026, 12, 5, -33.87, 151.21);
    expect(s.rise.getTime()).toBeLessThan(s.noon.getTime());
    expect(s.noon.getTime()).toBeLessThan(s.set.getTime());
    expect(s.dayLen).toBeGreaterThan(13);

    const west = directSunWindow(s, 'west');
    expect(west.start.getTime()).toBe(s.noon.getTime());
    expect(west.end.getTime()).toBe(s.set.getTime());

    const east = directSunWindow(s, 'east');
    expect(east.start.getTime()).toBe(s.rise.getTime());
    expect(east.end.getTime()).toBe(s.noon.getTime());
  });

  it('scales indoor watering interval by HOME_F = 1.5', () => {
    const settings = { ...defaultSettings(), lat: -33.87, lon: 151.21 };
    const k = kSeason(2026, 12, 5, settings);
    const plant = { iv: [3, 7] as [number, number] };

    const outIv = interval(plant, k, false);
    const homeIv = interval(plant, k, true);

    expect(outIv).toBeGreaterThan(2);
    expect(homeIv).toBeGreaterThan(outIv * (HOME_F - 0.3));
  });

  it('advances nextWin faster when weather drying factors exceed 1.0', () => {
    const settings = { ...defaultSettings(), lat: -33.87, lon: 151.21 };
    const plant = { iv: [4, 8] as [number, number] };

    const baseline = nextWin(plant, '2026-12-01', settings, false, null);
    const hotDays: Record<string, number> = {
      '2026-12-02': 1.5,
      '2026-12-03': 1.5,
      '2026-12-04': 1.5
    };
    const accelerated = nextWin(plant, '2026-12-01', settings, false, hotDays);

    expect(accelerated[0] < baseline[0]).toBe(true);
  });

  it('computes weatherFactors bounded to [0.6, 1.5]', () => {
    const times: string[] = [];
    const temps: number[] = [];
    const rhs: number[] = [];
    const clouds: number[] = [];
    for (let h = 0; h < 24; h++) {
      times.push(`2026-12-05T${String(h).padStart(2, '0')}:00`);
      temps.push(39);
      rhs.push(20);
      clouds.push(0);
    }
    const factors = weatherFactors(
      {
        time: times,
        temperature_2m: temps,
        relative_humidity_2m: rhs,
        cloud_cover: clouds
      },
      { ...defaultSettings(), lat: -33.87, lon: 151.21 }
    );
    expect(factors['2026-12-05']).toBe(1.5);
  });

  it('computes feeding state and hemisphere month shift', () => {
    const plant = { fertPlan: null, feed: [9, 1] };
    expect(feedState(plant, [], { y: 2026, m: 9 }, '2026-09')).toBe('due');
    expect(feedState(plant, ['2026-09-10'], { y: 2026, m: 9 }, '2026-09')).toBe('ok');
    expect(feedState(plant, [], { y: 2026, m: 11 }, '2026-09')).toBe('late');

    expect(shiftMonthsForHemisphere([3, 4, 5], 51.5)).toEqual([3, 4, 5]);
    expect(shiftMonthsForHemisphere([3, 4, 5], -33.87)).toEqual([9, 10, 11]);
  });
});
