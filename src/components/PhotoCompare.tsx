import { useEffect, useState } from 'preact/hooks';
import type { PlantPhotoPoint } from '../core/development.js';
import { formatDateRu } from '../core/ui-helpers.js';
import { usePhotoUrl } from '../hooks/usePhotoUrl.js';

interface PhotoCompareProps {
  photos: readonly PlantPhotoPoint[];
  defaultBeforeId: string | null;
  defaultAfterId: string | null;
  photoVersion: number;
  onZoomPhoto: (photoId: string, caption: string) => void;
}

function CompareImg({
  photoId,
  photoVersion,
  alt,
  className
}: {
  photoId: string;
  photoVersion: number;
  alt: string;
  className?: string;
}) {
  const url = usePhotoUrl(photoId, photoVersion);
  if (!url) {
    return <div class={`compare-placeholder ${className ?? ''}`}>Фото загружается…</div>;
  }
  return <img src={url} alt={alt} class={className} loading="lazy" />;
}

export function PhotoCompare({
  photos,
  defaultBeforeId,
  defaultAfterId,
  photoVersion,
  onZoomPhoto
}: PhotoCompareProps) {
  const [mode, setMode] = useState<'side' | 'slider'>('side');
  const [beforeId, setBeforeId] = useState<string>(defaultBeforeId ?? photos[0]?.photoId ?? '');
  const [afterId, setAfterId] = useState<string>(
    defaultAfterId ?? photos[photos.length - 1]?.photoId ?? ''
  );
  const [splitPct, setSplitPct] = useState(50);

  useEffect(() => {
    setBeforeId(defaultBeforeId ?? photos[0]?.photoId ?? '');
    setAfterId(defaultAfterId ?? photos[photos.length - 1]?.photoId ?? '');
  }, [defaultBeforeId, defaultAfterId, photos]);

  if (photos.length < 2) return null;

  const before = photos.find((p) => p.photoId === beforeId) ?? photos[0];
  const after = photos.find((p) => p.photoId === afterId) ?? photos[photos.length - 1];
  if (!before || !after) return null;

  const shortDate = (p: PlantPhotoPoint) => (p.date ? formatDateRu(p.date) : 'Базовое');

  return (
    <section class="card">
      <div class="today-head">
        <h3>Сравнение «Было → Стало»</h3>
        <div class="chips-row">
          <button
            type="button"
            class={`chip ${mode === 'side' ? 'active' : ''}`}
            onClick={() => setMode('side')}
          >
            Рядом
          </button>
          <button
            type="button"
            class={`chip ${mode === 'slider' ? 'active' : ''}`}
            onClick={() => setMode('slider')}
          >
            Слайдер
          </button>
        </div>
      </div>

      <div class="form-grid two">
        <label class="field">
          <span>Было</span>
          <select
            value={before.photoId}
            onChange={(e) => setBeforeId((e.currentTarget as HTMLSelectElement).value)}
          >
            {photos.map((p) => (
              <option key={p.photoId} value={p.photoId}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label class="field">
          <span>Стало</span>
          <select
            value={after.photoId}
            onChange={(e) => setAfterId((e.currentTarget as HTMLSelectElement).value)}
          >
            {photos.map((p) => (
              <option key={p.photoId} value={p.photoId}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {mode === 'side' ? (
        <div class="compare-grid">
          <button
            type="button"
            class="compare-tile"
            onClick={() => onZoomPhoto(before.photoId, `Было · ${before.label}`)}
          >
            <CompareImg
              photoId={before.photoId}
              photoVersion={photoVersion}
              alt={`Было: ${before.label}`}
            />
            <span class="pill">Было · {shortDate(before)}</span>
          </button>
          <button
            type="button"
            class="compare-tile"
            onClick={() => onZoomPhoto(after.photoId, `Стало · ${after.label}`)}
          >
            <CompareImg
              photoId={after.photoId}
              photoVersion={photoVersion}
              alt={`Стало: ${after.label}`}
            />
            <span class="pill leaf">Стало · {shortDate(after)}</span>
          </button>
        </div>
      ) : (
        <div class="stack" style={{ gap: '8px' }}>
          <div class="compare-stage">
            <CompareImg
              photoId={after.photoId}
              photoVersion={photoVersion}
              alt={`Стало: ${after.label}`}
              className="compare-img"
            />
            <div
              class="compare-overlay"
              style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
            >
              <CompareImg
                photoId={before.photoId}
                photoVersion={photoVersion}
                alt={`Было: ${before.label}`}
                className="compare-img"
              />
            </div>
            <div class="compare-divider" style={{ left: `${splitPct}%` }} />
            <span class="compare-badge left">Было · {shortDate(before)}</span>
            <span class="compare-badge right">Стало · {shortDate(after)}</span>
          </div>
          <input
            type="range"
            class="compare-range"
            min={0}
            max={100}
            value={splitPct}
            aria-label="Позиция сравнения фото"
            onInput={(e) => setSplitPct(Number((e.currentTarget as HTMLInputElement).value))}
          />
        </div>
      )}
    </section>
  );
}
