import { getSpeciesById, matchPlantToSpecies, type BotanicalSpecies } from './botany.js';
import { getPlantCareStatus, type PlantCareStatus } from './care.js';
import { getUvCurve, season, shiftMonthsForHemisphere } from './climate.js';
import { addDays, formatDateRu, isYmd, ymdToUTC, type YmdParts } from './ui-helpers.js';
import type { WeatherSummary } from './weather.js';
import type { GardenSettings, GardenState, HealthStatus, Observation, Plant } from './types.js';

export const OBSERVATION_TAGS = [
  'цветение',
  'рост',
  'проблема',
  'пересадка',
  'обрезка'
] as const;

export const HEALTH_STATUS_LABELS_RU: Record<HealthStatus, string> = {
  thriving: 'Отлично',
  stable: 'Стабильно',
  recovering: 'Восстанавливается',
  stressed: 'Стресс',
  critical: 'Критическое'
};

export const HEALTH_STATUS_PILL_CLASS: Record<HealthStatus, string> = {
  thriving: 'leaf',
  stable: '',
  recovering: 'water',
  stressed: 'sun',
  critical: 'alert'
};

export const SYMPTOM_OPTIONS = [
  'желтеют листья',
  'сухие кончики',
  'вянет (влажная почва)',
  'вянет (сухая почва)',
  'белый налёт / вредители',
  'липкие капли / щитовка',
  'опадают листья',
  'ожог солнцем',
  'замедленный рост',
  'тесный горшок / корни',
  'новые побеги',
  'бутоны'
] as const;

export interface PlantPhotoPoint {
  photoId: string;
  kind: 'own' | 'obs';
  date: string | null;
  label: string;
  observationId: string | null;
  tags: string[];
  healthStatus: HealthStatus | null;
}

export interface PhotoComparisonDefaults {
  before: PlantPhotoPoint | null;
  after: PlantPhotoPoint | null;
  allPhotos: PlantPhotoPoint[];
}

export type IssueArcStatus = 'open' | 'recovering' | 'resolved';

export interface IssueArc {
  id: string;
  rootObservation: Observation;
  entries: Observation[];
  status: IssueArcStatus;
  openedDate: string;
  lastUpdateDate: string;
  daysSinceLastUpdate: number;
  daysOpen: number;
  symptoms: string[];
  isImplicit: boolean;
}

export interface BloomYearRecord {
  year: number;
  observedMonths: number[];
}

export interface BloomSummary {
  expectedMonths: number[];
  isNonFlowering: boolean;
  byYear: BloomYearRecord[];
  totalBloomObservations: number;
}

export interface WaterStressSummary {
  level: 'none' | 'mild' | 'high';
  hotDaysWhileOverdue: number;
  peakTmaxC: number | null;
  avgRecentDryingFactor: number | null;
  detail: string;
}

export interface PlantCareRollup {
  firstRecordDate: string | null;
  daysInCollection: number | null;
  totalWaterings: number;
  totalFeedings: number;
  totalObservations: number;
  targetIntervalDays: number;
  avgActualIntervalDays: number | null;
  recentActualIntervalDays: number | null;
  cadenceRatio: number | null;
  adherenceLabel: string;
  waterStress: WaterStressSummary;
  bloom: BloomSummary;
}

export type HealthAlertKind =
  | 'stale-problem'
  | 'active-problem'
  | 'heat-uv-shade'
  | 'overwatering-risk'
  | 'water-stress';

export interface HealthAlert {
  id: string;
  plantId: string;
  plantName: string;
  kind: HealthAlertKind;
  severity: 'alert' | 'warn';
  title: string;
  reason: string;
  citedDates: string[];
  metrics?: Record<string, number | string>;
}

export interface PlantDevelopmentSummary {
  plantId: string;
  asOfDate: string;
  careStatus: PlantCareStatus;
  rollup: PlantCareRollup;
  issueArcs: IssueArc[];
  openProblemCount: number;
  resolvedProblemCount: number;
  alerts: HealthAlert[];
  photos: PhotoComparisonDefaults;
  timeline: Observation[];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function daysBetween(startYmd: string, endYmd: string): number {
  return Math.round((ymdToUTC(endYmd) - ymdToUTC(startYmd)) / 864e5);
}

function compareObsAsc(a: Observation, b: Observation): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
}

function compareObsDesc(a: Observation, b: Observation): number {
  return -compareObsAsc(a, b);
}

