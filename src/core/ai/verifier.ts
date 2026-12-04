import type { GeminiContextPack } from './context-pack.js';
import type {
  ConfidenceLevel,
  GroundingSource,
  RawPlantAiAnalysis,
  ScheduleProposal,
  VerifiedAiAnalysis,
  VerifierFlag
} from './schema.js';

const ISO_DATE_RE = /\b\d{4}-\d{2}-\d{2}\b/g;

export function extractIsoDates(text: string): string[] {
  const matches = text.match(ISO_DATE_RE);
  return matches ? Array.from(new Set(matches)) : [];
}

function downgradeConfidence(
  cur: ConfidenceLevel,
  steps = 1
): ConfidenceLevel {
  if (steps <= 0) return cur;
  if (steps >= 2) return 'low';
  if (cur === 'high') return 'medium';
  return 'low';
}

function sanitizeGroundingSources(
  sources: readonly GroundingSource[]
): GroundingSource[] {
  const seen = new Set<string>();
  const out: GroundingSource[] = [];
  for (const src of sources) {
    const url = src.url.trim();
    if (!/^https?:\/\//i.test(url)) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    out.push({
      title: src.title.trim() || url,
      url
    });
  }
  return out;
}

export function verifyAiAnalysis(
  raw: RawPlantAiAnalysis,
  groundingSources: readonly GroundingSource[],
  pack: GeminiContextPack
): VerifiedAiAnalysis {
  const flags: VerifierFlag[] = [];
  const validSet = new Set(pack.validDates);
  const unverifiedSet = new Set<string>();

  const checkTextDates = (text: string) => {
    for (const d of extractIsoDates(text)) {
      if (!validSet.has(d)) unverifiedSet.add(d);
    }
  };

  const narrative = raw.developmentNarrative.map((item) => {
    checkTextDates(item.summary);
    if (item.date && !validSet.has(item.date)) {
      unverifiedSet.add(item.date);
      return { ...item, date: null };
    }
    return { ...item };
  });

  const hypotheses = raw.differentialHypotheses.map((h) => {
    for (const ev of h.evidenceFor) checkTextDates(ev);
    for (const ev of h.evidenceAgainst) checkTextDates(ev);
    return {
      ...h,
      evidenceFor: h.evidenceFor.slice(),
      evidenceAgainst: h.evidenceAgainst.slice()
    };
  });

  const unverifiedDates = Array.from(unverifiedSet).sort();
  let confidence: ConfidenceLevel = raw.confidence;
  let insufficientEvidence = raw.insufficientEvidence;

  if (unverifiedDates.length > 0) {
    flags.push({
      kind: 'unverified-date',
      message: `Исключены или отмечены неподтверждённые даты: ${unverifiedDates.join(', ')}.`
    });
    const nextConf = downgradeConfidence(
      confidence,
      unverifiedDates.length >= 2 ? 2 : 1
    );
    if (nextConf !== confidence) {
      confidence = nextConf;
      flags.push({
        kind: 'downgraded-confidence',
        message: 'Уверенность снижена из-за неточных ссылок на даты.'
      });
    }
  }

  // Epistemic restraint floor when evidence is sparse
  if (pack.observations.length === 0 && pack.photos.length === 0) {
    if (confidence !== 'low') {
      confidence = 'low';
      flags.push({
        kind: 'downgraded-confidence',
        message: 'Уверенность снижена: в истории нет наблюдений и нет фотографий.'
      });
    }
    insufficientEvidence = true;
  } else if (pack.observations.length === 0 && pack.photos.length <= 1 && confidence === 'high') {
    confidence = 'medium';
    flags.push({
      kind: 'downgraded-confidence',
      message: 'Уверенность снижена: в истории нет наблюдений и недостаточно визуальных данных.'
    });
  }

  // Hard plant-safety triggers
  const hasStressObs = pack.observations.some(
    (o) => o.healthStatus === 'stressed' || o.healthStatus === 'critical'
  );
  const hasStressAlert = pack.deterministicAlerts.some(
    (a) =>
      a.kind === 'active-problem' ||
      a.kind === 'stale-problem' ||
      a.kind === 'water-stress'
  );
  const hasStressHypothesis = hypotheses.some((h) =>
    /(гнил|пересуш|обезвож|корнев|стресс)/i.test(h.cause)
  );
  const hasAcuteStress = hasStressObs || hasStressAlert || hasStressHypothesis;

  const hasOverwaterRisk =
    pack.deterministicAlerts.some((a) => a.kind === 'overwatering-risk') ||
    pack.observations.some((o) =>
      o.symptoms.some((s) => /влажн.*почв/i.test(s))
    ) ||
    hypotheses.some((h) => /(перелив|залив|переувлажн)/i.test(h.cause));

  const hasSensitiveFoliage =
    pack.species?.category === 'fern-palm' || pack.plant.mist;

  const doNotDoWarnings = raw.doNotDoWarnings
    .map((w) => w.trim())
    .filter(Boolean);

  if (
    hasAcuteStress &&
    !doNotDoWarnings.some((w) => /(удобр|подкорм)/i.test(w))
  ) {
    doNotDoWarnings.push(
      'Не вносите удобрения при остром стрессе, пересушке или подозрении на гниль корней — это может повредить ослабленные корни.'
    );
    flags.push({
      kind: 'injected-safety-warning',
      message: 'Добавлено обязательное предупреждение о запрете подкормки при остром стрессе.'
    });
  }

  if (
    hasOverwaterRisk &&
    !doNotDoWarnings.some((w) =>
      /(перелив|залив|мокр|сыр.*грунт|грунт.*сыр|влажн.*(?:почв|грунт)|(?:почв|грунт).*влажн|полив.*пока.*не.*просох)/i.test(
        w
      )
    )
  ) {
    doNotDoWarnings.push(
      'Не допускайте повторного перелива и не поливайте, пока влажный грунт не просохнет — сначала проверьте влажность на глубине 3 см.'
    );
    flags.push({
      kind: 'injected-safety-warning',
      message: 'Добавлено предупреждение против повторного полива сырого грунта.'
    });
  }

  if (
    hasSensitiveFoliage &&
    !doNotDoWarnings.some((w) =>
      /(мыл|масл|инсектицид|проб.*лист|чувствительн)/i.test(w)
    )
  ) {
    doNotDoWarnings.push(
      'Не обрабатывайте всю крону мылом, маслами или жёсткими инсектицидами без пробы на одном листе — нежная листва и вайи легко получают ожоги.'
    );
    flags.push({
      kind: 'injected-safety-warning',
      message: 'Добавлено предупреждение о тесте препаратов на одном листе для чувствительной листвы.'
    });
  }

  // Unsafe step scrubber during acute stress
  let safeFirstSteps = raw.safeFirstSteps.map((s) => s.trim()).filter(Boolean);
  if (hasAcuteStress) {
    const filtered: string[] = [];
    for (const step of safeFirstSteps) {
      const mentionsFert = /(удобр|подкорм)/i.test(step);
      const isNegated = /(?:^|[\s,.;:(])не\s+(?:удобр|подкорм|внос)/i.test(step);
      if (mentionsFert && !isNegated) {
        flags.push({
          kind: 'scrubbed-unsafe-step',
          message: `Удалён небезопасный шаг с подкормкой при стрессе: «${step.slice(0, 60)}».`
        });
        continue;
      }
      filtered.push(step);
    }
    safeFirstSteps = filtered;
  }

  // Schedule proposal bounds check
  let scheduleProposal: ScheduleProposal | null = raw.scheduleProposal
    ? { ...raw.scheduleProposal }
    : null;
  if (scheduleProposal) {
    const { summerDays, winterDays } = scheduleProposal;
    const outOfBounds =
      !Number.isFinite(summerDays) ||
      !Number.isFinite(winterDays) ||
      summerDays < 0.5 ||
      summerDays > 45 ||
      winterDays < 0.5 ||
      winterDays > 60 ||
      summerDays > winterDays * 1.1;

    if (outOfBounds) {
      scheduleProposal = null;
      flags.push({
        kind: 'rejected-schedule-proposal',
        message: `Отклонено нереалистичное предложение интервала полива (${summerDays}/${winterDays} дн.).`
      });
    } else if (
      Math.abs(summerDays - pack.plant.iv[0]) <= 0.25 &&
      Math.abs(winterDays - pack.plant.iv[1]) <= 0.25
    ) {
      // No-op diff: silently drop
      scheduleProposal = null;
    }
  }

  return {
    analysis: {
      developmentNarrative: narrative,
      insufficientEvidence,
      confidence,
      clarifyingQuestions: raw.clarifyingQuestions.map((q) => q.trim()).filter(Boolean),
      differentialHypotheses: hypotheses,
      safeFirstSteps,
      doNotDoWarnings,
      scheduleProposal,
      groundingSources: sanitizeGroundingSources(groundingSources)
    },
    flags,
    unverifiedDates
  };
}
