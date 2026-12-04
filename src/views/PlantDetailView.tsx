import { useEffect, useState } from 'preact/hooks';
import { AiAnalysisPanel } from '../components/AiAnalysisPanel.js';
import { PhotoCompare } from '../components/PhotoCompare.js';
import { PlantThumb } from '../components/PlantThumb.js';
import { WorldMapSvg } from '../components/WorldMapSvg.js';
import {
  CATEGORY_LABELS_RU,
  TOXICITY_LABELS_RU,
  getSpeciesById,
  matchPlantToSpecies,
  type BotanicalSpecies
} from '../core/botany.js';
import { formatDueLabel, getPlantCareStatus, nextFeedText } from '../core/care.js';
import {
  HEALTH_STATUS_LABELS_RU,
  HEALTH_STATUS_PILL_CLASS,
  OBSERVATION_TAGS,
  buildPlantDevelopmentSummary,
  type IssueArcStatus
} from '../core/development.js';
import { compressImageFile, saveLocalPhoto } from '../core/photos.js';
import { MON_SHORT, formatDateRu, type YmdParts } from '../core/ui-helpers.js';
import type { WorldMapData } from '../core/world-map.js';
import type { WeatherSummary } from '../core/weather.js';
import type { AiConfig, GardenState, Observation, Plant, PlantPhotos } from '../core/types.js';
import { usePhotoUrl } from '../hooks/usePhotoUrl.js';

export type DetailSubTab = 'overview' | 'history' | 'botany';

const ARC_STATUS_LABEL: Record<IssueArcStatus, string> = {
  open: 'Открыта',
  recovering: 'Восстановление',
  resolved: 'Решена'
};

const ARC_STATUS_PILL: Record<IssueArcStatus, string> = {
  open: 'alert',
  recovering: 'water',
  resolved: 'leaf'
};

interface PlantDetailViewProps {
  plant: Plant | null;
  garden: GardenState;
  observations: readonly Observation[];
  today: YmdParts;
  weather: WeatherSummary | null;
  mapData: WorldMapData | null;
  botanicalDb: readonly BotanicalSpecies[];
  aiConfig: AiConfig;
  photoVersion: number;
  subTab: DetailSubTab;
  showBackButton: boolean;
  onChangeSubTab: (tab: DetailSubTab) => void;
  onBack: () => void;
  onWater: (plantId: string) => void;
  onFeed: (plantId: string) => void;
  onToggleHome: (plantId: string) => void;
  onLinkSpecies: (plantId: string, species: BotanicalSpecies) => Promise<void>;
  onEdit: (plant: Plant) => void;
  onAddObservation: (plantId: string) => void;
  onAddFollowUpObservation: (plantId: string, linkedObsId: string) => void;
  onEditObservation: (obs: Observation) => void;
  onDeleteObservation: (obsId: string) => void;
  onOpenSettings: () => void;
  onApplyScheduleProposal: (
    plantId: string,
    summerDays: number,
    winterDays: number
  ) => Promise<void>;
  onUploadSlotPhoto: (
    plantId: string,
    kind: keyof PlantPhotos,
    photoId: string,
    updatedAt: string
  ) => Promise<void>;
  onZoomPhoto: (photoId: string, caption: string) => void;
}

function ObsMiniPhoto({
  photoId,
  photoVersion,
  onClick
}: {
  photoId: string;
  photoVersion: number;
  onClick: () => void;
}) {
  const url = usePhotoUrl(photoId, photoVersion);
  if (!url) return null;
  return (
    <button type="button" class="obs-photo-btn" onClick={onClick}>
      <img src={url} alt="Фото наблюдения" loading="lazy" />
    </button>
  );
}

