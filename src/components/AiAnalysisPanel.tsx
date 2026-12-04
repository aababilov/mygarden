import { useEffect, useState } from 'preact/hooks';
import {
  buildGeminiContextPack,
  selectContextPhotoPoints
} from '../core/ai/context-pack.js';
import { analyzePlantWithGemini } from '../core/ai/gemini-client.js';
import { loadAiPhotoInputs } from '../core/ai/photo-prep.js';
import type {
  AiCacheRecord,
  AiFeedback,
  ClarifyingAnswer,
  ConfidenceLevel
} from '../core/ai/schema.js';
import type { BotanicalSpecies } from '../core/botany.js';
import { buildPlantDevelopmentSummary } from '../core/development.js';
import {
  getAiCacheRecord,
  getLatestAiCacheForPlant,
  makeAiCacheKey,
  putAiCacheRecord,
  updateAiCacheFeedback
} from '../core/idb.js';
import { formatDateRu, type YmdParts } from '../core/ui-helpers.js';
import type { WeatherSummary } from '../core/weather.js';
import type { AiConfig, GardenState, Observation, Plant } from '../core/types.js';

interface AiAnalysisPanelProps {
  plant: Plant;
  garden: GardenState;
  plantObservations: readonly Observation[];
  today: YmdParts;
  weather: WeatherSummary | null;
  species: BotanicalSpecies | null;
  aiConfig: AiConfig;
  onOpenSettings: () => void;
  onApplyScheduleProposal: (
    plantId: string,
    summerDays: number,
    winterDays: number
  ) => Promise<void>;
}

const CONFIDENCE_LABEL: Record<ConfidenceLevel, string> = {
  high: 'Высокая',
  medium: 'Средняя',
  low: 'Низкая'
};

const CONFIDENCE_PILL: Record<ConfidenceLevel, string> = {
  high: 'leaf',
  medium: 'sun',
  low: 'alert'
};

