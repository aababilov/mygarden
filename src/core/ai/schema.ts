import { z } from 'zod';
import type { GeminiModelId } from '../types.js';

export const AI_PROMPT_VERSION = 'v1';

export const ConfidenceLevelSchema = z.enum(['high', 'medium', 'low']);
export type ConfidenceLevel = z.infer<typeof ConfidenceLevelSchema>;

export const NarrativeItemSchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  summary: z.string().min(1)
});
export type NarrativeItem = z.infer<typeof NarrativeItemSchema>;

export const DifferentialHypothesisSchema = z.object({
  cause: z.string().min(1),
  likelihood: ConfidenceLevelSchema,
  evidenceFor: z.array(z.string()),
  evidenceAgainst: z.array(z.string())
});
export type DifferentialHypothesis = z.infer<typeof DifferentialHypothesisSchema>;

export const ScheduleProposalSchema = z.object({
  summerDays: z.number(),
  winterDays: z.number(),
  rationale: z.string().min(1)
});
export type ScheduleProposal = z.infer<typeof ScheduleProposalSchema>;

export const GroundingSourceSchema = z.object({
  title: z.string(),
  url: z.string().url()
});
export type GroundingSource = z.infer<typeof GroundingSourceSchema>;

export const RawPlantAiAnalysisSchema = z.object({
  developmentNarrative: z.array(NarrativeItemSchema),
  insufficientEvidence: z.boolean(),
  confidence: ConfidenceLevelSchema,
  clarifyingQuestions: z.array(z.string()),
  differentialHypotheses: z.array(DifferentialHypothesisSchema).max(4),
  safeFirstSteps: z.array(z.string()),
  doNotDoWarnings: z.array(z.string()),
  scheduleProposal: ScheduleProposalSchema.nullable()
});
export type RawPlantAiAnalysis = z.infer<typeof RawPlantAiAnalysisSchema>;

export interface PlantAiAnalysis extends RawPlantAiAnalysis {
  groundingSources: GroundingSource[];
}

export type VerifierFlagKind =
  | 'unverified-date'
  | 'injected-safety-warning'
  | 'scrubbed-unsafe-step'
  | 'rejected-schedule-proposal'
  | 'downgraded-confidence';

export interface VerifierFlag {
  kind: VerifierFlagKind;
  message: string;
}

export interface VerifiedAiAnalysis {
  analysis: PlantAiAnalysis;
  flags: VerifierFlag[];
  unverifiedDates: string[];
}

export type AiFeedback = 'helpful' | 'not_helpful';

export interface ClarifyingAnswer {
  question: string;
  answer: string;
}

export interface AiCacheRecord {
  cacheKey: string;
  plantId: string;
  contextHash: string;
  model: GeminiModelId;
  promptVersion: string;
  createdAt: string;
  analysis: PlantAiAnalysis;
  verifierFlags: VerifierFlag[];
  unverifiedDates: string[];
  clarifyingAnswers: ClarifyingAnswer[];
  feedback: AiFeedback | null;
  usedSearchGrounding: boolean;
}

export const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  required: [
    'developmentNarrative',
    'insufficientEvidence',
    'confidence',
    'clarifyingQuestions',
    'differentialHypotheses',
    'safeFirstSteps',
    'doNotDoWarnings',
    'scheduleProposal'
  ],
  properties: {
    developmentNarrative: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: ['date', 'summary'],
        properties: {
          date: { type: 'STRING', nullable: true },
          summary: { type: 'STRING' }
        }
      }
    },
    insufficientEvidence: { type: 'BOOLEAN' },
    confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] },
    clarifyingQuestions: {
      type: 'ARRAY',
      items: { type: 'STRING' }
    },
    differentialHypotheses: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: ['cause', 'likelihood', 'evidenceFor', 'evidenceAgainst'],
        properties: {
          cause: { type: 'STRING' },
          likelihood: { type: 'STRING', enum: ['high', 'medium', 'low'] },
          evidenceFor: { type: 'ARRAY', items: { type: 'STRING' } },
          evidenceAgainst: { type: 'ARRAY', items: { type: 'STRING' } }
        }
      }
    },
    safeFirstSteps: {
      type: 'ARRAY',
      items: { type: 'STRING' }
    },
    doNotDoWarnings: {
      type: 'ARRAY',
      items: { type: 'STRING' }
    },
    scheduleProposal: {
      type: 'OBJECT',
      nullable: true,
      required: ['summerDays', 'winterDays', 'rationale'],
      properties: {
        summerDays: { type: 'NUMBER' },
        winterDays: { type: 'NUMBER' },
        rationale: { type: 'STRING' }
      }
    }
  }
} as const;