export function PlantDetailView({
  plant,
  garden,
  observations,
  today,
  weather,
  mapData,
  botanicalDb,
  aiConfig,
  photoVersion,
  subTab,
  showBackButton,
  onChangeSubTab,
  onBack,
  onWater,
  onFeed,
  onToggleHome,
  onLinkSpecies,
  onEdit,
  onAddObservation,
  onAddFollowUpObservation,
  onEditObservation,
  onDeleteObservation,
  onOpenSettings,
  onApplyScheduleProposal,
  onUploadSlotPhoto,
  onZoomPhoto
}: PlantDetailViewProps) {
  const [photoKind, setPhotoKind] = useState<keyof PlantPhotos | 'obs'>('own');
  const [uploading, setUploading] = useState(false);
  const [historyTagFilter, setHistoryTagFilter] = useState<string>('all');

  useEffect(() => {
    setHistoryTagFilter('all');
  }, [plant?.id]);

  if (!plant) {
    return (
      <div class="card muted" style={{ padding: '28px', textAlign: 'center' }}>
        Выберите растение из списка, чтобы открыть подробную карточку.
      </div>
    );
  }

  const plantObs = observations.filter((o) => o.plantId === plant.id);
  const latestObsPhoto = plantObs.find((o) => o.photoIds.length > 0)?.photoIds[0] ?? null;
  const activePhotoId =
    photoKind === 'obs' ? latestObsPhoto : plant.photos[photoKind] ?? null;

  const status = getPlantCareStatus(plant, garden, today, weather?.wxd ?? null);
  const waterDates = (garden.watering[plant.id] ?? []).slice().reverse().slice(0, 10);
  const feedDates = (garden.feeding[plant.id] ?? []).slice().reverse().slice(0, 6);
  const linkedSpecies = plant.speciesId ? getSpeciesById(botanicalDb, plant.speciesId) : null;
  const suggestedSpecies = !linkedSpecies ? matchPlantToSpecies(plant, botanicalDb) : null;
  const dev =
    subTab === 'history'
      ? buildPlantDevelopmentSummary(
          plant,
          garden,
          plantObs,
          today,
          weather,
          linkedSpecies ?? suggestedSpecies
        )
      : null;
  const filteredTimeline =
    dev === null
      ? []
      : historyTagFilter === 'all'
        ? dev.timeline
        : dev.timeline.filter((o) => o.tags.includes(historyTagFilter));

  const handleUpload = async (ev: Event) => {
    const input = ev.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || photoKind === 'obs') return;
    setUploading(true);
    try {
      const photoId = `${photoKind}_${plant.id}`;
      const compressed = await compressImageFile(file, 1280, 0.82);
      const saved = await saveLocalPhoto(photoId, compressed, `${photoId}.jpg`);
      await onUploadSlotPhoto(plant.id, photoKind, photoId, saved.updatedAt);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div class="stack">
      {showBackButton ? (
        <div>
          <button type="button" class="btn sm" onClick={onBack}>
            ← Растения
          </button>
        </div>
      ) : null}

      <section class="card">
        <div class="detail-hero">
          <div
            style={{ cursor: activePhotoId ? 'zoom-in' : 'default' }}
            onClick={() => {
              if (activePhotoId) onZoomPhoto(activePhotoId, plant.ru);
            }}
          >
            <PlantThumb
              plant={plant}
              photoIdOverride={activePhotoId}
              photoVersion={photoVersion}
              large
            />
          </div>

          <div style={{ minWidth: 0, flex: 1, display: 'grid', gap: '6px' }}>
            <h2>{plant.ru}</h2>
            {plant.lat ? (
              <div class="plant-lat">
                {plant.lat}
                {plant.en ? ` · ${plant.en}` : ''}
              </div>
            ) : null}
            <div class="chips-row">
              {(
                [
                  ['own', 'Наше фото'],
                  ['ref', 'Эталон'],
                  ['flw', 'Цветок'],
                  ...(latestObsPhoto ? ([['obs', 'Из журнала']] as const) : [])
                ] as const
              ).map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  class={`chip ${photoKind === kind ? 'active' : ''}`}
                  onClick={() => setPhotoKind(kind)}
                >
                  {label}
                </button>
              ))}
              {photoKind !== 'obs' ? (
                <label class="btn sm">
                  {uploading ? 'Загрузка…' : activePhotoId ? 'Заменить фото' : '+ Загрузить фото'}
                  <input type="file" accept="image/*" hidden onChange={handleUpload} />
                </label>
              ) : null}
            </div>
          </div>
        </div>

        <div class="detail-actions">
          <button type="button" class="btn water" onClick={() => onWater(plant.id)}>
            {plant.mist ? 'Опрыскал' : 'Полил'}
          </button>
          <button type="button" class="btn primary" onClick={() => onFeed(plant.id)}>
            Удобрил
          </button>
          <button
            type="button"
            class={`btn ${status.isHome ? 'primary' : ''}`}
            onClick={() => onToggleHome(plant.id)}
          >
            {status.isHome ? 'Дома ✓' : 'На балконе'}
          </button>
          <button type="button" class="btn obs" onClick={() => onAddObservation(plant.id)}>
            + Наблюдение
          </button>
          <button type="button" class="btn" onClick={() => onEdit(plant)}>
            Редактировать
          </button>
        </div>
      </section>

      <div class="chips-row">
        {(
          [
            ['overview', 'Обзор'],
            ['history', `История и развитие (${plantObs.length})`],
            ['botany', 'Уход и ботаника']
          ] as const
        ).map(([id, label]) => (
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

      {subTab === 'overview' ? (
        <section class="card">
          <div class="kv-grid">
            <div class="kv-box">
              <span>Статус полива</span>
              <b>{formatDueLabel(plant, status)}</b>
            </div>
            <div class="kv-box">
              <span>Последний полив</span>
              <b>{status.lastWatered ? formatDateRu(status.lastWatered) : 'Нет записей'}</b>
            </div>
            <div class="kv-box">
              <span>Интервал (цель / факт)</span>
              <b>
                ~{Math.round(status.iv * 10) / 10} дн.
                {status.avgActualInterval ? ` / ${status.avgActualInterval} дн.` : ''}
              </b>
            </div>
            <div class="kv-box">
              <span>Следующая подкормка</span>
              <b>{nextFeedText(plant, today.m)}</b>
            </div>
          </div>

          {status.nextWindow ? (
            <div class="subcard muted">
              Окно полива: <strong style={{ color: 'var(--ink)' }}>{formatDateRu(status.nextWindow[0])}</strong> —{' '}
              <strong style={{ color: 'var(--ink)' }}>{formatDateRu(status.nextWindow[2])}</strong>
            </div>
          ) : null}

          {plant.west || plant.indoor ? (
            <div class="subcard stack">
              {plant.west ? (
                <div>
                  <strong>На балконе:</strong> <span class="muted">{plant.west}</span>
                </div>
              ) : null}
              {plant.indoor ? (
                <div>
                  <strong>В квартире:</strong> <span class="muted">{plant.indoor}</span>
                </div>
              ) : null}
            </div>
          ) : null}

          {plant.light || plant.wat || plant.fert || plant.blm ? (
            <div class="subcard stack">
              {plant.light ? (
                <div>
                  <strong>Свет:</strong> <span class="muted">{plant.light}</span>
                </div>
              ) : null}
              {plant.wat ? (
                <div>
                  <strong>Полив:</strong> <span class="muted">{plant.wat}</span>
                </div>
              ) : null}
              {plant.fert ? (
                <div>
                  <strong>Подкормка:</strong> <span class="muted">{plant.fert}</span>
                </div>
              ) : null}
              {plant.blm ? (
                <div>
                  <strong>Цветение:</strong> <span class="muted">{plant.blm}</span>
                </div>
              ) : null}
            </div>
          ) : null}

          {plant.origin.t || plant.origin.c?.length || plant.origin.pt?.length ? (
            <div class="stack">
              <div class="muted">
                <strong>Родина:</strong> {plant.origin.t || plant.cont || 'Не указана'}
              </div>
              <WorldMapSvg
                mapData={mapData}
                plants={[plant]}
                selectedPlantId={plant.id}
                ariaLabel={`Ареал: ${plant.ru}`}
              />
            </div>
          ) : null}
        </section>
      ) : null}

      {subTab === 'history' && dev ? (
        <div class="stack">
          {dev.alerts.map((alert) => {
            const isAlert = alert.severity === 'alert';
            return (
              <div key={alert.id} class={isAlert ? 'alert-banner' : 'warn-banner'}>
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: '13px',
                      fontWeight: 700,
                      color: isAlert ? 'var(--alert)' : 'var(--sun)'
                    }}
                  >
                    {alert.title}
                  </div>
                  <div class="muted" style={{ color: 'var(--ink)' }}>
                    {alert.reason}
                  </div>
                </div>
                <span class={`pill ${isAlert ? 'alert' : 'sun'}`}>
                  {isAlert ? 'Важно' : 'Внимание'}
                </span>
              </div>
            );
          })}

          <section class="card">
            <div class="today-head">
              <h3>Развитие и динамика</h3>
              <span class="pill">{dev.rollup.adherenceLabel}</span>
            </div>
            <div class="kv-grid">
              <div class="kv-box">
                <span>В коллекции</span>
                <b>
                  {dev.rollup.daysInCollection === null
                    ? 'Нет записей'
                    : dev.rollup.daysInCollection === 0
                      ? 'С сегодняшнего дня'
                      : `${dev.rollup.daysInCollection} дн.`}
                </b>
              </div>
              <div class="kv-box">
                <span>Поливов / подкормок</span>
                <b>
                  {dev.rollup.totalWaterings} / {dev.rollup.totalFeedings}
                </b>
              </div>
              <div class="kv-box">
                <span>Интервал (цель / факт 90д)</span>
                <b>
                  ~{dev.rollup.targetIntervalDays} дн.
                  {dev.rollup.recentActualIntervalDays !== null
                    ? ` / ${dev.rollup.recentActualIntervalDays} дн.`
                    : dev.rollup.avgActualIntervalDays !== null
                      ? ` / ${dev.rollup.avgActualIntervalDays} дн.`
                      : ''}
                </b>
              </div>
              <div class="kv-box">
                <span>Водный стресс</span>
                <b
                  style={{
                    color:
                      dev.rollup.waterStress.level === 'high'
                        ? 'var(--alert)'
                        : dev.rollup.waterStress.level === 'mild'
                          ? 'var(--sun)'
                          : 'inherit'
                  }}
                >
                  {dev.rollup.waterStress.level === 'none'
                    ? 'В норме'
                    : dev.rollup.waterStress.level === 'high'
                      ? 'Высокий'
                      : 'Умеренный'}
                </b>
              </div>
            </div>

            {dev.rollup.waterStress.level !== 'none' ? (
              <div class="subcard muted" style={{ color: 'var(--ink)' }}>
                {dev.rollup.waterStress.detail}
              </div>
            ) : null}

            {!dev.rollup.bloom.isNonFlowering &&
            (dev.rollup.bloom.expectedMonths.length > 0 || dev.rollup.bloom.byYear.length > 0) ? (
              <div class="subcard stack">
                <div class="today-head">
                  <strong>Цветение по годам</strong>
                  {dev.rollup.bloom.totalBloomObservations > 0 ? (
                    <span class="pill bloom">
                      Записей: {dev.rollup.bloom.totalBloomObservations}
                    </span>
                  ) : null}
                </div>
                {dev.rollup.bloom.expectedMonths.length > 0 ? (
                  <div class="badges" style={{ alignItems: 'center' }}>
                    <span class="muted">Ожидается:</span>
                    {dev.rollup.bloom.expectedMonths.map((m) => (
                      <span key={m} class="pill bloom">
                        {MON_SHORT[m - 1]}
                      </span>
                    ))}
                  </div>
                ) : null}
                {dev.rollup.bloom.byYear.length > 0 ? (
                  <div class="stack" style={{ gap: '4px' }}>
                    {dev.rollup.bloom.byYear.map((yr) => (
                      <div key={yr.year} class="badges" style={{ alignItems: 'center' }}>
                        <span class="mono muted">{yr.year}:</span>
                        {yr.observedMonths.map((m) => (
                          <span key={m} class="pill leaf">
                            {MON_SHORT[m - 1]}
                          </span>
                        ))}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div class="muted">Отметок с тегом «цветение» пока нет.</div>
                )}
              </div>
            ) : null}
          </section>

          <PhotoCompare
            photos={dev.photos.allPhotos}
            defaultBeforeId={dev.photos.before?.photoId ?? null}
            defaultAfterId={dev.photos.after?.photoId ?? null}
            photoVersion={photoVersion}
            onZoomPhoto={onZoomPhoto}
          />

          {dev.issueArcs.length > 0 ? (
            <section class="card">
              <div class="today-head">
                <h3>Проблемы и восстановление</h3>
                <span class="muted">
                  Открыто: {dev.openProblemCount} · Решено: {dev.resolvedProblemCount}
                </span>
              </div>
              <div class="stack">
                {dev.issueArcs.map((arc) => (
                  <div key={arc.id} class="arc-card">
                    <div class="today-head">
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                        <span class={`pill ${ARC_STATUS_PILL[arc.status]}`}>
                          {ARC_STATUS_LABEL[arc.status]}
                        </span>
                        <span class="mono muted">
                          с {formatDateRu(arc.openedDate)} · {arc.daysOpen} дн.
                        </span>
                      </div>
                      {arc.status !== 'resolved' ? (
                        <button
                          type="button"
                          class="btn sm obs"
                          onClick={() => onAddFollowUpObservation(plant.id, arc.id)}
                        >
                          + Обновление / восстановление
                        </button>
                      ) : null}
                    </div>
                    {arc.symptoms.length > 0 ? (
                      <div class="badges">
                        {arc.symptoms.map((s) => (
                          <span key={s} class="pill">
                            {s}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    <div class="arc-steps">
                      {arc.entries.map((entry) => (
                        <div key={entry.id} class="arc-step">
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                            <span class="mono" style={{ fontWeight: 600 }}>
                              {formatDateRu(entry.date)}
                            </span>
                            {entry.tags.map((t) => (
                              <span key={t} class="pill obs">
                                {t}
                              </span>
                            ))}
                            {entry.healthStatus ? (
                              <span class={`pill ${HEALTH_STATUS_PILL_CLASS[entry.healthStatus]}`}>
                                {HEALTH_STATUS_LABELS_RU[entry.healthStatus]}
                              </span>
                            ) : null}
                          </div>
                          {entry.text ? <div class="muted">{entry.text}</div> : null}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section class="card">
            <div class="today-head">
              <h3>Хронология наблюдений</h3>
              <button type="button" class="btn sm obs" onClick={() => onAddObservation(plant.id)}>
                + Добавить запись
              </button>
            </div>
            {dev.timeline.length > 0 ? (
              <div class="chips-row">
                <button
                  type="button"
                  class={`chip ${historyTagFilter === 'all' ? 'obs-active' : ''}`}
                  onClick={() => setHistoryTagFilter('all')}
                >
                  Все ({dev.timeline.length})
                </button>
                {OBSERVATION_TAGS.map((tag) => {
                  const count = dev.timeline.filter((o) => o.tags.includes(tag)).length;
                  if (count === 0) return null;
                  return (
                    <button
                      key={tag}
                      type="button"
                      class={`chip ${historyTagFilter === tag ? 'obs-active' : ''}`}
                      onClick={() => setHistoryTagFilter(tag)}
                    >
                      {tag} ({count})
                    </button>
                  );
                })}
              </div>
            ) : null}
            {filteredTimeline.length === 0 ? (
              <p class="muted" style={{ margin: 0 }}>
                {dev.timeline.length === 0
                  ? 'Наблюдений по этому растению пока нет.'
                  : 'По выбранному тегу наблюдений нет.'}
              </p>
            ) : (
              <div class="stack">
                {filteredTimeline.map((o) => (
                  <div key={o.id} class="subcard stack">
                    <div class="today-head">
                      <span class="mono" style={{ fontSize: '12.5px', fontWeight: 600 }}>
                        {formatDateRu(o.date)}
                      </span>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', alignItems: 'center' }}>
                        {o.tags.map((t) => (
                          <span key={t} class="pill obs">
                            {t}
                          </span>
                        ))}
                        {o.healthStatus ? (
                          <span class={`pill ${HEALTH_STATUS_PILL_CLASS[o.healthStatus]}`}>
                            {HEALTH_STATUS_LABELS_RU[o.healthStatus]}
                          </span>
                        ) : null}
                        {o.linkedObservationId ? (
                          <span class="pill">в дуге проблемы</span>
                        ) : null}
                        <button
                          type="button"
                          class="btn sm"
                          onClick={() => onEditObservation(o)}
                        >
                          Изменить
                        </button>
                        <button
                          type="button"
                          class="btn sm danger"
                          onClick={() => {
                            if (window.confirm('Удалить это наблюдение?')) {
                              onDeleteObservation(o.id);
                            }
                          }}
                        >
                          Удалить
                        </button>
                      </div>
                    </div>
                    {o.text ? <div style={{ fontSize: '13.5px' }}>{o.text}</div> : null}
                    {o.symptoms && o.symptoms.length > 0 ? (
                      <div class="badges">
                        {o.symptoms.map((s) => (
                          <span key={s} class="pill">
                            {s}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {o.photoIds.length > 0 ? (
                      <div class="obs-photos">
                        {o.photoIds.map((pid) => (
                          <ObsMiniPhoto
                            key={pid}
                            photoId={pid}
                            photoVersion={photoVersion}
                            onClick={() => onZoomPhoto(pid, `${plant.ru} · ${o.date}`)}
                          />
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section class="card">
            <h3>История поливов и подкормок</h3>
            <div>
              <div class="muted" style={{ marginBottom: '6px' }}>
                Последние поливы:
              </div>
              {waterDates.length ? (
                <div class="badges">
                  {waterDates.map((d) => (
                    <span key={d} class="pill water mono">
                      {d}
                    </span>
                  ))}
                </div>
              ) : (
                <div class="muted">Записей полива нет</div>
              )}
            </div>
            <div>
              <div class="muted" style={{ marginBottom: '6px' }}>
                Последние подкормки:
              </div>
              {feedDates.length ? (
                <div class="badges">
                  {feedDates.map((d) => (
                    <span key={d} class="pill leaf mono">
                      {d}
                    </span>
                  ))}
                </div>
              ) : (
                <div class="muted">Записей подкормки нет</div>
              )}
            </div>
          </section>

          <AiAnalysisPanel
            plant={plant}
            garden={garden}
            plantObservations={plantObs}
            today={today}
            weather={weather}
            species={linkedSpecies ?? suggestedSpecies}
            aiConfig={aiConfig}
            onOpenSettings={onOpenSettings}
            onApplyScheduleProposal={onApplyScheduleProposal}
          />
        </div>
      ) : null}

      {subTab === 'botany' ? (
        <div class="stack">
          <section class="card">
            <div class="today-head">
              <h3>Ботаника и параметры</h3>
              <button type="button" class="btn sm" onClick={() => onEdit(plant)}>
                Редактировать
              </button>
            </div>
            <div class="kv-grid">
              <div class="kv-box">
                <span>Латинское название</span>
                <b>{plant.lat || '—'}</b>
              </div>
              <div class="kv-box">
                <span>English</span>
                <b>{plant.en || '—'}</b>
              </div>
              <div class="kv-box">
                <span>Свет / Полив</span>
                <b>
                  {plant.sun}/3 · {plant.water}/3
                </b>
              </div>
              <div class="kv-box">
                <span>Интервал (лето / зима)</span>
                <b>
                  {plant.iv[0]} / {plant.iv[1]} дн.
                </b>
              </div>
            </div>

            <div>
              <div class="muted" style={{ marginBottom: '6px' }}>
                Цветение по месяцам:
              </div>
              <div class="month-grid">
                {MON_SHORT.map((lbl, idx) => (
                  <span
                    key={lbl}
                    class={`pill ${plant.bloom.includes(idx + 1) ? 'bloom' : ''}`}
                  >
                    {lbl}
                  </span>
                ))}
              </div>
            </div>

            <div>
              <div class="muted" style={{ marginBottom: '6px' }}>
                Подкормка по месяцам:
              </div>
              <div class="month-grid">
                {MON_SHORT.map((lbl, idx) => (
                  <span
                    key={lbl}
                    class={`pill ${plant.feed.includes(idx + 1) ? 'leaf' : ''}`}
                  >
                    {lbl}
                  </span>
                ))}
              </div>
            </div>
          </section>

          {linkedSpecies ? (
            <section class="card stack">
              <div class="today-head">
                <h3>Справочник вида</h3>
                <span class="pill">{CATEGORY_LABELS_RU[linkedSpecies.category]}</span>
              </div>

              <div class="badges">
                {linkedSpecies.toxicity ? (
                  <span class={`pill ${linkedSpecies.toxicity === 'non-toxic' ? 'leaf' : ''}`}>
                    {TOXICITY_LABELS_RU[linkedSpecies.toxicity]}
                  </span>
                ) : null}
                <span class="pill">Мин. температура: {linkedSpecies.minTempC}°C</span>
                <span class="pill">
                  {linkedSpecies.indoorSuitable ? 'Подходит для дома' : 'Лучше на балконе / улице'}
                </span>
              </div>

              <div>
                <div class="muted" style={{ marginBottom: '6px' }}>
                  Научная классификация:
                </div>
                <div class="taxonomy-grid">
                  {(
                    [
                      ['Царство (Kingdom)', linkedSpecies.classification.kingdom],
                      ['Отдел (Phylum)', linkedSpecies.classification.phylum],
                      ['Класс (Class)', linkedSpecies.classification.class],
                      ['Порядок (Order)', linkedSpecies.classification.order],
                      ['Семейство (Family)', linkedSpecies.classification.family],
                      ['Род (Genus)', linkedSpecies.classification.genus],
                      ['Вид (Species)', linkedSpecies.classification.species]
                    ] as const
                  )
                    .filter(([, val]) => Boolean(val))
                    .map(([label, val]) => (
                      <div key={label} class="kv-box">
                        <span>{label}</span>
                        <b>{val}</b>
                      </div>
                    ))}
                </div>
              </div>

              <div class="subcard stack">
                <div>
                  <strong>Происхождение:</strong>{' '}
                  <span>{linkedSpecies.origin.regionRu}</span>{' '}
                  <span class="muted">({linkedSpecies.origin.regionEn})</span>
                </div>
                {linkedSpecies.origin.countriesIso.length > 0 ? (
                  <div class="badges">
                    {linkedSpecies.origin.countriesIso.map((code) => (
                      <span key={code} class="pill mono">
                        {code}
                      </span>
                    ))}
                  </div>
                ) : null}
                {linkedSpecies.synonyms && linkedSpecies.synonyms.length > 0 ? (
                  <div class="muted" style={{ fontSize: '12.5px' }}>
                    <strong>Синонимы:</strong> <em>{linkedSpecies.synonyms.join(', ')}</em>
                  </div>
                ) : null}
              </div>

              {linkedSpecies.commonPests.length > 0 ? (
                <div>
                  <div class="muted" style={{ marginBottom: '6px' }}>
                    Частые вредители и проблемы:
                  </div>
                  <div class="badges">
                    {linkedSpecies.commonPests.map((pest) => (
                      <span key={pest} class="pill obs">
                        {pest}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              <div
                class="muted"
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '10px',
                  alignItems: 'center',
                  fontSize: '12px'
                }}
              >
                <a
                  href={`https://www.gbif.org/species/${linkedSpecies.provenance.gbifKey}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  GBIF #{linkedSpecies.provenance.gbifKey}
                </a>
                {linkedSpecies.provenance.wikiRuUrl ? (
                  <a
                    href={linkedSpecies.provenance.wikiRuUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Википедия
                  </a>
                ) : null}
                <span class="mono">Проверено: {linkedSpecies.provenance.verifiedAt}</span>
              </div>
            </section>
          ) : suggestedSpecies ? (
            <section class="card stack">
              <h3>Найдено совпадение в ботаническом каталоге</h3>
              <div class="muted">
                <strong style={{ color: 'var(--ink)' }}>{suggestedSpecies.ru}</strong> (
                <em>{suggestedSpecies.scientificName}</em> · {suggestedSpecies.family})
              </div>
              <div>
                <button
                  type="button"
                  class="btn primary sm"
                  onClick={() => onLinkSpecies(plant.id, suggestedSpecies)}
                >
                  Связать с каталогом
                </button>
              </div>
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
