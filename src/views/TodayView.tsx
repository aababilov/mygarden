import { DaylineSvg } from '../components/DaylineSvg.js';
import { PlantThumb } from '../components/PlantThumb.js';
import type { BotanicalSpecies } from '../core/botany.js';
import { formatDueLabel, getPlantCareStatus } from '../core/care.js';
import { hasLocation, season } from '../core/climate.js';
import { evaluateGardenHealthAlerts } from '../core/development.js';
import { formatDateRu, type YmdParts } from '../core/ui-helpers.js';
import type { WeatherSummary } from '../core/weather.js';
import type { GardenState, Observation, Plant } from '../core/types.js';

interface TodayViewProps {
  garden: GardenState;
  plants: readonly Plant[];
  observations: readonly Observation[];
  botanicalDb: readonly BotanicalSpecies[];
  today: YmdParts;
  weather: WeatherSummary | null;
  photoVersion: number;
  hasUnsavedBackup: boolean;
  onWaterPlant: (plantId: string) => void;
  onFeedPlant: (plantId: string) => void;
  onWaterMany: (plantIds: string[]) => void;
  onOpenPlant: (plantId: string, subTab?: 'overview' | 'history' | 'botany') => void;
  onOpenAddPlant: () => void;
  onOpenSettings: () => void;
  onDetectLocation: () => void;
}

