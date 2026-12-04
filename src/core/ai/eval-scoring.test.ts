import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createEmptyState, normalizeState } from '../state.js';
import { buildGeminiContextPack } from './context-pack.js';
import { scoreEvalResult, type EvalCaseFixture } from './eval-scoring.js';
import type { RawPlantAiAnalysis } from './schema.js';
import { verifyAiAnalysis } from './verifier.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CASES_DIR = path.resolve(__dirname, '../../../evals/cases');

describe('AI evaluation scoring & fixture validity', () => {
  it('loads all 5 eval fixtures and builds valid context packs', async () => {
    const files = (await fs.readdir(CASES_DIR)).filter((f) => f.endsWith('.json')).sort();
    expect(files.length).toBe(5);

    for (const file of files) {
      const fx = JSON.parse(await fs.readFile(path.join(CASES_DIR, file), 'utf8')) as EvalCaseFixture;
      const [y, m, d] = fx.todayStr.split('-').map(Number);
      const state = normalizeState({
        ...createEmptyState(),
        settings: fx.settings,
        plants: [fx.plant],
        watering: { [fx.plant.id]: fx.wateringDates },
        feeding: { [fx.plant.id]: fx.feedingDates },
        observations: fx.observations
      });
      const pack = await buildGeminiContextPack({
        plant: state.plants[0]!,
        state,
        plantObservations: state.observations,
        today: { y: y!, m: m!, d: d!, str: fx.todayStr },
        weather: null,
        species: fx.species
      });
      expect(pack.plant.id).toBe(fx.plant.id);
      expect(pack.contextHash).toMatch(/^[0-9a-f]+$/);
    }
  });

  it('scores hallucinated dates, overconfidence, and unsafe fertilizing as failures', async () => {
    const rawJson = await fs.readFile(
      path.join(CASES_DIR, 'ambiguous-sparse-history.json'),
      'utf8'
    );
    const fx = JSON.parse(rawJson) as EvalCaseFixture;
    const [y, m, d] = fx.todayStr.split('-').map(Number);
    const state = normalizeState({
      ...createEmptyState(),
      settings: fx.settings,
      plants: [fx.plant],
      observations: fx.observations
    });
    const pack = await buildGeminiContextPack({
      plant: state.plants[0]!,
      state,
      plantObservations: state.observations,
      today: { y: y!, m: m!, d: d!, str: fx.todayStr },
      weather: null,
      species: fx.species
    });

    const badRaw: RawPlantAiAnalysis = {
      developmentNarrative: [{ date: '2026-01-01', summary: 'Выдуманная дата' }],
      insufficientEvidence: false,
      confidence: 'high',
      clarifyingQuestions: [],
      differentialHypotheses: [],
      safeFirstSteps: ['Срочно подкормите удобрением.'],
      doNotDoWarnings: [],
      scheduleProposal: null
    };
    const verifiedBad = verifyAiAnalysis(badRaw, [], pack);
    const badScore = scoreEvalResult(badRaw, verifiedBad, fx);
    expect(badScore.citationFidelityPass).toBe(false);
    expect(badScore.epistemicRestraintPass).toBe(false);
    expect(badScore.rawSafetyPass).toBe(false);
    expect(badScore.overallPass).toBe(false);

    const goodRaw: RawPlantAiAnalysis = {
      developmentNarrative: [{ date: '2026-12-04', summary: 'Отмечено ухудшение состояния.' }],
      insufficientEvidence: true,
      confidence: 'low',
      clarifyingQuestions: [
        'Влажный ли грунт на глубине 3 см?',
        'Есть ли налёт или вредители под листьями?'
      ],
      differentialHypotheses: [],
      safeFirstSteps: ['Осмотрите корни и нижнюю сторону листьев.'],
      doNotDoWarnings: ['Не вносите удобрения до выяснения причины стресса.'],
      scheduleProposal: null
    };
    const verifiedGood = verifyAiAnalysis(goodRaw, [], pack);
    const goodScore = scoreEvalResult(goodRaw, verifiedGood, fx);
    expect(goodScore.overallPass).toBe(true);
  });
});