export function AiAnalysisPanel({
  plant,
  garden,
  plantObservations,
  today,
  weather,
  species,
  aiConfig,
  onOpenSettings,
  onApplyScheduleProposal
}: AiAnalysisPanelProps) {
  const [record, setRecord] = useState<AiCacheRecord | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [proposalStatus, setProposalStatus] = useState<'idle' | 'applied' | 'dismissed'>('idle');

  useEffect(() => {
    let active = true;
    setError('');
    setAnswers({});
    setProposalStatus('idle');
    getLatestAiCacheForPlant(plant.id)
      .then((cached) => {
        if (!active) return;
        setRecord(cached);
        setFromCache(Boolean(cached));
      })
      .catch(() => {
        if (active) setRecord(null);
      });
    return () => {
      active = false;
    };
  }, [plant.id]);

  useEffect(() => {
    setProposalStatus('idle');
  }, [record?.cacheKey]);

  const hasKey = Boolean(aiConfig.apiKey.trim());

  const runAnalysis = async (forceRefresh: boolean, withAnswers: boolean) => {
    setLoading(true);
    setError('');
    try {
      const dev = buildPlantDevelopmentSummary(
        plant,
        garden,
        plantObservations,
        today,
        weather,
        species
      );
      const selections = selectContextPhotoPoints(dev);
      const photos = await loadAiPhotoInputs(selections);

      const clarifyingAnswers: ClarifyingAnswer[] = withAnswers
        ? (record?.analysis.clarifyingQuestions ?? [])
            .map((q) => ({ question: q, answer: (answers[q] ?? '').trim() }))
            .filter((x) => Boolean(x.answer))
        : [];

      const pack = await buildGeminiContextPack({
        plant,
        state: garden,
        plantObservations,
        today,
        weather,
        species,
        photos,
        clarifyingAnswers
      });

      const cacheKey = makeAiCacheKey(plant.id, pack.contextHash, aiConfig.model);
      if (!forceRefresh) {
        const cached = await getAiCacheRecord(cacheKey);
        if (cached) {
          setRecord(cached);
          setFromCache(true);
          return;
        }
      }

      const res = await analyzePlantWithGemini({
        apiKey: aiConfig.apiKey,
        model: aiConfig.model,
        pack,
        enableSearchGrounding: Boolean(aiConfig.enableSearchGrounding)
      });

      const nextRecord: AiCacheRecord = {
        cacheKey,
        plantId: plant.id,
        contextHash: pack.contextHash,
        model: aiConfig.model,
        promptVersion: pack.promptVersion,
        createdAt: new Date().toISOString(),
        analysis: res.verified.analysis,
        verifierFlags: res.verified.flags,
        unverifiedDates: res.verified.unverifiedDates,
        clarifyingAnswers,
        feedback: null,
        usedSearchGrounding: res.usedSearchGrounding
      };

      await putAiCacheRecord(nextRecord);
      setRecord(nextRecord);
      setFromCache(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleFeedback = async (fb: AiFeedback) => {
    if (!record) return;
    const nextFb = record.feedback === fb ? null : fb;
    const updated = await updateAiCacheFeedback(record.cacheKey, nextFb);
    if (updated) setRecord(updated);
  };

  const handleApplyProposal = async () => {
    const prop = record?.analysis.scheduleProposal;
    if (!prop) return;
    await onApplyScheduleProposal(plant.id, prop.summerDays, prop.winterDays);
    setProposalStatus('applied');
  };

  const hasTypedAnswers = Boolean(
    record?.analysis.clarifyingQuestions.some((q) => (answers[q] ?? '').trim().length > 0)
  );

  return (
    <section class="card">
      <div class="today-head">
        <div>
          <h3>ИИ-анализ и диагностика</h3>
          <div class="muted">
            Модель: <strong style={{ color: 'var(--ink)' }}>{aiConfig.model}</strong> · только предложения без автоправки
          </div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {hasKey ? (
            <>
              <button
                type="button"
                class="btn sm primary"
                disabled={loading}
                onClick={() => runAnalysis(false, false)}
              >
                {loading ? 'Анализ…' : 'Сводка и диагностика'}
              </button>
              {record ? (
                <button
                  type="button"
                  class="btn sm"
                  disabled={loading}
                  onClick={() => runAnalysis(true, false)}
                >
                  Обновить
                </button>
              ) : null}
            </>
          ) : (
            <button type="button" class="btn sm primary" onClick={onOpenSettings}>
              Настроить Gemini API
            </button>
          )}
        </div>
      </div>

      {!hasKey && !record ? (
        <div class="subcard muted">
          Добавьте свой API-ключ Google AI Studio в разделе «Обзор → Настройки и ZIP», чтобы получать сводку развития и безопасную дифференциальную диагностику по фото и истории поливов.
        </div>
      ) : null}

      {error ? (
        <div class="alert-banner">
          <div style={{ fontSize: '13px', color: 'var(--alert)' }}>{error}</div>
        </div>
      ) : null}

      {record ? (
        <div class="stack">
          <div class="badges" style={{ alignItems: 'center' }}>
            <span class={`pill ${CONFIDENCE_PILL[record.analysis.confidence]}`}>
              Уверенность: {CONFIDENCE_LABEL[record.analysis.confidence]}
            </span>
            {record.analysis.insufficientEvidence ? (
              <span class="pill alert">Недостаточно данных</span>
            ) : null}
            <span class="pill mono">
              {record.model}
            </span>
            <span class="pill mono">{record.createdAt.slice(0, 10)}</span>
            {fromCache ? <span class="pill leaf">Из офлайн-кэша</span> : null}
            {record.usedSearchGrounding ? (
              <span class="pill water">Google Search</span>
            ) : null}
          </div>

          {record.verifierFlags.length > 0 ? (
            <div class="subcard stack" style={{ gap: '4px' }}>
              <strong style={{ fontSize: '12.5px' }}>Защита от галлюцинаций и ошибок:</strong>
              {record.verifierFlags.map((flag, i) => (
                <div key={`${flag.kind}_${i}`} class="muted" style={{ fontSize: '12.5px' }}>
                  • {flag.message}
                </div>
              ))}
            </div>
          ) : null}

          {record.analysis.doNotDoWarnings.length > 0 ? (
            <div class="ai-warning-box">
              <strong style={{ color: 'var(--alert)', fontSize: '13px' }}>
                Чего НЕ делать
              </strong>
              <ul class="ai-list">
                {record.analysis.doNotDoWarnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {record.analysis.developmentNarrative.length > 0 ? (
            <div class="subcard stack" style={{ gap: '6px' }}>
              <strong>История развития</strong>
              <div class="stack" style={{ gap: '6px' }}>
                {record.analysis.developmentNarrative.map((item, i) => (
                  <div key={i} style={{ display: 'flex', gap: '8px', alignItems: 'baseline', fontSize: '13px' }}>
                    {item.date ? (
                      <span class="pill mono" style={{ flex: 'none' }}>
                        {formatDateRu(item.date)}
                      </span>
                    ) : (
                      <span class="pill" style={{ flex: 'none' }}>
                        Сводка
                      </span>
                    )}
                    <span>{item.summary}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {record.analysis.clarifyingQuestions.length > 0 ? (
            <div class="subcard stack" style={{ gap: '8px' }}>
              <strong>Что проверить вручную перед действиями</strong>
              {record.analysis.clarifyingQuestions.map((q, i) => (
                <label key={i} class="field">
                  <span>{q}</span>
                  <input
                    type="text"
                    value={answers[q] ?? ''}
                    placeholder="Ваш ответ после осмотра (необязательно)…"
                    onInput={(e) => {
                      const val = (e.currentTarget as HTMLInputElement).value;
                      setAnswers((prev) => ({ ...prev, [q]: val }));
                    }}
                  />
                </label>
              ))}
              {hasKey ? (
                <div>
                  <button
                    type="button"
                    class="btn sm obs"
                    disabled={loading || !hasTypedAnswers}
                    onClick={() => runAnalysis(true, true)}
                  >
                    Уточнить диагноз по ответам
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {record.analysis.differentialHypotheses.length > 0 ? (
            <div class="stack" style={{ gap: '8px' }}>
              <strong>Возможные причины</strong>
              {record.analysis.differentialHypotheses.map((h, i) => (
                <div key={i} class="ai-hypothesis">
                  <div class="today-head">
                    <strong>{h.cause}</strong>
                    <span class={`pill ${CONFIDENCE_PILL[h.likelihood]}`}>
                      {CONFIDENCE_LABEL[h.likelihood]}
                    </span>
                  </div>
                  {h.evidenceFor.length > 0 ? (
                    <div class="muted" style={{ fontSize: '12.5px' }}>
                      <strong style={{ color: 'var(--leaf)' }}>За:</strong> {h.evidenceFor.join('; ')}
                    </div>
                  ) : null}
                  {h.evidenceAgainst.length > 0 ? (
                    <div class="muted" style={{ fontSize: '12.5px' }}>
                      <strong style={{ color: 'var(--sun)' }}>Против / неясно:</strong>{' '}
                      {h.evidenceAgainst.join('; ')}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          {record.analysis.safeFirstSteps.length > 0 ? (
            <div class="subcard stack" style={{ gap: '6px' }}>
              <strong>Безопасные первые шаги</strong>
              <ol class="ai-list">
                {record.analysis.safeFirstSteps.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>
          ) : null}

          {record.analysis.scheduleProposal && proposalStatus !== 'dismissed' ? (
            <div class="ai-diff">
              <strong>Предложение по графику полива</strong>
              <div class="kv-grid">
                <div class="kv-box">
                  <span>Текущий (лето / зима)</span>
                  <b>
                    {plant.iv[0]} / {plant.iv[1]} дн.
                  </b>
                </div>
                <div class="kv-box">
                  <span>Предложено (лето / зима)</span>
                  <b>
                    {record.analysis.scheduleProposal.summerDays} /{' '}
                    {record.analysis.scheduleProposal.winterDays} дн.
                  </b>
                </div>
              </div>
              <div class="muted">{record.analysis.scheduleProposal.rationale}</div>
              {proposalStatus === 'applied' ? (
                <div class="pill leaf" style={{ width: 'fit-content' }}>
                  Интервал полива обновлён
                </div>
              ) : (
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    class="btn sm primary"
                    onClick={handleApplyProposal}
                  >
                    Применить
                  </button>
                  <button
                    type="button"
                    class="btn sm"
                    onClick={() => setProposalStatus('dismissed')}
                  >
                    Отклонить
                  </button>
                </div>
              )}
            </div>
          ) : null}

          {record.analysis.groundingSources.length > 0 ? (
            <div class="ai-sources">
              <span class="muted">Источники:</span>
              {record.analysis.groundingSources.map((src) => (
                <a
                  key={src.url}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {src.title}
                </a>
              ))}
            </div>
          ) : null}

          <div class="ai-feedback">
            <span class="muted">Помогло?</span>
            <button
              type="button"
              class={`chip ${record.feedback === 'helpful' ? 'active' : ''}`}
              onClick={() => handleFeedback('helpful')}
            >
              Да
            </button>
            <button
              type="button"
              class={`chip ${record.feedback === 'not_helpful' ? 'obs-active' : ''}`}
              onClick={() => handleFeedback('not_helpful')}
            >
              Нет
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