function facingLabelRu(facing: GardenSettings['facing']): string {
  switch (facing) {
    case 'west':
      return 'западный балкон';
    case 'east':
      return 'восточный балкон';
    case 'south':
      return 'южный балкон';
    case 'north':
      return 'северный балкон';
  }
}

export function isProblemObservation(o: Observation): boolean {
  return (
    o.tags.includes('проблема') ||
    o.healthStatus === 'stressed' ||
    o.healthStatus === 'critical'
  );
}

export function isRecoveryObservation(o: Observation): boolean {
  return (
    !isProblemObservation(o) &&
    (o.healthStatus === 'thriving' ||
      o.healthStatus === 'recovering' ||
      o.tags.includes('рост'))
  );
}

function resolveRootId(
  obs: Observation,
  byId: ReadonlyMap<string, Observation>
): string | null {
  let curId = obs.linkedObservationId;
  if (!curId || !byId.has(curId)) return null;
  const visited = new Set<string>([obs.id]);
  let lastValid = curId;
  while (curId) {
    if (visited.has(curId)) break;
    visited.add(curId);
    const parent = byId.get(curId);
    if (!parent) break;
    lastValid = parent.id;
    if (!parent.linkedObservationId || !byId.has(parent.linkedObservationId)) {
      return parent.id;
    }
    curId = parent.linkedObservationId;
  }
  return lastValid;
}

function finalizeArc(
  entries: Observation[],
  todayStr: string,
  isImplicit: boolean
): IssueArc | null {
  const sorted = entries.slice().sort(compareObsAsc);
  const root = sorted[0];
  const last = sorted[sorted.length - 1];
  if (!root || !last) return null;

  let status: IssueArcStatus = 'open';
  if (!isProblemObservation(last)) {
    if (last.healthStatus === 'recovering') {
      status = 'recovering';
    } else if (
      last.healthStatus === 'thriving' ||
      last.healthStatus === 'stable' ||
      last.tags.includes('рост')
    ) {
      status = 'resolved';
    }
  }

  const openedDate = root.date;
  const lastUpdateDate = last.date;
  const endForOpen = status === 'resolved' ? lastUpdateDate : todayStr;
  const daysOpen = Math.max(0, daysBetween(openedDate, endForOpen));
  const daysSinceLastUpdate = Math.max(0, daysBetween(lastUpdateDate, todayStr));

  const symptomsSet = new Set<string>();
  for (const entry of sorted) {
    for (const sym of entry.symptoms ?? []) {
      if (sym) symptomsSet.add(sym);
    }
  }

  return {
    id: root.id,
    rootObservation: root,
    entries: sorted,
    status,
    openedDate,
    lastUpdateDate,
    daysSinceLastUpdate,
    daysOpen,
    symptoms: Array.from(symptomsSet),
    isImplicit
  };
}

export function buildIssueArcs(
  observations: readonly Observation[],
  todayStr: string
): IssueArc[] {
  const activeAsc = observations.filter((o) => !o.deleted).slice().sort(compareObsAsc);
  const byId = new Map(activeAsc.map((o) => [o.id, o]));

  const rootByObsId = new Map<string, string>();
  const explicitGroups = new Map<string, Observation[]>();

  for (const o of activeAsc) {
    const rootId = resolveRootId(o, byId);
    if (rootId) {
      rootByObsId.set(o.id, rootId);
      const list = explicitGroups.get(rootId) ?? [];
      list.push(o);
      explicitGroups.set(rootId, list);
    }
  }

  for (const [rootId, children] of explicitGroups.entries()) {
    const rootObs = byId.get(rootId);
    if (rootObs && !children.some((c) => c.id === rootId)) {
      children.unshift(rootObs);
      rootByObsId.set(rootId, rootId);
    }
  }

  const arcs: IssueArc[] = [];
  for (const entries of explicitGroups.values()) {
    const arc = finalizeArc(entries, todayStr, false);
    if (arc) arcs.push(arc);
  }

  let currentImplicit: Observation[] | null = null;
  for (const o of activeAsc) {
    if (rootByObsId.has(o.id)) continue;

    if (!currentImplicit) {
      if (isProblemObservation(o)) {
        currentImplicit = [o];
      }
      continue;
    }

    if (isRecoveryObservation(o)) {
      currentImplicit.push(o);
      const closed = finalizeArc(currentImplicit, todayStr, true);
      if (closed) arcs.push(closed);
      currentImplicit = null;
    } else if (
      isProblemObservation(o) ||
      o.tags.includes('пересадка') ||
      o.tags.includes('обрезка') ||
      o.healthStatus === 'stable'
    ) {
      currentImplicit.push(o);
      if (!isProblemObservation(o) && o.healthStatus === 'stable') {
        const closed = finalizeArc(currentImplicit, todayStr, true);
        if (closed) arcs.push(closed);
        currentImplicit = null;
      }
    }
  }

  if (currentImplicit) {
    const openImplicit = finalizeArc(currentImplicit, todayStr, true);
    if (openImplicit) arcs.push(openImplicit);
  }

  const rank: Record<IssueArcStatus, number> = {
    open: 0,
    recovering: 1,
    resolved: 2
  };
  arcs.sort((a, b) => {
    if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
    if (a.lastUpdateDate !== b.lastUpdateDate) {
      return a.lastUpdateDate > b.lastUpdateDate ? -1 : 1;
    }
    return a.id.localeCompare(b.id);
  });

  return arcs;
}

