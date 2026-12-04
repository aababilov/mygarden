import type { GeminiModelId } from '../types.js';
import type { GeminiContextPack } from './context-pack.js';
import {
  GEMINI_RESPONSE_SCHEMA,
  RawPlantAiAnalysisSchema,
  type GroundingSource,
  type RawPlantAiAnalysis,
  type VerifiedAiAnalysis
} from './schema.js';
import { verifyAiAnalysis } from './verifier.js';

export type GeminiErrorCode =
  | 'missing_key'
  | 'offline'
  | 'auth'
  | 'rate_limit'
  | 'bad_request'
  | 'timeout'
  | 'invalid_response'
  | 'network';

export class GeminiApiError extends Error {
  readonly code: GeminiErrorCode;
  readonly status: number | undefined;

  constructor(code: GeminiErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'GeminiApiError';
    this.code = code;
    this.status = status;
  }
}

export function buildSystemInstruction(): string {
  return [
    'Ты — осторожный, доказательный консультант по уходу за балконными и комнатными растениями.',
    'Отвечай строго на русском языке и возвращай ТОЛЬКО валидный JSON согласно схеме.',
    'КРИТИЧЕСКИЕ ПРАВИЛА БЕЗОПАСНОСТИ И ТОЧНОСТИ:',
    '1. Никогда не выдумывай даты, пересадки, вредителей или события ухода, которых нет в переданном контексте.',
    '2. Каждая дата в developmentNarrative[].date и любые даты YYYY-MM-DD в тексте обязаны точно совпадать с одной из дат из списка validDates (observations, watering, feeding или asOfDate). Если точной даты нет — ставь date: null.',
    '3. Калибровка неопределённости: если фото размыты, не видны корни/почва/изнанка листа или записей мало, ОБЯЗАТЕЛЬНО ставь insufficientEvidence: true, confidence: "low" (или "medium") и формулируй 2–4 конкретных проверяемых вопроса в clarifyingQuestions (влажность грунта на глубине 3 см, состояние нижней стороны листа, запах/цвет корней и т. п.).',
    '4. В differentialHypotheses дай 2–3 взвешенные гипотезы с явными evidenceFor и evidenceAgainst (честно указывая, чего не хватает).',
    '5. Разделяй safeFirstSteps (только обратимые щадящие проверки и стабилизация) и doNotDoWarnings (чего категорически НЕ делать: при ЛЮБОМ стрессе, проблеме или нехватке данных — обязательно явно пиши в doNotDoWarnings не вносить удобрения/подкормки; при риске перелива или влажной почве — явно запрещай полив сырого грунта; для папоротников/чувствительной листвы — не опрыскивать всю крону мылом/маслами без пробы на одном листе; не пересаживать в разгар теплового шока без подтверждения гнили).',
    '6. scheduleProposal возвращай только если история поливов и погода явно показывают систематическое несоответствие интервала; иначе ставь null.'
  ].join('\n');
}

export function buildUserPrompt(pack: GeminiContextPack): string {
  const { photos, ...contextWithoutBase64 } = pack;
  const photoManifest = photos.map((p, idx) => ({
    imageIndex: idx + 1,
    role: p.role,
    date: p.date,
    label: p.label
  }));

  return [
    'Проанализируй состояние и историю развития этого растения и верни строго JSON (без markdown-обёрток).',
    'Схема JSON:',
    '{',
    '  "developmentNarrative": [{ "date": "YYYY-MM-DD" | null, "summary": string }],',
    '  "insufficientEvidence": boolean,',
    '  "confidence": "high" | "medium" | "low",',
    '  "clarifyingQuestions": string[],',
    '  "differentialHypotheses": [{ "cause": string, "likelihood": "high"|"medium"|"low", "evidenceFor": string[], "evidenceAgainst": string[] }],',
    '  "safeFirstSteps": string[],',
    '  "doNotDoWarnings": string[],',
    '  "scheduleProposal": { "summerDays": number, "winterDays": number, "rationale": string } | null',
    '}',
    '',
    'Данные растения и ухода (JSON):',
    JSON.stringify({ ...contextWithoutBase64, attachedPhotos: photoManifest }, null, 2)
  ].join('\n');
}

interface GeminiCandidatePart {
  text?: string;
}

interface GeminiGroundingChunk {
  web?: {
    uri?: string;
    title?: string;
  };
}

interface GeminiResponseBody {
  candidates?: Array<{
    content?: {
      parts?: GeminiCandidatePart[];
    };
    groundingMetadata?: {
      groundingChunks?: GeminiGroundingChunk[];
    };
  }>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
    details?: Array<{
      '@type'?: string;
      retryDelay?: string;
      violations?: Array<{
        quotaMetric?: string;
        quotaId?: string;
        quotaValue?: string;
      }>;
    }>;
  };
}

