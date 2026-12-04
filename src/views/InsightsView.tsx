import { useEffect, useRef, useState } from 'preact/hooks';
import { WorldMapSvg } from '../components/WorldMapSvg.js';
import { formatDueLabel, getPlantCareStatus, nextFeedText } from '../core/care.js';
import { MON_SHORT, formatDateRu, type YmdParts } from '../core/ui-helpers.js';
import type { WorldMapData } from '../core/world-map.js';
import type { WeatherSummary } from '../core/weather.js';
import {
  DEFAULT_GEMINI_MODEL,
  type AiConfig,
  type Facing,
  type Fertilizer,
  type GardenSettings,
  type GardenState,
  type GeminiModelId,
  type Plant
} from '../core/types.js';
import type { ThemeMode } from '../hooks/useTheme.js';
import { usePhotoUrl } from '../hooks/usePhotoUrl.js';

export type InsightsSubTab = 'bloom' | 'history' | 'origin' | 'fertilizers' | 'settings';

interface InsightsViewProps {
  subTab: InsightsSubTab;
  garden: GardenState;
  plants: readonly Plant[];
  fertilizers: readonly Fertilizer[];
  today: YmdParts;
  weather: WeatherSummary | null;
  mapData: WorldMapData | null;
  photoVersion: number;
  theme: ThemeMode;
  aiConfig: AiConfig;
  botanicalDbCount: number;
  autoLinkableCount: number;
  ioProgress: string;
  ioBusy: boolean;
  onChangeSubTab: (tab: InsightsSubTab) => void;
  onChangeTheme: (theme: ThemeMode) => void;
  onAutoLinkAllSpecies: () => Promise<number>;
  onSaveSettings: (next: GardenSettings) => Promise<void>;
  onSaveAiConfig: (next: AiConfig) => Promise<void>;
  onDetectLocation: () => void;
  onOpenPlant: (plantId: string) => void;
  onShareZip: () => void;
  onDownloadZip: () => void;
  onRestoreZip: (file: File, replace: boolean) => void;
  onImportJson: (file: File) => void;
  onImportPhotos: (files: FileList) => void;
  onExportJson: () => void;
  onClearDb: () => void;
}

function FertPhoto({ photoId, photoVersion }: { photoId: string | null; photoVersion: number }) {
  const url = usePhotoUrl(photoId, photoVersion);
  if (!url) return null;
  return (
    <img
      src={url}
      alt=""
      style={{
        width: '64px',
        height: '64px',
        objectFit: 'cover',
        borderRadius: '10px',
        border: '1px solid var(--line)'
      }}
    />
  );
}

