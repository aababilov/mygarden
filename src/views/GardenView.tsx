import { useState } from 'preact/hooks';
import { PlantThumb } from '../components/PlantThumb.js';
import { formatDueLabel, getPlantCareStatus, hasActiveProblem } from '../core/care.js';
import type { YmdParts } from '../core/ui-helpers.js';
import type { WeatherSummary } from '../core/weather.js';
import type { GardenState, Observation, Plant } from '../core/types.js';

type FilterKind = 'all' | 'due' | 'indoor' | 'bloom' | 'feed' | 'problem';

interface GardenViewProps {
  garden: GardenState;
  plants: readonly Plant[];
  observations: readonly Observation[];
  today: YmdParts;
  weather: WeatherSummary | null;
  photoVersion: number;
  selectedPlantId: string | null;
  highlightSelected: boolean;
  onSelectPlant: (plantId: string) => void;
  onOpenAddPlant: () => void;
}

export function GardenView({
  garden,
  plants,
  observations,
  today,
  weather,
  photoVersion,
  selectedPlantId,
  highlightSelected,
  onSelectPlant,
  onOpenAddPlant
}: GardenViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterKind>('all');

  const obsByPlant = new Map<string, Observation[]>();
  for (const o of observations) {
    const list = obsByPlant.get(o.plantId) ?? [];
    list.push(o);
    obsByPlant.set(o.plantId, list);
  }

  const q = search.trim().toLowerCase();
  const entries = plants
    .map((plant) => ({
      plant,
      status: getPlantCareStatus(plant, garden, today, weather?.wxd ?? null),
      activeProblem: hasActiveProblem(obsByPlant.get(plant.id) ?? [])
    }))
    .filter(({ plant, status, activeProblem }) => {
      if (filter === 'due' && !status.isDue) return false;
      if (filter === 'indoor' && !status.isHome) return false;
      if (filter === 'bloom' && !status.isBloomMonth) return false;
      if (filter === 'feed' && !status.isFeedMonth) return false;
      if (filter === 'problem' && !activeProblem) return false;
      if (q) {
        const hay = `${plant.ru} ${plant.en} ${plant.lat} ${plant.west} ${plant.origin.t}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

  const chips: ReadonlyArray<readonly [FilterKind, string]> = [
    ['all', `Все (${plants.length})`],
    ['due', 'Пора полить'],
    ['indoor', 'Дома'],
    ['bloom', 'Цветут'],
    ['feed', 'Подкормка'],
    ['problem', 'Проблемы']
  ];

  return (
    <div class="stack">
      <div class="card" style={{ padding: '12px' }}>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <input
            type="search"
            value={search}
            placeholder="Поиск по названию, латыни, месту…"
            style={{ flex: 1, minWidth: 0 }}
            onInput={(e) => setSearch((e.currentTarget as HTMLInputElement).value)}
          />
          <button type="button" class="btn primary" onClick={onOpenAddPlant}>
            + Растение
          </button>
        </div>

        <div class="chips-row">
          {chips.map(([id, label]) => (
            <button
              key={id}
              type="button"
              class={`chip ${filter === id ? 'active' : ''}`}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {entries.length === 0 ? (
        <div class="card muted" style={{ textAlign: 'center', padding: '24px' }}>
          По вашему фильтру растений не найдено.
        </div>
      ) : (
        <div class="plant-grid">
          {entries.map(({ plant, status, activeProblem }) => {
            const isSel = highlightSelected && selectedPlantId === plant.id;
            return (
              <button
                key={plant.id}
                type="button"
                class={`plant-card ${isSel ? 'selected' : ''}`}
                onClick={() => onSelectPlant(plant.id)}
              >
                <PlantThumb plant={plant} photoVersion={photoVersion} />
                <div class="plant-meta">
                  <div class="plant-name">{plant.ru}</div>
                  {plant.lat ? <div class="plant-lat">{plant.lat}</div> : null}
                  <div class="badges">
                    <span class={`pill ${status.isDue ? 'water' : ''}`}>
                      {formatDueLabel(plant, status)}
                    </span>
                    {status.isHome ? <span class="pill leaf">Дома</span> : null}
                    {status.isBloomMonth ? <span class="pill bloom">Цветёт</span> : null}
                    {activeProblem ? <span class="pill alert">Проблема</span> : null}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
