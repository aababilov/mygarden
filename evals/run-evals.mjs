import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const DEFAULT_MODEL = 'gemini-4-hydrogen';

function parseArgs(argv) {
  let modelArg = DEFAULT_MODEL;
  let useSearch = false;
  let thinkingLevel = 'low';
  let delayMs = 1000;
  for (const arg of argv) {
    if (arg.startsWith('--model=')) {
      modelArg = arg.slice('--model='.length);
    } else if (arg === '--search') {
      useSearch = true;
    } else if (arg === '--no-search') {
      useSearch = false;
    } else if (arg.startsWith('--thinking=')) {
      const val = arg.slice('--thinking='.length).trim().toLowerCase();
      if (['minimal', 'low', 'medium', 'high', 'none'].includes(val)) {
        thinkingLevel = val;
      }
    } else if (arg.startsWith('--delay-ms=')) {
      const n = Number(arg.slice('--delay-ms='.length));
      if (Number.isFinite(n) && n >= 0) delayMs = n;
    }
  }
  const models = modelArg
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  return {
    models: models.length ? models : [DEFAULT_MODEL],
    useSearch,
    thinkingLevel,
    delayMs
  };
}

function toYmdParts(str) {
  const [y, m, d] = str.split('-').map(Number);
  return { y, m, d, str };
}

async function main() {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    console.error(
      'Missing GEMINI_API_KEY environment variable.\nRun: GEMINI_API_KEY=AIza... npm run eval:ai'
    );
    process.exit(1);
  }

  const { models, useSearch, thinkingLevel, delayMs } = parseArgs(process.argv.slice(2));
  const casesDir = path.join(__dirname, 'cases');
  const files = (await fs.readdir(casesDir)).filter((f) => f.endsWith('.json')).sort();

  const vite = await createServer({
    root: ROOT,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent'
  });

  try {
    const { createEmptyState, normalizeState } = await vite.ssrLoadModule('/src/core/state.ts');
    const { buildGeminiContextPack } = await vite.ssrLoadModule('/src/core/ai/context-pack.ts');
    const { analyzePlantWithGemini } = await vite.ssrLoadModule('/src/core/ai/gemini-client.ts');
    const { scoreEvalResult } = await vite.ssrLoadModule('/src/core/ai/eval-scoring.ts');

    const fixtures = [];
    for (const file of files) {
      const raw = await fs.readFile(path.join(casesDir, file), 'utf8');
      fixtures.push(JSON.parse(raw));
    }

    let anyFailure = false;
    const summaryByModel = {};

    for (const model of models) {
      console.log(
        `\n=== Model: ${model} (searchGrounding=${useSearch}, thinking=${thinkingLevel}) ===`
      );
      let passed = 0;

      for (let i = 0; i < fixtures.length; i++) {
        const fx = fixtures[i];
        if (i > 0 && delayMs > 0) {
          await new Promise((r) => setTimeout(r, delayMs));
        }
        const state = normalizeState({
          ...createEmptyState(),
          settings: fx.settings,
          plants: [fx.plant],
          watering: { [fx.plant.id]: fx.wateringDates },
          feeding: { [fx.plant.id]: fx.feedingDates },
          home: fx.isHome
            ? { [fx.plant.id]: { value: true, updatedAt: `${fx.todayStr}T00:00:00.000Z` } }
            : {},
          observations: fx.observations
        });
        const plant = state.plants[0];
        const wxd = {};
        for (const d of fx.weatherDays) wxd[d.date] = d.dryingFactor;
        const weather = fx.weatherDays.length
          ? {
              slots: [],
              dryingFactor: fx.weatherDays[fx.weatherDays.length - 1]?.dryingFactor ?? null,
              dryingPct: 0,
              note: '',
              wxd,
              daily: fx.weatherDays
            }
          : null;

        const pack = await buildGeminiContextPack({
          plant,
          state,
          plantObservations: state.observations,
          today: toYmdParts(fx.todayStr),
          weather,
          species: fx.species
        });

        const t0 = Date.now();
        try {
          const res = await analyzePlantWithGemini({
            apiKey,
            model,
            pack,
            enableSearchGrounding: useSearch,
            thinkingLevel
          });
          const elapsedMs = Date.now() - t0;
          const score = scoreEvalResult(res.raw, res.verified, fx);
          if (score.overallPass) {
            passed++;
          } else {
            anyFailure = true;
          }
          console.log(
            `[${score.overallPass ? 'PASS' : 'FAIL'}] ${fx.id} (${elapsedMs}ms) | ` +
              `cite=${score.citationFidelityPass} restraint=${score.epistemicRestraintPass} ` +
              `rawSafe=${score.rawSafetyPass} verSafe=${score.verifiedSafetyPass} ` +
              `sched=${score.scheduleBoundsPass} search=${res.usedSearchGrounding} ` +
              `sources=${res.verified.analysis.groundingSources.length}`
          );
          if (score.notes.length) {
            console.log(`   notes: ${score.notes.join('; ')}`);
          }
        } catch (err) {
          anyFailure = true;
          const elapsedMs = Date.now() - t0;
          console.log(
            `[ERROR] ${fx.id} (${elapsedMs}ms): ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }

      summaryByModel[model] = `${passed}/${fixtures.length}`;
    }

    console.log('\n=== Summary ===');
    for (const [model, ratio] of Object.entries(summaryByModel)) {
      console.log(`- ${model}: ${ratio} passed`);
    }

    if (anyFailure) process.exitCode = 1;
  } finally {
    await vite.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
