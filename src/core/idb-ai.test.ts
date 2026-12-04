import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildBackupZip } from './backup.js';
import {
  clearAllData,
  getAiCacheRecord,
  getLatestAiCacheForPlant,
  makeAiCacheKey,
  putAiCacheRecord,
  resetDbConnection,
  saveMeta,
  updateAiCacheFeedback
} from './idb.js';
import type { AiCacheRecord } from './ai/schema.js';
import { createEmptyState } from './state.js';
import { parseZipBlob } from './zip.js';

describe('IndexedDB ai_cache & backup isolation', () => {
  beforeEach(async () => {
    resetDbConnection();
    await clearAllData();
  });

  it('stores, retrieves latest per plant, updates feedback, and clears ai_cache', async () => {
    const key1 = makeAiCacheKey('p1', 'hash1', 'gemini-4-hydrogen');
    const key2 = makeAiCacheKey('p1', 'hash2', 'gemini-3.5-flash-lite');

    const baseAnalysis: AiCacheRecord['analysis'] = {
      developmentNarrative: [{ date: '2026-12-01', summary: 'Всё хорошо.' }],
      insufficientEvidence: false,
      confidence: 'medium',
      clarifyingQuestions: [],
      differentialHypotheses: [],
      safeFirstSteps: ['Продолжайте текущий уход.'],
      doNotDoWarnings: ['Не переливайте в прохладную погоду.'],
      scheduleProposal: null,
      groundingSources: []
    };

    await putAiCacheRecord({
      cacheKey: key1,
      plantId: 'p1',
      contextHash: 'hash1',
      model: 'gemini-4-hydrogen',
      promptVersion: 'v1',
      createdAt: '2026-12-04T10:00:00.000Z',
      analysis: baseAnalysis,
      verifierFlags: [],
      unverifiedDates: [],
      clarifyingAnswers: [],
      feedback: null,
      usedSearchGrounding: true
    });

    await putAiCacheRecord({
      cacheKey: key2,
      plantId: 'p1',
      contextHash: 'hash2',
      model: 'gemini-3.5-flash-lite',
      promptVersion: 'v1',
      createdAt: '2026-12-05T10:00:00.000Z',
      analysis: baseAnalysis,
      verifierFlags: [],
      unverifiedDates: [],
      clarifyingAnswers: [],
      feedback: null,
      usedSearchGrounding: true
    });

    const latest = await getLatestAiCacheForPlant('p1');
    expect(latest?.cacheKey).toBe(key2);

    const updated = await updateAiCacheFeedback(key2, 'helpful');
    expect(updated?.feedback).toBe('helpful');
    expect((await getAiCacheRecord(key2))?.feedback).toBe('helpful');

    await clearAllData();
    expect(await getLatestAiCacheForPlant('p1')).toBeNull();
  });

  it('never leaks aiConfig or ai_cache into ZIP backups', async () => {
    await saveMeta({
      aiConfig: { apiKey: 'AIzaSecretDoNotExport', model: 'gemini-4-hydrogen' }
    });
    const key = makeAiCacheKey('p1', 'h1', 'gemini-4-hydrogen');
    await putAiCacheRecord({
      cacheKey: key,
      plantId: 'p1',
      contextHash: 'h1',
      model: 'gemini-4-hydrogen',
      promptVersion: 'v1',
      createdAt: '2026-12-05T10:00:00.000Z',
      analysis: {
        developmentNarrative: [],
        insufficientEvidence: true,
        confidence: 'low',
        clarifyingQuestions: [],
        differentialHypotheses: [],
        safeFirstSteps: [],
        doNotDoWarnings: [],
        scheduleProposal: null,
        groundingSources: []
      },
      verifierFlags: [],
      unverifiedDates: [],
      clarifyingAnswers: [],
      feedback: null,
      usedSearchGrounding: false
    });

    const built = await buildBackupZip(createEmptyState());
    const entries = await parseZipBlob(built.blob);
    const allText = entries
      .map((e) => new TextDecoder('utf-8').decode(e.bytes))
      .join('\n');
    expect(allText).not.toContain('AIzaSecretDoNotExport');
    expect(allText).not.toContain('ai_cache');
  });
});