export function selectComparisonPhotos(
  plant: Plant,
  observations: readonly Observation[]
): PhotoComparisonDefaults {
  const allPhotos: PlantPhotoPoint[] = [];
  const seen = new Set<string>();

  if (plant.photos.own) {
    seen.add(plant.photos.own);
    allPhotos.push({
      photoId: plant.photos.own,
      kind: 'own',
      date: null,
      label: 'Базовое фото',
      observationId: null,
      tags: [],
      healthStatus: null
    });
  }

  const activeAsc = observations.filter((o) => !o.deleted).slice().sort(compareObsAsc);
  for (const obs of activeAsc) {
    for (const pid of obs.photoIds) {
      if (!pid || seen.has(pid)) continue;
      seen.add(pid);
      const tagPart = obs.tags.length ? ` · ${obs.tags.join(', ')}` : '';
      allPhotos.push({
        photoId: pid,
        kind: 'obs',
        date: obs.date,
        label: `${formatDateRu(obs.date)}${tagPart}`,
        observationId: obs.id,
        tags: obs.tags.slice(),
        healthStatus: obs.healthStatus ?? null
      });
    }
  }

  if (allPhotos.length < 2) {
    return {
      before: allPhotos[0] ?? null,
      after: null,
      allPhotos
    };
  }

  const after = allPhotos[allPhotos.length - 1] ?? null;
  const ownPoint = allPhotos.find((p) => p.kind === 'own' && p.photoId !== after?.photoId);
  const healthyObsPoint = allPhotos.find(
    (p) =>
      p.kind === 'obs' &&
      p.photoId !== after?.photoId &&
      p.healthStatus !== 'stressed' &&
      p.healthStatus !== 'critical' &&
      !p.tags.includes('проблема')
  );
  const fallbackBefore =
    allPhotos.find((p) => p.photoId !== after?.photoId) ?? allPhotos[0] ?? null;
  const before = ownPoint ?? healthyObsPoint ?? fallbackBefore;

  return { before, after, allPhotos };
}

export function computeBloomSummary(
  plant: Plant,
  observations: readonly Observation[],
  settings: Pick<GardenSettings, 'lat'>,
  species: BotanicalSpecies | null
): BloomSummary {
  const isNonFlowering = Boolean(species?.isNonFlowering);
  const expectedMonths = isNonFlowering
    ? []
    : plant.bloom.length > 0
      ? plant.bloom.filter((m) => Number.isInteger(m) && m >= 1 && m <= 12).sort((a, b) => a - b)
      : species
        ? shiftMonthsForHemisphere(species.bloomMonthsNorth, settings.lat)
        : [];

  const byYearMap = new Map<number, Set<number>>();
  let totalBloomObservations = 0;

  for (const obs of observations) {
    if (obs.deleted || !obs.tags.includes('цветение') || !isYmd(obs.date)) continue;
    totalBloomObservations++;
    const year = Number(obs.date.slice(0, 4));
    const month = Number(obs.date.slice(5, 7));
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
      continue;
    }
    const set = byYearMap.get(year) ?? new Set<number>();
    set.add(month);
    byYearMap.set(year, set);
  }

  const byYear: BloomYearRecord[] = Array.from(byYearMap.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([year, months]) => ({
      year,
      observedMonths: Array.from(months).sort((a, b) => a - b)
    }));

  return {
    expectedMonths,
    isNonFlowering,
    byYear,
    totalBloomObservations
  };
}

