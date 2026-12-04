import type { BotanicalSpecies } from '../botany.js';
import { season } from '../climate.js';
import {
  buildPlantDevelopmentSummary,
  isProblemObservation,
  type HealthAlert,
  type PlantDevelopmentSummary,
  type PlantPhotoPoint
} from '../development.js';
import { addDays, isYmd, type YmdParts } from '../ui-helpers.js';
import type { WeatherDaySummary, WeatherSummary } from '../weather.js';
import type { Facing, GardenState, HealthStatus, Observation, Plant } from '../types.js';
import { AI_PROMPT_VERSION, type ClarifyingAnswer } from './schema.js';

export interface AiPhotoInput {
  photoId: string;
  label: string;
  date: string | null;
  role: 'baseline' | 'recent' | 'problem';
  mimeType: 'image/jpeg';
  base64Data: string;
  sha256: string;
}

export interface ContextPhotoSelection {
  point: PlantPhotoPoint;
  role: 'baseline' | 'recent' | 'problem';
}

export interface ContextSpeciesProfile {
  id: string;
  scientificName: string;
  family: string;
  category: BotanicalSpecies['category'];
  nativeRegionEn: string;
  sun: number;
  water: number;
  mist: boolean;
  iv: [number, number];
  indoorSuitable: boolean;
  minTempC: number;
  toxicity: string | null;
  commonPests: string[];
}

export interface ContextObservationItem {
  id: string;
  date: string;
  tags: string[];
  healthStatus: HealthStatus | null;
  symptoms: string[];
  linkedObservationId: string | null;
  text: string;
  photoCount: number;
}

export interface ContextWeatherStats {
  daysCount: number;
  minTminC: number | null;
  maxTmaxC: number | null;
  avgRhPct: number | null;
  totalPrecipMm: number;
  hotDaysOver30C: number;
  avgDryingFactor: number | null;
}

export interface GeminiContextPack {
  promptVersion: string;
  asOfDate: string;
  plant: {
    id: string;
    ru: string;
    en: string;
    lat: string;
    sun: number;
    water: number;
    mist: boolean;
    iv: [number, number];
    isHome: boolean;
    notes: {
      light: string;
      wat: string;
      fert: string;
      west: string;
      indoor: string;
    };
  };
  species: ContextSpeciesProfile | null;
  environment: {
    facing: Facing;
    hemisphere: 'north' | 'south' | 'unknown';
    latBand: string | null;
    season: string;
  };
  careLast30Days: {
    waterDates: string[];
    feedDates: string[];
    lastWatered: string | null;
    lastFed: string | null;
    nextWindow: [string, string, string] | null;
    targetIntervalDays: number;
    recentActualIntervalDays: number | null;
    adherenceLabel: string;
    daysInCollection: number | null;
  };
  weatherLast30Days: ContextWeatherStats | null;
  recent7Days: WeatherDaySummary[];
  deterministicAlerts: Array<
    Pick<HealthAlert, 'kind' | 'severity' | 'title' | 'reason' | 'citedDates'>
  >;
  observations: ContextObservationItem[];
  photos: AiPhotoInput[];
  clarifyingAnswers: ClarifyingAnswer[];
  validDates: string[];
  contextHash: string;
}

export function selectContextPhotoPoints(
  dev: PlantDevelopmentSummary
): ContextPhotoSelection[] {
  const selected: ContextPhotoSelection[] = [];
  const usedIds = new Set<string>();

  if (dev.photos.before) {
    selected.push({ point: dev.photos.before, role: 'baseline' });
    usedIds.add(dev.photos.before.photoId);
  }

  // Find latest photo attached to a problem observation (timeline is sorted descending).
  for (const obs of dev.timeline) {
    if (!isProblemObservation(obs) || obs.photoIds.length === 0) continue;
    const pid = obs.photoIds[0];
    if (!pid || usedIds.has(pid)) continue;
    const pt = dev.photos.allPhotos.find((p) => p.photoId === pid);
    if (pt) {
      selected.push({ point: pt, role: 'problem' });
      usedIds.add(pid);
      break;
    }
  }

  if (dev.photos.after && !usedIds.has(dev.photos.after.photoId)) {
    selected.push({ point: dev.photos.after, role: 'recent' });
    usedIds.add(dev.photos.after.photoId);
  }

  return selected.slice(0, 3);
}

function summarizeWeatherStats(days: readonly WeatherDaySummary[]): ContextWeatherStats | null {
  if (!days.length) return null;
  const minTminC = Math.round(Math.min(...days.map((d) => d.tminC)) * 10) / 10;
  const maxTmaxC = Math.round(Math.max(...days.map((d) => d.tmaxC)) * 10) / 10;
  const avgRhPct = Math.round(days.reduce((s, d) => s + d.rhDayAvg, 0) / days.length);
  const totalPrecipMm = Math.round(days.reduce((s, d) => s + d.precipMm, 0) * 10) / 10;
  const hotDaysOver30C = days.filter((d) => d.tmaxC >= 30).length;
  const avgDryingFactor =
    Math.round((days.reduce((s, d) => s + d.dryingFactor, 0) / days.length) * 100) / 100;
  return {
    daysCount: days.length,
    minTminC,
    maxTmaxC,
    avgRhPct,
    totalPrecipMm,
    hotDaysOver30C,
    avgDryingFactor
  };
}

