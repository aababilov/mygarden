import {
  feedMonths,
  feedState,
  interval,
  kSeason,
  nextWin,
  type FeedStatus
} from './climate.js';
import { isPlantHome } from './state.js';
import { MONTHS_PREP, plural, ymdToUTC, type YmdParts } from './ui-helpers.js';
import type { GardenState, Observation, Plant } from './types.js';

export interface PlantCareStatus {
  iv: number;
  k: number;
  lastWatered: string | null;
  lastFed: string | null;
  daysUntilDue: number | null;
  isDue: boolean;
  nextWindow: [string, string, string] | null;
  feedStatus: FeedStatus | null;
  isFeedMonth: boolean;
  isBloomMonth: boolean;
  isHome: boolean;
  avgActualInterval: number | null;
}

export function getLastWateredDate(state: GardenState, plantId: string): string | null {
  const arr = state.watering[plantId];
  if (!arr || !arr.length) return null;
  return arr[arr.length - 1] ?? null;
}

export function getLastFedDate(state: GardenState, plantId: string): string | null {
  const arr = state.feeding[plantId];
  if (!arr || !arr.length) return null;
  return arr[arr.length - 1] ?? null;
}

export function computeAvgActualInterval(dates: readonly string[] | undefined): number | null {
  if (!dates || dates.length < 2) return null;
  const sorted = dates.slice().sort();
  let sumDays = 0;
  let count = 0;
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (!prev || !curr) continue;
    const diff = Math.round((ymdToUTC(curr) - ymdToUTC(prev)) / 864e5);
    if (diff > 0) {
      sumDays += diff;
      count++;
    }
  }
  if (!count) return null;
  return Math.round((sumDays / count) * 10) / 10;
}

export function getPlantCareStatus(
  plant: Plant,
  state: GardenState,
  today: YmdParts,
  wxd: Record<string, number> | null = null
): PlantCareStatus {
  const k = kSeason(today.y, today.m, today.d, state.settings);
  const home = isPlantHome(state, plant.id);
  const iv = interval(plant, k, home);
  const lastWatered = getLastWateredDate(state, plant.id);
  const lastFed = getLastFedDate(state, plant.id);
  const nextWindow = lastWatered
    ? nextWin(plant, lastWatered, state.settings, home, wxd)
    : null;
  const daysUntilDue = nextWindow
    ? Math.round((ymdToUTC(nextWindow[0]) - ymdToUTC(today.str)) / 864e5)
    : null;

  const fs = feedState(
    plant,
    state.feeding[plant.id],
    { y: today.y, m: today.m },
    state.settings.feedStart
  );

  return {
    iv,
    k,
    lastWatered,
    lastFed,
    daysUntilDue,
    isDue: daysUntilDue === null || daysUntilDue <= 0,
    nextWindow,
    feedStatus: fs,
    isFeedMonth: feedMonths(plant).includes(today.m),
    isBloomMonth: plant.bloom.includes(today.m),
    isHome: home,
    avgActualInterval: computeAvgActualInterval(state.watering[plant.id])
  };
}

export function formatDueLabel(
  plant: Pick<Plant, 'mist'>,
  status: Pick<PlantCareStatus, 'daysUntilDue'>
): string {
  if (status.daysUntilDue === null) return 'Нет записей';
  if (status.daysUntilDue <= 0) {
    if (status.daysUntilDue < 0) {
      const overdue = -status.daysUntilDue;
      return `${plant.mist ? 'Опрыскать' : 'Полить'} (+${overdue} дн.)`;
    }
    return plant.mist ? 'Пора опрыскать' : 'Пора полить';
  }
  const d = status.daysUntilDue;
  return `${plant.mist ? 'Опрыскать' : 'Полить'} через ${d} ${plural(d, ['день', 'дня', 'дней'])}`;
}

export function nextFeedText(
  plant: Pick<Plant, 'fertPlan' | 'feed'>,
  month: number
): string {
  const ms = feedMonths(plant);
  if (!ms.length) return 'Подкормка гранулами не нужна';
  for (let k = 0; k < 12; k++) {
    const x = ((month - 1 + k) % 12) + 1;
    if (ms.includes(x)) {
      const monthPrep = MONTHS_PREP[x - 1] ?? '';
      return k === 0
        ? `Подкормка в этом месяце (${monthPrep})`
        : `Следующая подкормка в ${monthPrep}`;
    }
  }
  return '';
}

export function hasActiveProblem(observations: readonly Observation[]): boolean {
  const activeObs = observations
    .filter((o) => !o.deleted)
    .slice()
    .sort((a, b) => {
      if (a.date !== b.date) return a.date > b.date ? -1 : 1;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });

  for (const o of activeObs) {
    if (
      o.healthStatus === 'thriving' ||
      o.healthStatus === 'recovering' ||
      o.tags.includes('рост')
    ) {
      return false;
    }
    if (
      o.tags.includes('проблема') ||
      o.healthStatus === 'stressed' ||
      o.healthStatus === 'critical'
    ) {
      return true;
    }
  }
  return false;
}