function computeRecentIntervalAvg(
  dates: readonly string[] | undefined,
  cutoffYmd: string,
  todayStr: string,
  maxIntervals = 5
): { avg: number | null; recentDates: string[] } {
  if (!dates || dates.length < 2) return { avg: null, recentDates: dates ? dates.slice() : [] };
  const sorted = dates.filter(isYmd).slice().sort();
  const recentDates = sorted.filter((d) => d >= cutoffYmd && d <= todayStr);
  const intervals: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (!prev || !curr) continue;
    if (curr < cutoffYmd || curr > todayStr) continue;
    const diff = daysBetween(prev, curr);
    if (diff > 0) intervals.push(diff);
  }
  if (intervals.length === 0) return { avg: null, recentDates };
  const tail = intervals.slice(-maxIntervals);
  const sum = tail.reduce((acc, v) => acc + v, 0);
  return { avg: round1(sum / tail.length), recentDates };
}

export function computePlantCareRollup(
  plant: Plant,
  state: GardenState,
  observations: readonly Observation[],
  today: YmdParts,
  weather: WeatherSummary | null,
  species: BotanicalSpecies | null,
  careStatus: PlantCareStatus
): PlantCareRollup {
  const waterDates = (state.watering[plant.id] ?? []).filter(isYmd);
  const feedDates = (state.feeding[plant.id] ?? []).filter(isYmd);
  const activeObs = observations.filter((o) => !o.deleted);
  const obsDates = activeObs.map((o) => o.date).filter(isYmd);

  const allDates = [...waterDates, ...feedDates, ...obsDates].sort();
  const firstRecordDate = allDates[0] ?? null;
  const daysInCollection = firstRecordDate
    ? Math.max(0, daysBetween(firstRecordDate, today.str))
    : null;

  const { avg: recentActualIntervalDays } = computeRecentIntervalAvg(
    waterDates,
    addDays(today.str, -90),
    today.str,
    5
  );

  const targetIntervalDays = round1(careStatus.iv);
  const cadenceRatio =
    recentActualIntervalDays !== null && careStatus.iv > 0
      ? Math.round((recentActualIntervalDays / careStatus.iv) * 100) / 100
      : null;

  const adherenceLabel =
    cadenceRatio === null
      ? 'Мало данных'
      : cadenceRatio < 0.75
        ? 'Чаще графика'
        : cadenceRatio > 1.35
          ? 'Реже графика'
          : 'По графику';

  const recentStart = addDays(today.str, -6);
  const recentDays = (weather?.daily ?? []).filter(
    (d) => d.date >= recentStart && d.date <= today.str
  );
  const avgRecentDryingFactor = recentDays.length
    ? Math.round(
        (recentDays.reduce((s, d) => s + d.dryingFactor, 0) / recentDays.length) * 100
      ) / 100
    : null;

  let hotDaysWhileOverdue = 0;
  let peakTmaxC: number | null = null;
  if (
    !careStatus.isHome &&
    careStatus.nextWindow &&
    careStatus.daysUntilDue !== null &&
    careStatus.daysUntilDue < 0 &&
    weather?.daily.length
  ) {
    const overdueStart = careStatus.nextWindow[0];
    const overdueDays = weather.daily.filter(
      (d) => d.date >= overdueStart && d.date <= today.str
    );
    for (const d of overdueDays) {
      if (peakTmaxC === null || d.tmaxC > peakTmaxC) peakTmaxC = d.tmaxC;
      if (d.dryingFactor >= 1.2 || d.tmaxC >= 30) {
        hotDaysWhileOverdue++;
      }
    }
  }

  let level: WaterStressSummary['level'] = 'none';
  if (
    hotDaysWhileOverdue >= 2 ||
    (careStatus.daysUntilDue !== null &&
      careStatus.daysUntilDue <= -3 &&
      hotDaysWhileOverdue >= 1)
  ) {
    level = 'high';
  } else if (hotDaysWhileOverdue >= 1) {
    level = 'mild';
  }

  const detail =
    level === 'none'
      ? 'Водный стресс не выявлен'
      : `Просрочка полива на ${Math.abs(careStatus.daysUntilDue ?? 0)} дн. при жаркой погоде (${hotDaysWhileOverdue} жарк. дн., пик ${peakTmaxC ?? '—'}°C)`;

  return {
    firstRecordDate,
    daysInCollection,
    totalWaterings: waterDates.length,
    totalFeedings: feedDates.length,
    totalObservations: activeObs.length,
    targetIntervalDays,
    avgActualIntervalDays: careStatus.avgActualInterval,
    recentActualIntervalDays,
    cadenceRatio,
    adherenceLabel,
    waterStress: {
      level,
      hotDaysWhileOverdue,
      peakTmaxC,
      avgRecentDryingFactor,
      detail
    },
    bloom: computeBloomSummary(plant, activeObs, state.settings, species)
  };
}