function formatLatBand(lat: number | null): string | null {
  if (lat === null || !Number.isFinite(lat)) return null;
  const rounded = Math.round(Math.abs(lat));
  const dir = lat >= 0 ? 'N' : 'S';
  return `~${rounded}°${dir}`;
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback FNV-1a 64-bit style hex if subtle crypto is unavailable in an environment.
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (const b of bytes) {
    h1 = Math.imul(h1 ^ b, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ b, 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

export interface BuildGeminiContextPackParams {
  plant: Plant;
  state: GardenState;
  plantObservations: readonly Observation[];
  today: YmdParts;
  weather: WeatherSummary | null;
  species: BotanicalSpecies | null;
  photos?: AiPhotoInput[];
  clarifyingAnswers?: ClarifyingAnswer[];
}

export async function buildGeminiContextPack({
  plant,
  state,
  plantObservations,
  today,
  weather,
  species,
  photos = [],
  clarifyingAnswers = []
}: BuildGeminiContextPackParams): Promise<GeminiContextPack> {
  const dev = buildPlantDevelopmentSummary(
    plant,
    state,
    plantObservations,
    today,
    weather,
    species
  );

  const cutoff30 = addDays(today.str, -30);
  const cutoff7 = addDays(today.str, -6);

  const allWaterDates = (state.watering[plant.id] ?? []).filter(isYmd).sort();
  const allFeedDates = (state.feeding[plant.id] ?? []).filter(isYmd).sort();
  const waterLast30 = allWaterDates.filter((d) => d >= cutoff30 && d <= today.str);
  const feedLast30 = allFeedDates.filter((d) => d >= cutoff30 && d <= today.str);

  const activeObsAsc = dev.timeline.slice().reverse();
  const obsCapped = activeObsAsc.slice(-40);
  const observations: ContextObservationItem[] = obsCapped.map((o) => ({
    id: o.id,
    date: o.date,
    tags: o.tags.slice(),
    healthStatus: o.healthStatus ?? null,
    symptoms: (o.symptoms ?? []).slice(),
    linkedObservationId: o.linkedObservationId ?? null,
    text: o.text,
    photoCount: o.photoIds.length
  }));

  const weatherDays30 = (weather?.daily ?? []).filter(
    (d) => d.date >= cutoff30 && d.date <= today.str
  );
  const recent7Days = (weather?.daily ?? []).filter(
    (d) => d.date >= cutoff7 && d.date <= today.str
  );

  const validDateSet = new Set<string>([today.str]);
  for (const o of activeObsAsc) {
    if (isYmd(o.date)) validDateSet.add(o.date);
  }
  for (const d of allWaterDates) validDateSet.add(d);
  for (const d of allFeedDates) validDateSet.add(d);

  const hemisphere: 'north' | 'south' | 'unknown' =
    state.settings.lat === null
      ? 'unknown'
      : state.settings.lat >= 0
        ? 'north'
        : 'south';

  const normalizedAnswers = clarifyingAnswers
    .map((ca) => ({ question: ca.question.trim(), answer: ca.answer.trim() }))
    .filter((ca) => ca.question && ca.answer);

  const payloadWithoutHash: Omit<GeminiContextPack, 'contextHash'> = {
    promptVersion: AI_PROMPT_VERSION,
    asOfDate: today.str,
    plant: {
      id: plant.id,
      ru: plant.ru,
      en: plant.en,
      lat: plant.lat,
      sun: plant.sun,
      water: plant.water,
      mist: plant.mist,
      iv: [plant.iv[0], plant.iv[1]],
      isHome: dev.careStatus.isHome,
      notes: {
        light: plant.light,
        wat: plant.wat,
        fert: plant.fert,
        west: plant.west,
        indoor: plant.indoor
      }
    },
    species: species
      ? {
          id: species.id,
          scientificName: species.scientificName,
          family: species.family,
          category: species.category,
          nativeRegionEn: species.origin.regionEn,
          sun: species.sun,
          water: species.water,
          mist: Boolean(species.mist),
          iv: [species.iv[0], species.iv[1]],
          indoorSuitable: species.indoorSuitable,
          minTempC: species.minTempC,
          toxicity: species.toxicity ?? null,
          commonPests: species.commonPests.slice()
        }
      : null,
    environment: {
      facing: state.settings.facing,
      hemisphere,
      latBand: formatLatBand(state.settings.lat),
      season: season(today.m, state.settings.lat)
    },
    careLast30Days: {
      waterDates: waterLast30,
      feedDates: feedLast30,
      lastWatered: dev.careStatus.lastWatered,
      lastFed: dev.careStatus.lastFed,
      nextWindow: dev.careStatus.nextWindow,
      targetIntervalDays: dev.rollup.targetIntervalDays,
      recentActualIntervalDays: dev.rollup.recentActualIntervalDays,
      adherenceLabel: dev.rollup.adherenceLabel,
      daysInCollection: dev.rollup.daysInCollection
    },
    weatherLast30Days: summarizeWeatherStats(weatherDays30),
    recent7Days,
    deterministicAlerts: dev.alerts.map((a) => ({
      kind: a.kind,
      severity: a.severity,
      title: a.title,
      reason: a.reason,
      citedDates: a.citedDates.slice()
    })),
    observations,
    photos,
    clarifyingAnswers: normalizedAnswers,
    validDates: Array.from(validDateSet).sort()
  };

  const hashInput = {
    ...payloadWithoutHash,
    photos: photos.map((p) => ({
      photoId: p.photoId,
      role: p.role,
      date: p.date,
      sha256: p.sha256
    }))
  };
  const contextHash = await sha256Hex(JSON.stringify(hashInput));

  return {
    ...payloadWithoutHash,
    contextHash
  };
}
