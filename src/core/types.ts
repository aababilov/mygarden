import { z } from 'zod';

export type Facing = 'west' | 'east' | 'south' | 'north';

export type HealthStatus = 'thriving' | 'stable' | 'stressed' | 'critical' | 'recovering';

export const FacingSchema = z.enum(['west', 'east', 'south', 'north']);

export const HealthStatusSchema = z.enum([
  'thriving',
  'stable',
  'stressed',
  'critical',
  'recovering'
]);

export interface PlantOrigin {
  t: string;
  r?: unknown[];
  c?: unknown[];
  pt?: unknown[];
}

export interface PlantPhotos {
  own: string | null;
  ref: string | null;
  flw: string | null;
}

export interface Plant {
  id: string;
  idx: string;
  order: number;
  speciesId?: string | null;
  ru: string;
  en: string;
  lat: string;
  sun: number;
  water: number;
  mist: boolean;
  iv: [number, number];
  feed: number[];
  bloom: number[];
  rare: string;
  flwNote: string;
  noRef: boolean;
  light: string;
  wat: string;
  fert: string;
  blm: string;
  west: string;
  indoor: string;
  origin: PlantOrigin;
  nativePath: string;
  cont: string;
  flowerColors: string[];
  fertPlan: [unknown, string] | null;
  primaryPhotoKind: string;
  photos: PlantPhotos;
  deleted: boolean;
  updatedAt: string;
}

export interface Fertilizer {
  id: string;
  name: string;
  photoId: string | null;
  for: string;
  comp: unknown[];
  dose: unknown[];
  when: string;
  warn: string;
  deleted: boolean;
  updatedAt: string;
}

export interface Observation {
  id: string;
  plantId: string;
  date: string;
  text: string;
  tags: string[];
  photoIds: string[];
  healthStatus?: HealthStatus | null;
  symptoms?: string[];
  linkedObservationId?: string | null;
  createdAt: string;
  updatedAt: string;
  deleted: boolean;
}

export interface HomeEntry {
  value: boolean;
  updatedAt: string;
}

export interface PhotoIndexEntry {
  driveFileId: string | null;
  md5: string | null;
  mimeType: string;
  updatedAt: string;
  deleted: boolean;
}

export interface GardenSettings {
  title: string;
  locationName: string;
  lat: number | null;
  lon: number | null;
  timezone: string;
  facing: Facing;
  tmax: number[] | null;
  uv: number[] | null;
  feedStart: string;
  updatedAt: string;
}

export interface GardenState {
  schemaVersion: number;
  settings: GardenSettings;
  plants: Plant[];
  fertilizers: Fertilizer[];
  watering: Record<string, string[]>;
  feeding: Record<string, string[]>;
  home: Record<string, HomeEntry>;
  observations: Observation[];
  photoIndex: Record<string, PhotoIndexEntry>;
}

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

export type GeminiModelId = string;

export interface AiConfig {
  apiKey: string;
  model: GeminiModelId;
  enableSearchGrounding?: boolean;
}

export const GardenSettingsSchema = z
  .object({
    title: z.string().optional(),
    locationName: z.string().optional(),
    lat: z.union([z.number(), z.string(), z.null()]).optional(),
    lon: z.union([z.number(), z.string(), z.null()]).optional(),
    timezone: z.string().optional(),
    facing: z.string().optional(),
    tmax: z.array(z.number()).length(12).nullable().optional(),
    uv: z.array(z.number()).length(12).nullable().optional(),
    feedStart: z.string().optional(),
    updatedAt: z.string().optional()
  })
  .passthrough();

export const PlantSchema = z
  .object({
    id: z.string().min(1)
  })
  .passthrough();

export const ObservationSchema = z
  .object({
    id: z.string().min(1)
  })
  .passthrough();

export const FertilizerSchema = z
  .object({
    id: z.string().min(1)
  })
  .passthrough();

export const PhotoIndexEntrySchema = z.object({}).passthrough();

export const GardenStateSchema = z
  .object({
    schemaVersion: z.number().optional(),
    settings: GardenSettingsSchema.optional(),
    plants: z.array(z.unknown()).optional(),
    fertilizers: z.array(z.unknown()).optional(),
    watering: z.record(z.string(), z.unknown()).optional(),
    feeding: z.record(z.string(), z.unknown()).optional(),
    home: z.record(z.string(), z.unknown()).optional(),
    observations: z.array(z.unknown()).optional(),
    photoIndex: z.record(z.string(), z.unknown()).optional()
  })
  .passthrough();

export const OpenMeteoHourlySchema = z.object({
  time: z.array(z.string()),
  temperature_2m: z.array(z.number()),
  relative_humidity_2m: z.array(z.number()),
  cloud_cover: z.array(z.number()),
  precipitation: z.array(z.number()).optional()
});

export type OpenMeteoHourly = z.infer<typeof OpenMeteoHourlySchema>;