export function evaluatePlantHealthAlerts(
  plant: Plant,
  state: GardenState,
  today: YmdParts,
  weather: WeatherSummary | null,
  species: BotanicalSpecies | null,
  careStatus: PlantCareStatus,
  rollup: PlantCareRollup,
  issueArcs: readonly IssueArc[]
): HealthAlert[] {
  const alerts: HealthAlert[] = [];

  for (const arc of issueArcs) {
    if (arc.status !== 'open') continue;
    const lastEntry = arc.entries[arc.entries.length - 1] ?? arc.rootObservation;
    const symptomNote = arc.symptoms.length
      ? `Симптомы: ${arc.symptoms.slice(0, 3).join(', ')}. `
      : '';
    if (arc.daysSinceLastUpdate >= 14) {
      alerts.push({
        id: `stale_${plant.id}_${arc.id}`,
        plantId: plant.id,
        plantName: plant.ru,
        kind: 'stale-problem',
        severity: 'alert',
        title: 'Проблема без обновления >= 14 дн.',
        reason: `${symptomNote}Последняя заметка от ${formatDateRu(arc.lastUpdateDate)} (${arc.daysSinceLastUpdate} дн. назад) — проверьте состояние или отметьте восстановление.`,
        citedDates: [arc.openedDate, arc.lastUpdateDate].filter(
          (d, i, a) => a.indexOf(d) === i
        ),
        metrics: { daysSinceLastUpdate: arc.daysSinceLastUpdate }
      });
    } else {
      const snippet = lastEntry.text ? ` «${lastEntry.text.slice(0, 70)}»` : '';
      alerts.push({
        id: `active_${plant.id}_${arc.id}`,
        plantId: plant.id,
        plantName: plant.ru,
        kind: 'active-problem',
        severity: 'alert',
        title: 'Активная проблема',
        reason: `${symptomNote}Запись от ${formatDateRu(arc.openedDate)}${snippet}.`,
        citedDates: [arc.openedDate]
      });
    }
  }

  if (!careStatus.isHome && (plant.sun <= 1 || species?.category === 'fern-palm') && weather?.daily.length) {
    const horizonEnd = addDays(today.str, 2);
    const tempThresh = state.settings.facing === 'west' ? 27 : 29;
    const monthlyUv = getUvCurve(state.settings)[today.m - 1] ?? 6;
    const riskyDays = weather.daily.filter(
      (d) =>
        d.date >= today.str &&
        d.date <= horizonEnd &&
        d.tmaxC >= tempThresh &&
        (d.cloudDayAvg <= 55 || monthlyUv >= 8)
    );
    if (riskyDays.length > 0) {
      const maxTmax = Math.max(...riskyDays.map((d) => d.tmaxC));
      const severe = maxTmax >= (state.settings.facing === 'west' ? 30 : 32);
      const dates = riskyDays.map((d) => d.date);
      alerts.push({
        id: `heat_${plant.id}_${today.str}`,
        plantId: plant.id,
        plantName: plant.ru,
        kind: 'heat-uv-shade',
        severity: severe ? 'alert' : 'warn',
        title: 'Риск жары и солнца для тенелюбивого вида',
        reason: `На открытом месте (${facingLabelRu(state.settings.facing)}) ожидается до ${maxTmax}°C (УФ ${monthlyUv}) ${dates.map(formatDateRu).join(', ')} — притените или занесите в дом.`,
        citedDates: dates,
        metrics: { maxTmax, monthlyUv, facing: state.settings.facing }
      });
    }
  }

  const water30Cutoff = addDays(today.str, -30);
  const water30 = (state.watering[plant.id] ?? [])
    .filter((d) => isYmd(d) && d >= water30Cutoff && d <= today.str)
    .sort();
  if (water30.length >= 3) {
    const { avg: recent30Avg } = computeRecentIntervalAvg(
      water30,
      water30Cutoff,
      today.str,
      4
    );
    const curSeason = season(today.m, state.settings.lat);
    const isCoolHumid =
      (rollup.waterStress.avgRecentDryingFactor !== null &&
        rollup.waterStress.avgRecentDryingFactor <= 0.85) ||
      curSeason === 'зима' ||
      careStatus.isHome;
    if (
      recent30Avg !== null &&
      careStatus.iv - recent30Avg >= 1 &&
      ((isCoolHumid && recent30Avg < careStatus.iv * 0.65) ||
        recent30Avg < careStatus.iv * 0.5)
    ) {
      const lastThree = water30.slice(-3);
      const contextStr = careStatus.isHome
        ? 'в квартире'
        : rollup.waterStress.avgRecentDryingFactor !== null
          ? `коэфф. высыхания ${rollup.waterStress.avgRecentDryingFactor}`
          : `сезон: ${curSeason}`;
      alerts.push({
        id: `overwater_${plant.id}_${today.str}`,
        plantId: plant.id,
        plantName: plant.ru,
        kind: 'overwatering-risk',
        severity: 'warn',
        title: 'Риск перелива',
        reason: `Фактический средний интервал ${recent30Avg} дн. заметно короче целевого ~${round1(careStatus.iv)} дн. (${contextStr}). Поливы: ${lastThree.map(formatDateRu).join(', ')}.`,
        citedDates: lastThree,
        metrics: {
          recentAvgDays: recent30Avg,
          targetDays: round1(careStatus.iv)
        }
      });
    }
  }

  if (rollup.waterStress.level !== 'none') {
    const cited = careStatus.lastWatered ? [careStatus.lastWatered] : [];
    alerts.push({
      id: `waterstress_${plant.id}_${today.str}`,
      plantId: plant.id,
      plantName: plant.ru,
      kind: 'water-stress',
      severity: rollup.waterStress.level === 'high' ? 'alert' : 'warn',
      title: 'Погодный риск пересыхания',
      reason: `${rollup.waterStress.detail}${careStatus.lastWatered ? ` (последний полив ${formatDateRu(careStatus.lastWatered)})` : ''}.`,
      citedDates: cited,
      metrics: {
        hotDaysWhileOverdue: rollup.waterStress.hotDaysWhileOverdue,
        ...(rollup.waterStress.peakTmaxC !== null
          ? { peakTmaxC: rollup.waterStress.peakTmaxC }
          : {})
      }
    });
  }

  return alerts;
}