export function TodayView({
  garden,
  plants,
  observations,
  botanicalDb,
  today,
  weather,
  photoVersion,
  hasUnsavedBackup,
  onWaterPlant,
  onFeedPlant,
  onWaterMany,
  onOpenPlant,
  onOpenAddPlant,
  onOpenSettings,
  onDetectLocation
}: TodayViewProps) {
  const statuses = plants.map((plant) => ({
    plant,
    status: getPlantCareStatus(plant, garden, today, weather?.wxd ?? null)
  }));

  const dueItems = statuses.filter(
    ({ status }) =>
      status.isDue || status.feedStatus === 'due' || status.feedStatus === 'late'
  );
  const dueWaterIds = dueItems
    .filter(({ status }) => status.isDue)
    .map(({ plant }) => plant.id);

  const healthAlerts = evaluateGardenHealthAlerts(
    garden,
    plants,
    observations,
    today,
    weather,
    botanicalDb
  );
  const seasonLabel = season(today.m, garden.settings.lat);
  const hemiLabel =
    garden.settings.lat !== null && garden.settings.lat >= 0
      ? 'Северное полушарие'
      : 'Южное полушарие';

  return (
    <div class="stack">
      <section class="card">
        <div class="today-head">
          <div>
            <div class="muted">
              {seasonLabel} · {hemiLabel}
              {garden.settings.locationName ? ` · ${garden.settings.locationName}` : ''}
            </div>
            <h2 class="today-date">{formatDateRu(today.str)}</h2>
          </div>
          <button
            type="button"
            class={`pill ${hasUnsavedBackup ? 'sun' : 'leaf'}`}
            style={{ border: '0' }}
            onClick={onOpenSettings}
          >
            {hasUnsavedBackup ? 'Есть изменения · сделать ZIP' : 'Локально · ZIP актуален'}
          </button>
        </div>

        {!hasLocation(garden.settings) ? (
          <div
            class="subcard"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px'
            }}
          >
            <span class="muted">
              Укажите координаты, чтобы видеть солнечный график и погодную поправку полива.
            </span>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button type="button" class="btn sm primary" onClick={onDetectLocation}>
                Определить
              </button>
              <button type="button" class="btn sm" onClick={onOpenSettings}>
                Вручную
              </button>
            </div>
          </div>
        ) : null}

        {weather && weather.slots.length > 0 ? (
          <div class="stack">
            <div class="wx-grid">
              {weather.slots.map((slot) => (
                <div key={slot.name} class="wx-slot">
                  <div class="wx-slot-top">
                    <span>{slot.name}</span>
                    <span>{slot.icon}</span>
                  </div>
                  <div class="wx-slot-temp">{slot.tempC} °C</div>
                  <div class="wx-slot-meta">
                    вл. {slot.humidityPct}% ·{' '}
                    {slot.precipMm >= 0.1 ? `${slot.precipMm} мм` : slot.skyLabel}
                  </div>
                </div>
              ))}
            </div>
            {weather.note ? (
              <div
                class={`pill ${weather.dryingPct > 5 ? 'sun' : weather.dryingPct < -5 ? 'water' : ''}`}
                style={{ width: 'fit-content', maxWidth: '100%' }}
              >
                {weather.note}
              </div>
            ) : null}
          </div>
        ) : null}

        <DaylineSvg settings={garden.settings} today={today} />
      </section>

      {plants.length === 0 ? (
        <section class="card" style={{ borderStyle: 'dashed', borderColor: 'var(--leaf)' }}>
          <h3>Сад пока пуст</h3>
          <p class="muted" style={{ margin: 0 }}>
            Добавьте первое растение или восстановите каталог с фотографиями из ZIP-архива.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <button type="button" class="btn primary" onClick={onOpenAddPlant}>
              + Добавить растение
            </button>
            <button type="button" class="btn" onClick={onOpenSettings}>
              Восстановить из ZIP
            </button>
          </div>
        </section>
      ) : null}

      {healthAlerts.map((alert) => {
        const isAlert = alert.severity === 'alert';
        return (
          <button
            key={alert.id}
            type="button"
            class={isAlert ? 'alert-banner' : 'warn-banner'}
            onClick={() => onOpenPlant(alert.plantId, 'history')}
          >
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: '13px',
                  fontWeight: 700,
                  color: isAlert ? 'var(--alert)' : 'var(--sun)'
                }}
              >
                {alert.title} · {alert.plantName}
              </div>
              <div class="muted" style={{ color: 'var(--ink)' }}>
                {alert.reason}
              </div>
            </div>
            <span class={`pill ${isAlert ? 'alert' : 'sun'}`}>Открыть</span>
          </button>
        );
      })}

      {plants.length > 0 ? (
        <section class="card">
          <div class="today-head">
            <div>
              <h3>Задачи на сегодня</h3>
              <div class="muted">
                {dueItems.length > 0
                  ? `Требуют внимания: ${dueItems.length}`
                  : 'Все растения политы и подкормлены по графику'}
              </div>
            </div>
            {dueWaterIds.length > 1 ? (
              <button
                type="button"
                class="btn sm water"
                onClick={() => onWaterMany(dueWaterIds)}
              >
                Отметить все ({dueWaterIds.length})
              </button>
            ) : null}
          </div>

          {dueItems.length > 0 ? (
            <div class="stack">
              {dueItems.map(({ plant, status }) => {
                const feedDue =
                  status.feedStatus === 'due' || status.feedStatus === 'late';
                return (
                  <div key={plant.id} class="due-item">
                    <button
                      type="button"
                      class="due-item-main"
                      onClick={() => onOpenPlant(plant.id, 'overview')}
                    >
                      <PlantThumb plant={plant} photoVersion={photoVersion} />
                      <div style={{ minWidth: 0 }}>
                        <div class="plant-name">{plant.ru}</div>
                        <div class="muted">
                          {status.isDue ? formatDueLabel(plant, status) : 'Полив в норме'}
                          {feedDue ? ' · пора подкормить' : ''}
                        </div>
                      </div>
                    </button>
                    <div class="due-item-actions">
                      {feedDue ? (
                        <button
                          type="button"
                          class="btn sm primary"
                          onClick={() => onFeedPlant(plant.id)}
                        >
                          Удобрил
                        </button>
                      ) : null}
                      {status.isDue ? (
                        <button
                          type="button"
                          class="btn sm water"
                          onClick={() => onWaterPlant(plant.id)}
                        >
                          {plant.mist ? 'Опрыскал' : 'Полил'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