function formatGeminiErrorDetail(
  body: GeminiResponseBody | null,
  rawErrorText: string
): string {
  const err = body?.error;
  if (!err) return rawErrorText.trim().slice(0, 400);
  const parts: string[] = [];
  if (err.message) parts.push(err.message.trim());
  for (const d of err.details ?? []) {
    if (d.retryDelay) parts.push(`retryDelay=${d.retryDelay}`);
    for (const v of d.violations ?? []) {
      const bits = [v.quotaId, v.quotaMetric, v.quotaValue].filter(Boolean);
      if (bits.length) parts.push(bits.join(' / '));
    }
  }
  return (parts.join(' | ') || rawErrorText.trim()).slice(0, 400);
}

function extractGroundingSources(body: GeminiResponseBody): GroundingSource[] {
  const chunks = body.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const out: GroundingSource[] = [];
  for (const ch of chunks) {
    const uri = ch.web?.uri?.trim();
    if (!uri || !/^https?:\/\//i.test(uri)) continue;
    out.push({
      title: ch.web?.title?.trim() || uri,
      url: uri
    });
  }
  return out;
}

function extractJsonText(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('Response is not valid JSON');
  }
}

export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high' | 'none';

export interface AnalyzePlantParams {
  apiKey: string;
  model: GeminiModelId;
  pack: GeminiContextPack;
  fetchImpl?: typeof fetch;
  enableSearchGrounding?: boolean;
  thinkingLevel?: ThinkingLevel;
  timeoutMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
}

export interface AnalyzePlantResult {
  verified: VerifiedAiAnalysis;
  raw: RawPlantAiAnalysis;
  usedSearchGrounding: boolean;
}

const TRANSIENT_STATUSES = new Set([502, 503, 504]);

async function callWithTransientRetry(
  endpoint: string,
  apiKey: string,
  body: Record<string, unknown>,
  fetchImpl: typeof fetch,
  timeoutMs: number,
  maxRetries: number,
  retryBaseDelayMs: number
): Promise<{ status: number; json: GeminiResponseBody | null; rawErrorText: string }> {
  let attempt = 0;
  while (true) {
    const resp = await callGeminiEndpoint(endpoint, apiKey, body, fetchImpl, timeoutMs);
    if (!TRANSIENT_STATUSES.has(resp.status) || attempt >= maxRetries) {
      return resp;
    }
    attempt++;
    const waitMs = retryBaseDelayMs * attempt;
    if (waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
}

async function callGeminiEndpoint(
  endpoint: string,
  apiKey: string,
  body: Record<string, unknown>,
  fetchImpl: typeof fetch,
  timeoutMs: number
): Promise<{ status: number; json: GeminiResponseBody | null; rawErrorText: string }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify(body),
      signal: ctl.signal
    });
    const text = await res.text();
    let parsed: GeminiResponseBody | null = null;
    try {
      parsed = JSON.parse(text) as GeminiResponseBody;
    } catch {
      parsed = null;
    }
    return { status: res.status, json: parsed, rawErrorText: text };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new GeminiApiError(
        'timeout',
        'Превышено время ожидания ответа Gemini. Попробуйте ещё раз.'
      );
    }
    throw new GeminiApiError(
      'network',
      `Сетевая ошибка при обращении к Gemini: ${err instanceof Error ? err.message : String(err)}`
    );
  } finally {
    clearTimeout(timer);
  }
}

function buildRequestBody(
  pack: GeminiContextPack,
  useSearch: boolean,
  useResponseSchema: boolean,
  thinkingLevel: ThinkingLevel = 'low'
): Record<string, unknown> {
  const parts: Array<Record<string, unknown>> = [{ text: buildUserPrompt(pack) }];
  for (let i = 0; i < pack.photos.length; i++) {
    const ph = pack.photos[i];
    if (!ph) continue;
    parts.push({
      text: `Фото #${i + 1} (${ph.role}${ph.date ? `, дата: ${ph.date}` : ', базовое фото'}): ${ph.label}`
    });
    parts.push({
      inline_data: {
        mime_type: ph.mimeType,
        data: ph.base64Data
      }
    });
  }

  const generationConfig: Record<string, unknown> = {
    temperature: 0.2
  };
  if (thinkingLevel && thinkingLevel !== 'none') {
    generationConfig.thinkingConfig = {
      thinkingLevel: thinkingLevel.toUpperCase()
    };
  }
  if (useResponseSchema) {
    generationConfig.responseMimeType = 'application/json';
    generationConfig.responseSchema = GEMINI_RESPONSE_SCHEMA;
  }

  return {
    system_instruction: {
      parts: [{ text: buildSystemInstruction() }]
    },
    contents: [
      {
        role: 'user',
        parts
      }
    ],
    ...(useSearch ? { tools: [{ google_search: {} }] } : {}),
    generationConfig
  };
}

