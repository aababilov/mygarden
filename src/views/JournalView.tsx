import { useState } from 'preact/hooks';
import {
  HEALTH_STATUS_LABELS_RU,
  HEALTH_STATUS_PILL_CLASS,
  OBSERVATION_TAGS
} from '../core/development.js';
import { formatDateRu } from '../core/ui-helpers.js';
import type { Observation, Plant } from '../core/types.js';
import { usePhotoUrl } from '../hooks/usePhotoUrl.js';

const TAG_FILTERS = ['all', ...OBSERVATION_TAGS] as const;

interface JournalViewProps {
  plants: readonly Plant[];
  observations: readonly Observation[];
  photoVersion: number;
  onAddObservation: (defaultPlantId?: string) => void;
  onEditObservation: (obs: Observation) => void;
  onOpenPlant: (plantId: string) => void;
  onDeleteObservation: (obsId: string) => void;
  onZoomPhoto: (photoId: string, caption: string) => void;
}

function JournalPhoto({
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

export function JournalView({
  plants,
  observations,
  photoVersion,
  onAddObservation,
  onEditObservation,
  onOpenPlant,
  onDeleteObservation,
  onZoomPhoto
}: JournalViewProps) {
  const [plantFilter, setPlantFilter] = useState('all');
  const [tagFilter, setTagFilter] = useState('all');

  const plantById = new Map(plants.map((p) => [p.id, p]));
  const filtered = observations.filter((o) => {
    if (plantFilter !== 'all' && o.plantId !== plantFilter) return false;
    if (tagFilter !== 'all' && !o.tags.includes(tagFilter)) return false;
    return true;
  });

  return (
    <div class="stack">
      <section class="card" style={{ padding: '12px' }}>
        <div class="today-head">
          <h2>Журнал наблюдений</h2>
          <button type="button" class="btn obs" onClick={() => onAddObservation()}>
            + Запись
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
          <select
            value={plantFilter}
            aria-label="Фильтр по растению"
            onChange={(e) => setPlantFilter((e.currentTarget as HTMLSelectElement).value)}
          >
            <option value="all">Все растения</option>
            {plants.map((p) => (
              <option key={p.id} value={p.id}>
                {p.ru}
              </option>
            ))}
          </select>

          <div class="chips-row" style={{ flex: 1 }}>
            {TAG_FILTERS.map((tag) => (
              <button
                key={tag}
                type="button"
                class={`chip ${tagFilter === tag ? 'obs-active' : ''}`}
                onClick={() => setTagFilter(tag)}
              >
                {tag === 'all' ? 'Все теги' : tag}
              </button>
            ))}
          </div>
        </div>
      </section>

      {filtered.length === 0 ? (
        <div class="card muted" style={{ padding: '24px', textAlign: 'center' }}>
          По выбранным фильтрам записей нет.
        </div>
      ) : (
        <div class="stack">
          {filtered.map((o) => {
            const p = plantById.get(o.plantId);
            const plantName = p?.ru || o.plantId;
            return (
              <article key={o.id} class="obs-card">
                <div class="today-head">
                  <button
                    type="button"
                    style={{
                      border: 0,
                      background: 'transparent',
                      padding: 0,
                      color: 'var(--leaf)',
                      fontWeight: 700,
                      fontSize: '15px',
                      textAlign: 'left'
                    }}
                    onClick={() => {
                      if (p) onOpenPlant(p.id);
                    }}
                  >
                    {plantName}
                  </button>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <span class="mono muted">{formatDateRu(o.date)}</span>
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
                        if (window.confirm('Удалить эту запись?')) {
                          onDeleteObservation(o.id);
                        }
                      }}
                    >
                      Удалить
                    </button>
                  </div>
                </div>

                {o.tags.length > 0 || o.healthStatus ? (
                  <div class="badges">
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
                  </div>
                ) : null}

                {o.text ? <div style={{ fontSize: '14px' }}>{o.text}</div> : null}

                {o.symptoms && o.symptoms.length > 0 ? (
                  <div class="badges">
                    {o.symptoms.map((sym) => (
                      <span key={sym} class="pill">
                        {sym}
                      </span>
                    ))}
                  </div>
                ) : null}

                {o.photoIds.length > 0 ? (
                  <div class="obs-photos">
                    {o.photoIds.map((pid) => (
                      <JournalPhoto
                        key={pid}
                        photoId={pid}
                        photoVersion={photoVersion}
                        onClick={() => onZoomPhoto(pid, `${plantName} · ${o.date}`)}
                      />
                    ))}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