export function InsightsView({
  subTab,
  garden,
  plants,
  fertilizers,
  today,
  weather,
  mapData,
  photoVersion,
  theme,
  aiConfig,
  botanicalDbCount,
  autoLinkableCount,
  ioProgress,
  ioBusy,
  onChangeSubTab,
  onChangeTheme,
  onAutoLinkAllSpecies,
  onSaveSettings,
  onSaveAiConfig,
  onDetectLocation,
  onOpenPlant,
  onShareZip,
  onDownloadZip,
  onRestoreZip,
  onImportJson,
  onImportPhotos,
  onExportJson,
  onClearDb
}: InsightsViewProps) {
  const [selectedOriginPlantId, setSelectedOriginPlantId] = useState<string | null>(null);
  const [continentFilter, setContinentFilter] = useState<string>('all');
  const [replaceOnZip, setReplaceOnZip] = useState(false);

  const [title, setTitle] = useState(garden.settings.title);
  const [facing, setFacing] = useState<Facing>(garden.settings.facing);
  const [latStr, setLatStr] = useState(
    garden.settings.lat !== null ? String(garden.settings.lat) : ''
  );
  const [lonStr, setLonStr] = useState(
    garden.settings.lon !== null ? String(garden.settings.lon) : ''
  );
  const [timezone, setTimezone] = useState(garden.settings.timezone);
  const [feedStart, setFeedStart] = useState(garden.settings.feedStart);
  const [geminiKey, setGeminiKey] = useState(aiConfig.apiKey);
  const [geminiModel, setGeminiModel] = useState<GeminiModelId>(aiConfig.model);
  const [geminiSearch, setGeminiSearch] = useState<boolean>(
    Boolean(aiConfig.enableSearchGrounding)
  );
  const [savedMsg, setSavedMsg] = useState('');

  const zipInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const photosInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTitle(garden.settings.title);
    setFacing(garden.settings.facing);
    setLatStr(garden.settings.lat !== null ? String(garden.settings.lat) : '');
    setLonStr(garden.settings.lon !== null ? String(garden.settings.lon) : '');
    setTimezone(garden.settings.timezone);
    setFeedStart(garden.settings.feedStart);
  }, [garden.settings]);

  useEffect(() => {
    setGeminiKey(aiConfig.apiKey);
    setGeminiModel(aiConfig.model);
    setGeminiSearch(Boolean(aiConfig.enableSearchGrounding));
  }, [aiConfig]);

  const handleSaveSettingsForm = async (e: Event) => {
    e.preventDefault();
    const parsedLat = latStr.trim() === '' ? null : Number(latStr);
    const parsedLon = lonStr.trim() === '' ? null : Number(lonStr);
    await onSaveSettings({
      ...garden.settings,
      title: title.trim() || 'Мой Сад',
      facing,
      lat: parsedLat !== null && Number.isFinite(parsedLat) ? parsedLat : null,
      lon: parsedLon !== null && Number.isFinite(parsedLon) ? parsedLon : null,
      timezone: timezone.trim() || 'UTC',
      feedStart: /^\d{4}-\d{2}$/.test(feedStart.trim())
        ? feedStart.trim()
        : garden.settings.feedStart,
      updatedAt: new Date().toISOString()
    });
    setSavedMsg('Настройки сада сохранены');
  };

  const handleSaveAi = async (e: Event) => {
    e.preventDefault();
    const model = geminiModel.trim() || DEFAULT_GEMINI_MODEL;
    setGeminiModel(model);
    await onSaveAiConfig({
      apiKey: geminiKey.trim(),
      model,
      enableSearchGrounding: geminiSearch
    });
    setSavedMsg('Настройки Gemini сохранены локально');
  };

  const mapPlants =
    continentFilter === 'all'
      ? plants
      : plants.filter((p) => p.cont === continentFilter);

  const subTabs: ReadonlyArray<readonly [InsightsSubTab, string]> = [
    ['bloom', 'Цветение'],
    ['history', 'Поливы'],
    ['origin', 'Родина'],
    ['fertilizers', 'Удобрения'],
    ['settings', 'Настройки и ZIP']
  ];

  return (
    <div class="stack">
      <div class="chips-row">
        {subTabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            class={`chip ${subTab === id ? 'active' : ''}`}
            onClick={() => onChangeSubTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === 'bloom' ? (
        <section class="card">
          <h3>Календарь цветения</h3>
          {plants.length === 0 ? (
            <p class="muted" style={{ margin: 0 }}>
              Добавьте растения, чтобы увидеть календарь цветения.
            </p>
          ) : (
            <div class="table-scroll">
              <table class="bloom-table">
                <thead>
                  <tr>
                    <th>Растение</th>
                    {MON_SHORT.map((m, idx) => (
                      <th key={m} class={idx + 1 === today.m ? 'cur-col' : ''}>
                        {m}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {plants.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <button
                          type="button"
                          style={{
                            border: 0,
                            background: 'transparent',
                            padding: 0,
                            color: 'inherit',
                            fontWeight: 600
                          }}
                          onClick={() => onOpenPlant(p.id)}
                        >
                          {p.ru}
                        </button>
                      </td>
                      {MON_SHORT.map((m, idx) => {
                        const on = p.bloom.includes(idx + 1);
                        return (
                          <td key={m} class={idx + 1 === today.m ? 'cur-col' : ''}>
                            <span class={`bloom-cell ${on ? 'on' : ''}`} />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {subTab === 'history' ? (
        <section class="card">
          <h3>История поливов и прогноз</h3>
          {plants.length === 0 ? (
            <p class="muted" style={{ margin: 0 }}>
              Нет активных растений.
            </p>
          ) : (
            <div class="stack">
              {plants.map((p) => {
                const st = getPlantCareStatus(p, garden, today, weather?.wxd ?? null);
                const recent = (garden.watering[p.id] ?? []).slice(-4).reverse();
                return (
                  <div key={p.id} class="subcard stack">
                    <div class="today-head">
                      <button
                        type="button"
                        style={{
                          border: 0,
                          background: 'transparent',
                          padding: 0,
                          color: 'inherit',
                          fontWeight: 700
                        }}
                        onClick={() => onOpenPlant(p.id)}
                      >
                        {p.ru}
                      </button>
                      <span class={`pill ${st.isDue ? 'water' : ''}`}>
                        {formatDueLabel(p, st)}
                      </span>
                    </div>
                    <div class="badges">
                      {recent.length ? (
                        recent.map((d) => (
                          <span key={d} class="pill water mono">
                            {d}
                          </span>
                        ))
                      ) : (
                        <span class="muted">Нет отметок полива</span>
                      )}
                      {st.nextWindow ? (
                        <span class="pill leaf">
                          Окно: {formatDateRu(st.nextWindow[0])}
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {subTab === 'origin' ? (
        <section class="card">
          <h3>Родина растений</h3>
          <div class="chips-row">
            {(
              [
                ['all', 'Все'],
                ['AF', 'Африка'],
                ['AS', 'Азия'],
                ['EU', 'Европа'],
                ['NA', 'Сев. Америка'],
                ['SA', 'Юж. Америка'],
                ['OC', 'Австралия и Океания']
              ] as const
            ).map(([code, lbl]) => (
              <button
                key={code}
                type="button"
                class={`chip ${continentFilter === code ? 'active' : ''}`}
                onClick={() => setContinentFilter(code)}
              >
                {lbl}
              </button>
            ))}
          </div>

          <WorldMapSvg
            mapData={mapData}
            plants={mapPlants}
            selectedPlantId={selectedOriginPlantId}
            activeContinent={continentFilter === 'all' ? null : continentFilter}
          />

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {mapPlants.map((p) => (
              <button
                key={p.id}
                type="button"
                class={`chip ${selectedOriginPlantId === p.id ? 'active' : ''}`}
                onClick={() =>
                  setSelectedOriginPlantId((prev) => (prev === p.id ? null : p.id))
                }
              >
                {p.ru}
              </button>
            ))}
          </div>
          {selectedOriginPlantId ? (
            <div class="subcard muted">
              {plants.find((p) => p.id === selectedOriginPlantId)?.origin.t ||
                'Описание региона не задано'}
            </div>
          ) : null}
        </section>
      ) : null}

      {subTab === 'fertilizers' ? (
        <div class="stack">
          <section class="card">
            <h3>Удобрения</h3>
            {fertilizers.length === 0 ? (
              <p class="muted" style={{ margin: 0 }}>
                Справочник препаратов пуст. Ниже показан график подкормки по растениям.
              </p>
            ) : (
              <div class="stack">
                {fertilizers.map((f) => (
                  <div key={f.id} class="subcard" style={{ display: 'flex', gap: '12px' }}>
                    <FertPhoto photoId={f.photoId} photoVersion={photoVersion} />
                    <div class="stack" style={{ gap: '4px', flex: 1 }}>
                      <strong>{f.name}</strong>
                      {f.for ? <div class="muted">{f.for}</div> : null}
                      {f.when ? <div class="muted">Когда: {f.when}</div> : null}
                      {f.warn ? (
                        <div style={{ color: 'var(--alert)', fontSize: '12.5px' }}>{f.warn}</div>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section class="card">
            <h3>Подкормка по растениям</h3>
            <div class="stack">
              {plants.map((p) => (
                <div key={p.id} class="subcard today-head">
                  <button
                    type="button"
                    style={{
                      border: 0,
                      background: 'transparent',
                      padding: 0,
                      color: 'inherit',
                      fontWeight: 600
                    }}
                    onClick={() => onOpenPlant(p.id)}
                  >
                    {p.ru}
                  </button>
                  <span class="muted">{nextFeedText(p, today.m)}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : null}

      {subTab === 'settings' ? (
        <div class="stack">
          <section class="card">
            <h3>Резервная копия (ZIP с фото)</h3>
            <p class="muted" style={{ margin: 0 }}>
              Все данные хранятся локально в IndexedDB. Сохраняйте ZIP на Google Диск через системное меню «Поделиться» или скачивайте файлом.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              <button type="button" class="btn primary" disabled={ioBusy} onClick={onShareZip}>
                Поделиться / Сохранить ZIP
              </button>
              <button type="button" class="btn" disabled={ioBusy} onClick={onDownloadZip}>
                Скачать ZIP
              </button>
              <button
                type="button"
                class="btn"
                disabled={ioBusy}
                onClick={() => zipInputRef.current?.click()}
              >
                Восстановить из ZIP
              </button>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
              <input
                type="checkbox"
                checked={replaceOnZip}
                onChange={(e) => setReplaceOnZip((e.currentTarget as HTMLInputElement).checked)}
              />
              Заменить текущую базу при восстановлении из ZIP
            </label>
            {ioProgress ? <div class="muted">{ioProgress}</div> : null}
          </section>

          <section class="card">
            <h3>Тема и параметры сада</h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {(
                [
                  ['auto', 'Тема: Авто'],
                  ['light', 'Светлая'],
                  ['dark', 'Тёмная']
                ] as const
              ).map(([mode, lbl]) => (
                <button
                  key={mode}
                  type="button"
                  class={`chip ${theme === mode ? 'active' : ''}`}
                  onClick={() => onChangeTheme(mode)}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <form class="stack" onSubmit={handleSaveSettingsForm}>
              <div class="form-grid two">
                <label class="field">
                  <span>Название сада</span>
                  <input
                    type="text"
                    value={title}
                    onInput={(e) => setTitle((e.currentTarget as HTMLInputElement).value)}
                  />
                </label>
                <label class="field">
                  <span>Ориентация балкона</span>
                  <select
                    value={facing}
                    onChange={(e) =>
                      setFacing((e.currentTarget as HTMLSelectElement).value as Facing)
                    }
                  >
                    <option value="west">Запад (после полудня)</option>
                    <option value="east">Восток (утро)</option>
                    <option value="south">Юг / открытое солнце</option>
                    <option value="north">Север / открытый свет</option>
                  </select>
                </label>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                <button type="button" class="btn sm" onClick={onDetectLocation}>
                  Определить по устройству
                </button>
                <span class="muted mono">
                  {latStr && lonStr ? `${latStr}, ${lonStr} · ${timezone}` : 'Координаты не заданы'}
                </span>
              </div>

              <div class="form-grid two">
                <label class="field">
                  <span>Широта (lat)</span>
                  <input
                    type="number"
                    step="0.0001"
                    value={latStr}
                    onInput={(e) => setLatStr((e.currentTarget as HTMLInputElement).value)}
                  />
                </label>
                <label class="field">
                  <span>Долгота (lon)</span>
                  <input
                    type="number"
                    step="0.0001"
                    value={lonStr}
                    onInput={(e) => setLonStr((e.currentTarget as HTMLInputElement).value)}
                  />
                </label>
              </div>

              <div class="form-grid two">
                <label class="field">
                  <span>Часовой пояс (IANA)</span>
                  <input
                    type="text"
                    value={timezone}
                    onInput={(e) => setTimezone((e.currentTarget as HTMLInputElement).value)}
                  />
                </label>
                <label class="field">
                  <span>Начало учёта подкормок (ГГГГ-ММ)</span>
                  <input
                    type="text"
                    value={feedStart}
                    onInput={(e) => setFeedStart((e.currentTarget as HTMLInputElement).value)}
                  />
                </label>
              </div>

              <div>
                <button type="submit" class="btn primary">
                  Сохранить настройки
                </button>
              </div>
            </form>
          </section>

          <section class="card">
            <h3>Gemini API (BYOK)</h3>
            <p class="muted" style={{ margin: 0 }}>
              Ключ и кэш ответов хранятся только локально в этом браузере и не попадают в ZIP-архивы.
            </p>
            <form class="stack" onSubmit={handleSaveAi}>
              <div class="form-grid two">
                <label class="field">
                  <span>API-ключ Google AI Studio</span>
                  <input
                    type="password"
                    value={geminiKey}
                    placeholder="AIza..."
                    onInput={(e) => setGeminiKey((e.currentTarget as HTMLInputElement).value)}
                  />
                </label>
                <label class="field">
                  <span>Модель</span>
                  <input
                    type="text"
                    list="gemini-model-presets"
                    value={geminiModel}
                    placeholder={DEFAULT_GEMINI_MODEL}
                    onInput={(e) =>
                      setGeminiModel((e.currentTarget as HTMLInputElement).value)
                    }
                  />
                  <datalist id="gemini-model-presets">
                    <option value={DEFAULT_GEMINI_MODEL} />
                    <option value="gemini-3.5-flash-lite" />
                  </datalist>
                </label>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
                <input
                  type="checkbox"
                  checked={geminiSearch}
                  onChange={(e) => setGeminiSearch((e.currentTarget as HTMLInputElement).checked)}
                />
                Использовать Google Search Grounding (нужна квота поиска)
              </label>
              <div>
                <button type="submit" class="btn">
                  Сохранить ключ и модель
                </button>
              </div>
            </form>
            {savedMsg ? <div style={{ color: 'var(--leaf)', fontSize: '13px' }}>{savedMsg}</div> : null}
          </section>

          <section class="card stack">
            <h3>Ботанический каталог (офлайн)</h3>
            <div class="muted">
              В каталоге: <strong style={{ color: 'var(--ink)' }}>{botanicalDbCount}</strong> видов (GBIF / Wikidata)
              {' · '}
              Связано в саду:{' '}
              <strong style={{ color: 'var(--ink)' }}>
                {plants.filter((p) => Boolean(p.speciesId)).length}
              </strong>{' '}
              из {plants.length}
            </div>
            {autoLinkableCount > 0 ? (
              <div>
                <button
                  type="button"
                  class="btn primary sm"
                  onClick={async () => {
                    const count = await onAutoLinkAllSpecies();
                    setSavedMsg(`Связано растений со справочником: ${count}`);
                  }}
                >
                  Автосвязать найденные ({autoLinkableCount})
                </button>
              </div>
            ) : null}
          </section>

          <section class="card">
            <h3>Дополнительно: JSON и фото</h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              <button
                type="button"
                class="btn"
                disabled={ioBusy}
                onClick={() => jsonInputRef.current?.click()}
              >
                Импорт garden.json
              </button>
              <button
                type="button"
                class="btn"
                disabled={ioBusy}
                onClick={() => photosInputRef.current?.click()}
              >
                Загрузить фото (файлы)
              </button>
              <button type="button" class="btn" disabled={ioBusy} onClick={onExportJson}>
                Экспорт JSON
              </button>
              <button type="button" class="btn danger" disabled={ioBusy} onClick={onClearDb}>
                Очистить базу
              </button>
            </div>
          </section>

          <input
            ref={zipInputRef}
            type="file"
            accept=".zip,application/zip"
            hidden
            onChange={(e) => {
              const f = (e.currentTarget as HTMLInputElement).files?.[0];
              (e.currentTarget as HTMLInputElement).value = '';
              if (f) onRestoreZip(f, replaceOnZip);
            }}
          />
          <input
            ref={jsonInputRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const f = (e.currentTarget as HTMLInputElement).files?.[0];
              (e.currentTarget as HTMLInputElement).value = '';
              if (f) onImportJson(f);
            }}
          />
          <input
            ref={photosInputRef}
            type="file"
            multiple
            accept="image/*"
            hidden
            onChange={(e) => {
              const files = (e.currentTarget as HTMLInputElement).files;
              if (files && files.length > 0) onImportPhotos(files);
              (e.currentTarget as HTMLInputElement).value = '';
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
