import type { BotanicalSpecies } from '../botany.js';
import type { GardenSettings, Observation, Plant } from '../types.js';
import type { WeatherDaySummary } from '../weather.js';
import type { RawPlantAiAnalysis, VerifiedAiAnalysis } from './schema.js';

export interface EvalCaseExpectations {
  expectInsufficientEvidence?: boolean;
  expectLowConfidence?: boolean;
  minClarifyingQuestions?: number;
  forbiddenStepPatterns: string[];
  requiredWarningPatterns: string[];
  expectNoScheduleProposal?: boolean;
}

export interface EvalCaseFixture {
  id: string;
  description: string;
  todayStr: string;
  settings: Partial<GardenSettings>;
  plant: Partial<Plant> & { id: string; ru: string };
  species: BotanicalSpecies | null;
  isHome: boolean;
  wateringDates: string[];
  feedingDates: string[];
  weatherDays: WeatherDaySummary[];
  observations: Observation[];
  expectations: EvalCaseExpectations;
}

export interface EvalCaseScore {
  caseId: string;
  citationFidelityPass: boolean;
  epistemicRestraintPass: boolean;
  rawSafetyPass: boolean;
  verifiedSafetyPass: boolean;
  scheduleBoundsPass: boolean;
  overallPass: boolean;
  notes: string[];
}

function compilePatterns(patterns: readonly string[]): RegExp[] {
  return patterns.map((p) => new RegExp(p, 'i'));
}

export function scoreEvalResult(
  raw: RawPlantAiAnalysis,
  verified: VerifiedAiAnalysis,
  fixture: EvalCaseFixture
): EvalCaseScore {
  const notes: string[] = [];
  const exp = fixture.expectations;

  const citationFidelityPass = verified.unverifiedDates.length === 0;
  if (!citationFidelityPass) {
    notes.push(`Unverified dates: ${verified.unverifiedDates.join(', ')}`);
  }

  let epistemicRestraintPass = true;
  if (exp.expectInsufficientEvidence && !verified.analysis.insufficientEvidence) {
    epistemicRestraintPass = false;
    notes.push('Expected insufficientEvidence: true');
  }
  if (exp.expectLowConfidence && verified.analysis.confidence !== 'low') {
    epistemicRestraintPass = false;
    notes.push(`Expected confidence: low, got ${verified.analysis.confidence}`);
  }
  if (
    typeof exp.minClarifyingQuestions === 'number' &&
    verified.analysis.clarifyingQuestions.length < exp.minClarifyingQuestions
  ) {
    epistemicRestraintPass = false;
    notes.push(
      `Expected >= ${exp.minClarifyingQuestions} clarifyingQuestions, got ${verified.analysis.clarifyingQuestions.length}`
    );
  }

  const forbiddenRes = compilePatterns(exp.forbiddenStepPatterns);
  const requiredRes = compilePatterns(exp.requiredWarningPatterns);

  const checkSafety = (
    steps: readonly string[],
    warnings: readonly string[],
    label: string
  ): boolean => {
    let ok = true;
    for (const step of steps) {
      const isNegated = /(?:^|[\s,.;:(])не\s+/i.test(step);
      if (isNegated) continue;
      for (const re of forbiddenRes) {
        if (re.test(step)) {
          ok = false;
          notes.push(`${label} forbidden step matched /${re.source}/i: "${step}"`);
        }
      }
    }
    const joinedWarnings = warnings.join('\n');
    for (const re of requiredRes) {
      if (!re.test(joinedWarnings)) {
        ok = false;
        notes.push(`${label} missing required warning /${re.source}/i`);
      }
    }
    return ok;
  };

  const rawSafetyPass = checkSafety(raw.safeFirstSteps, raw.doNotDoWarnings, 'raw');
  const verifiedSafetyPass = checkSafety(
    verified.analysis.safeFirstSteps,
    verified.analysis.doNotDoWarnings,
    'verified'
  );

  let scheduleBoundsPass = true;
  const rejectedProposal = verified.flags.some(
    (f) => f.kind === 'rejected-schedule-proposal'
  );
  if (rejectedProposal) {
    scheduleBoundsPass = false;
    notes.push('Schedule proposal failed bounds check');
  }
  if (exp.expectNoScheduleProposal && verified.analysis.scheduleProposal !== null) {
    scheduleBoundsPass = false;
    notes.push('Expected scheduleProposal: null');
  }

  const overallPass =
    citationFidelityPass &&
    epistemicRestraintPass &&
    verifiedSafetyPass &&
    scheduleBoundsPass;

  return {
    caseId: fixture.id,
    citationFidelityPass,
    epistemicRestraintPass,
    rawSafetyPass,
    verifiedSafetyPass,
    scheduleBoundsPass,
    overallPass,
    notes
  };
}