export function buildPlantDevelopmentSummary(
  plant: Plant,
  state: GardenState,
  plantObservations: readonly Observation[],
  today: YmdParts,
  weather: WeatherSummary | null,
  species: BotanicalSpecies | null
): PlantDevelopmentSummary {
  const timeline = plantObservations.filter((o) => !o.deleted).slice().sort(compareObsDesc);
  const careStatus = getPlantCareStatus(plant, state, today, weather?.wxd ?? null);
  const issueArcs = buildIssueArcs(timeline, today.str);
  const rollup = computePlantCareRollup(
    plant,
    state,
    timeline,
    today,
    weather,
    species,
    careStatus
  );
  const alerts = evaluatePlantHealthAlerts(
    plant,
    state,
    today,
    weather,
    species,
    careStatus,
    rollup,
    issueArcs
  );
  const photos = selectComparisonPhotos(plant, timeline);
  const openProblemCount = issueArcs.filter((a) => a.status !== 'resolved').length;
  const resolvedProblemCount = issueArcs.filter((a) => a.status === 'resolved').length;

  return {
    plantId: plant.id,
    asOfDate: today.str,
    careStatus,
    rollup,
    issueArcs,
    openProblemCount,
    resolvedProblemCount,
    alerts,
    photos,
    timeline
  };
}

export function evaluateGardenHealthAlerts(
  state: GardenState,
  plants: readonly Plant[],
  observations: readonly Observation[],
  today: YmdParts,
  weather: WeatherSummary | null,
  botanicalDb: readonly BotanicalSpecies[]
): HealthAlert[] {
  const obsByPlant = new Map<string, Observation[]>();
  for (const o of observations) {
    if (o.deleted) continue;
    const list = obsByPlant.get(o.plantId) ?? [];
    list.push(o);
    obsByPlant.set(o.plantId, list);
  }

  const all: HealthAlert[] = [];
  for (const plant of plants) {
    if (plant.deleted) continue;
    const species = plant.speciesId
      ? getSpeciesById(botanicalDb, plant.speciesId)
      : matchPlantToSpecies(plant, botanicalDb);
    const summary = buildPlantDevelopmentSummary(
      plant,
      state,
      obsByPlant.get(plant.id) ?? [],
      today,
      weather,
      species
    );
    all.push(...summary.alerts);
  }

  all.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'alert' ? -1 : 1;
    return a.plantName.localeCompare(b.plantName, 'ru');
  });

  return all;
}