export async function analyzePlantWithGemini({
  apiKey,
  model,
  pack,
  fetchImpl = globalThis.fetch,
  enableSearchGrounding = true,
  thinkingLevel = 'low',
  timeoutMs = 60000,
  maxRetries = 2,
  retryBaseDelayMs = 1500
}: AnalyzePlantParams): Promise<AnalyzePlantResult> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new GeminiApiError(
      'missing_key',
      'Не указан API-ключ Gemini. Добавьте его в разделе «Обзор → Настройки и ZIP».'
    );
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new GeminiApiError(
      'offline',
      'Нет подключения к интернету. Офлайн доступны только сохранённые анализы.'
    );
  }

  if (typeof fetchImpl !== 'function') {
    throw new GeminiApiError('network', 'Fetch API недоступен в этом окружении.');
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  let activeThinkingLevel: ThinkingLevel = thinkingLevel;
  let usedSearchGrounding = enableSearchGrounding;
  let resp = await callWithTransientRetry(
    endpoint,
    cleanKey,
    buildRequestBody(pack, enableSearchGrounding, true, activeThinkingLevel),
    fetchImpl,
    timeoutMs,
    maxRetries,
    retryBaseDelayMs
  );

  // Fallback if the target model rejects thinkingConfig / thinkingLevel (HTTP 400).
  if (resp.status === 400 && activeThinkingLevel !== 'none') {
    const errMsg = resp.json?.error?.message ?? resp.rawErrorText;
    if (/thinking/i.test(errMsg)) {
      activeThinkingLevel = 'none';
      resp = await callWithTransientRetry(
        endpoint,
        cleanKey,
        buildRequestBody(pack, enableSearchGrounding, true, activeThinkingLevel),
        fetchImpl,
        timeoutMs,
        maxRetries,
        retryBaseDelayMs
      );
    }
  }

  // Some Gemini endpoints/versions reject combining google_search with responseSchema/responseMimeType (HTTP 400).
  // Fallback once to google_search + prompt-enforced JSON so grounding remains available.
  if (resp.status === 400 && enableSearchGrounding) {
    const errMsg = resp.json?.error?.message ?? resp.rawErrorText;
    const looksLikeSchemaToolConflict =
      /tool|search|schema|mime|controlled generation|json/i.test(errMsg);
    if (looksLikeSchemaToolConflict) {
      resp = await callWithTransientRetry(
        endpoint,
        cleanKey,
        buildRequestBody(pack, true, false, activeThinkingLevel),
        fetchImpl,
        timeoutMs,
        maxRetries,
        retryBaseDelayMs
      );
      if (resp.status === 400) {
        // Second fallback: strict JSON schema without search grounding
        usedSearchGrounding = false;
        resp = await callWithTransientRetry(
          endpoint,
          cleanKey,
          buildRequestBody(pack, false, true, activeThinkingLevel),
          fetchImpl,
          timeoutMs,
          maxRetries,
          retryBaseDelayMs
        );
      }
    }
  }

  if (resp.status === 429 && enableSearchGrounding) {
    usedSearchGrounding = false;
    resp = await callWithTransientRetry(
      endpoint,
      cleanKey,
      buildRequestBody(pack, false, true, activeThinkingLevel),
      fetchImpl,
      timeoutMs,
      maxRetries,
      retryBaseDelayMs
    );
  }

  if (resp.status === 401 || resp.status === 403) {
    const detail = formatGeminiErrorDetail(resp.json, resp.rawErrorText);
    throw new GeminiApiError(
      'auth',
      `API-ключ Gemini отклонён (${resp.status}). Проверьте ключ в Настройках.${detail ? ` ${detail}` : ''}`,
      resp.status
    );
  }

  if (resp.status === 429) {
    const detail = formatGeminiErrorDetail(resp.json, resp.rawErrorText);
    throw new GeminiApiError(
      'rate_limit',
      `Превышен лимит запросов Gemini (429). Подождите немного или смените модель.${detail ? ` Детали: ${detail}` : ''}`,
      resp.status
    );
  }

  if (resp.status < 200 || resp.status >= 300 || !resp.json) {
    const apiMsg = resp.json?.error?.message || resp.rawErrorText.slice(0, 180);
    throw new GeminiApiError(
      'bad_request',
      `Ошибка Gemini (${resp.status}): ${apiMsg || 'неизвестный ответ сервера'}`,
      resp.status
    );
  }

  const parts = resp.json.candidates?.[0]?.content?.parts ?? [];
  const textCombined = parts.map((p) => p.text ?? '').join('\n').trim();
  if (!textCombined) {
    throw new GeminiApiError(
      'invalid_response',
      'Gemini вернул пустой ответ. Попробуйте повторить запрос.'
    );
  }

  let rawJson: unknown;
  try {
    rawJson = extractJsonText(textCombined);
  } catch {
    throw new GeminiApiError(
      'invalid_response',
      'Ответ Gemini не удалось разобрать как JSON.'
    );
  }

  const parsed = RawPlantAiAnalysisSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new GeminiApiError(
      'invalid_response',
      `Ответ Gemini не соответствует схеме безопасности: ${parsed.error.issues[0]?.message ?? 'invalid schema'}`
    );
  }

  const groundingSources = usedSearchGrounding
    ? extractGroundingSources(resp.json)
    : [];
  const verified = verifyAiAnalysis(parsed.data, groundingSources, pack);

  return {
    verified,
    raw: parsed.data,
    usedSearchGrounding
  };
}
