import { describe, expect, it } from 'vitest';
import { createEmptyState, normalizeState } from '../state.js';
import { buildGeminiContextPack } from './context-pack.js';
import { GeminiApiError, analyzePlantWithGemini } from './gemini-client.js';

const TODAY = { y: 2026, m: 12, d: 5, str: '2026-12-05' };

async function makeTestPack() {
  const state = normalizeState({
    ...createEmptyState(),
    plants: [{ id: 'p1', ru: 'Жасмин', iv: [3, 6] }],
    watering: { p1: ['2026-12-03'] }
  });
  return buildGeminiContextPack({
    plant: state.plants[0]!,
    state,
    plantObservations: [],
    today: TODAY,
    weather: null,
    species: null
  });
}

const VALID_PAYLOAD = {
  developmentNarrative: [{ date: '2026-12-03', summary: 'Выполнен плановый полив.' }],
  insufficientEvidence: true,
  confidence: 'low',
  clarifyingQuestions: ['Есть ли бутоны на побегах?'],
  differentialHypotheses: [],
  safeFirstSteps: ['Продолжайте наблюдение.'],
  doNotDoWarnings: ['Не превышайте дозировку удобрений.'],
  scheduleProposal: null
};

describe('Gemini REST client', () => {
  it('sends x-goog-api-key header and extracts groundingMetadata chunks', async () => {
    const pack = await makeTestPack();
    let capturedHeaders: Record<string, string> = {};
    let capturedBody: Record<string, unknown> = {};

    const mockFetch: typeof fetch = async (_url, init) => {
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: JSON.stringify(VALID_PAYLOAD) }] },
              groundingMetadata: {
                groundingChunks: [
                  { web: { uri: 'https://www.rhs.org.uk/plants/jasmine', title: 'RHS Jasmine' } }
                ]
              }
            }
          ]
        }),
        { status: 200 }
      );
    };

    const res = await analyzePlantWithGemini({
      apiKey: 'AIzaTestKey',
      model: 'gemini-4-hydrogen',
      pack,
      fetchImpl: mockFetch
    });

    expect(capturedHeaders['x-goog-api-key']).toBe('AIzaTestKey');
    expect(
      (capturedBody.generationConfig as { thinkingConfig?: { thinkingLevel?: string } })
        ?.thinkingConfig
    ).toEqual({ thinkingLevel: 'LOW' });
    expect(res.usedSearchGrounding).toBe(true);
    expect(res.verified.analysis.groundingSources).toEqual([
      { title: 'RHS Jasmine', url: 'https://www.rhs.org.uk/plants/jasmine' }
    ]);
  });

  it('falls back when HTTP 400 rejects search + responseSchema combination', async () => {
    const pack = await makeTestPack();
    let callCount = 0;

    const mockFetch: typeof fetch = async () => {
      callCount++;
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            error: {
              code: 400,
              message: 'Controlled generation with responseSchema is not supported with google_search tool'
            }
          }),
          { status: 400 }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: `\`\`\`json\n${JSON.stringify(VALID_PAYLOAD)}\n\`\`\`` }]
              }
            }
          ]
        }),
        { status: 200 }
      );
    };

    const res = await analyzePlantWithGemini({
      apiKey: 'AIzaTestKey',
      model: 'gemini-4-hydrogen',
      pack,
      fetchImpl: mockFetch
    });

    expect(callCount).toBe(2);
    expect(res.verified.analysis.developmentNarrative).toHaveLength(1);
  });

  it('maps 401 and 429 HTTP responses to typed GeminiApiError codes', async () => {
    const pack = await makeTestPack();

    await expect(
      analyzePlantWithGemini({
        apiKey: 'bad',
        model: 'gemini-4-hydrogen',
        pack,
        fetchImpl: async () => new Response('{}', { status: 401 })
      })
    ).rejects.toMatchObject({ code: 'auth' });

    let caught429: unknown;
    try {
      await analyzePlantWithGemini({
        apiKey: 'quota',
        model: 'gemini-4-hydrogen',
        pack,
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              error: {
                code: 429,
                message: 'Quota exceeded for metric: requests_per_minute',
                details: [
                  {
                    retryDelay: '12s',
                    violations: [
                      {
                        quotaMetric: 'generativelanguage.googleapis.com/generate_content_free_tier_requests',
                        quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier',
                        quotaValue: '15'
                      }
                    ]
                  }
                ]
              }
            }),
            { status: 429 }
          )
      });
    } catch (err) {
      caught429 = err;
    }
    expect(caught429).toBeInstanceOf(GeminiApiError);
    expect(caught429).toMatchObject({
      code: 'rate_limit',
      message: expect.stringContaining('GenerateRequestsPerMinutePerProjectPerModel-FreeTier')
    });
    expect((caught429 as Error).message).toContain('Quota exceeded for metric: requests_per_minute');
  });

  it('falls back unconditionally to non-grounded JSON mode when HTTP 429 occurs with search grounding enabled', async () => {
    const pack = await makeTestPack();
    let callCount = 0;

    const mockFetch: typeof fetch = async () => {
      callCount++;
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            error: {
              code: 429,
              message: 'Resource exhausted'
            }
          }),
          { status: 429 }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: JSON.stringify(VALID_PAYLOAD) }] }
            }
          ]
        }),
        { status: 200 }
      );
    };

    const res = await analyzePlantWithGemini({
      apiKey: 'AIzaTestKey',
      model: 'gemini-4-hydrogen',
      pack,
      fetchImpl: mockFetch
    });

    expect(callCount).toBe(2);
    expect(res.usedSearchGrounding).toBe(false);
    expect(res.verified.analysis.developmentNarrative).toHaveLength(1);
  });

  it('retries transient HTTP 503 errors and succeeds on subsequent attempt', async () => {
    const pack = await makeTestPack();
    let callCount = 0;

    const mockFetch: typeof fetch = async () => {
      callCount++;
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            error: {
              code: 503,
              message: 'This model is currently experiencing high demand.'
            }
          }),
          { status: 503 }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: JSON.stringify(VALID_PAYLOAD) }] }
            }
          ]
        }),
        { status: 200 }
      );
    };

    const res = await analyzePlantWithGemini({
      apiKey: 'AIzaTestKey',
      model: 'gemini-4-hydrogen',
      pack,
      fetchImpl: mockFetch,
      enableSearchGrounding: false,
      retryBaseDelayMs: 0
    });

    expect(callCount).toBe(2);
    expect(res.usedSearchGrounding).toBe(false);
    expect(res.verified.analysis.developmentNarrative).toHaveLength(1);
  });

  it('retries without thinkingConfig when HTTP 400 rejects thinkingLevel', async () => {
    const pack = await makeTestPack();
    let callCount = 0;
    const seenBodies: Array<Record<string, unknown>> = [];

    const mockFetch: typeof fetch = async (_url, init) => {
      callCount++;
      seenBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            error: {
              code: 400,
              message: 'Unknown field thinkingConfig in generationConfig'
            }
          }),
          { status: 400 }
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: JSON.stringify(VALID_PAYLOAD) }] }
            }
          ]
        }),
        { status: 200 }
      );
    };

    const res = await analyzePlantWithGemini({
      apiKey: 'AIzaTestKey',
      model: 'gemini-4-hydrogen',
      pack,
      fetchImpl: mockFetch,
      enableSearchGrounding: false
    });

    expect(callCount).toBe(2);
    expect(
      (seenBodies[0]?.generationConfig as { thinkingConfig?: unknown })?.thinkingConfig
    ).toEqual({ thinkingLevel: 'LOW' });
    expect(
      (seenBodies[1]?.generationConfig as { thinkingConfig?: unknown })?.thinkingConfig
    ).toBeUndefined();
    expect(res.verified.analysis.developmentNarrative).toHaveLength(1);
  });
});
