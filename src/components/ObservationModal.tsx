import { useEffect, useState } from 'preact/hooks';
import { compressImageFile, saveLocalPhoto } from '../core/photos.js';
import { genId } from '../core/ui-helpers.js';
import type { GardenState, HealthStatus, Observation, Plant } from '../core/types.js';

const TAG_OPTIONS = ['цветение', 'рост', 'проблема', 'пересадка', 'обрезка'] as const;

const SYMPTOM_OPTIONS = [
  'желтеют листья',
  'сухие кончики',
  'белый налёт',
  'липкие капли',
  'вянет',
  'ожог солнцем',
  'новые побеги',
  'бутоны'
] as const;

interface PendingPhoto {
  file: File;
  previewUrl: string;
}

interface ObservationModalProps {
  plants: readonly Plant[];
  defaultPlantId: string | null;
  todayStr: string;
  onSave: (
    obs: Observation,
    photoIndexPatch: GardenState['photoIndex'],
    setAsMainPhotoId: string | null
  ) => Promise<void>;
  onClose: () => void;
}

export function ObservationModal({
  plants,
  defaultPlantId,
  todayStr,
  onSave,
  onClose
}: ObservationModalProps) {
  const initialPlantId = defaultPlantId || plants[0]?.id || '';
  const [plantId, setPlantId] = useState(initialPlantId);
  const [date, setDate] = useState(todayStr);
  const [tags, setTags] = useState<string[]>([]);
  const [healthStatus, setHealthStatus] = useState<HealthStatus | ''>('');
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [setMain, setSetMain] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    return () => {
      for (const p of photos) {
        URL.revokeObjectURL(p.previewUrl);
      }
    };
  }, [photos]);

  const toggleItem = (list: string[], setList: (next: string[]) => void, val: string) => {
    if (list.includes(val)) {
      setList(list.filter((x) => x !== val));
    } else {
      setList([...list, val]);
    }
  };

  const addFiles = (fileList: FileList | null) => {
    if (!fileList) return;
    const next: PendingPhoto[] = [];
    for (const file of Array.from(fileList)) {
      if (!file.type.startsWith('image/')) continue;
      next.push({ file, previewUrl: URL.createObjectURL(file) });
    }
    if (next.length) {
      setPhotos((prev) => [...prev, ...next]);
    }
  };

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    if (!plantId) {
      setError('Сначала добавьте хотя бы одно растение.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const nowIso = new Date().toISOString();
      const obsId = genId('obs');
      const photoIds: string[] = [];
      const photoIndexPatch: GardenState['photoIndex'] = {};

      for (let i = 0; i < photos.length; i++) {
        const item = photos[i];
        if (!item) continue;
        const pid = `${obsId}_${i + 1}`;
        const compressed = await compressImageFile(item.file, 1280, 0.82);
        const saved = await saveLocalPhoto(pid, compressed, `${pid}.jpg`);
        photoIds.push(pid);
        photoIndexPatch[pid] = {
          driveFileId: null,
          md5: null,
          mimeType: 'image/jpeg',
          updatedAt: saved.updatedAt,
          deleted: false
        };
      }

      let mainPhotoId: string | null = null;
      if (setMain && photos[0]) {
        mainPhotoId = `own_${plantId}`;
        const compressed = await compressImageFile(photos[0].file, 1280, 0.82);
        const savedMain = await saveLocalPhoto(mainPhotoId, compressed, `${mainPhotoId}.jpg`);
        photoIndexPatch[mainPhotoId] = {
          driveFileId: null,
          md5: null,
          mimeType: 'image/jpeg',
          updatedAt: savedMain.updatedAt,
          deleted: false
        };
      }

      const obs: Observation = {
        id: obsId,
        plantId,
        date,
        text: text.trim(),
        tags,
        photoIds,
        ...(healthStatus ? { healthStatus } : {}),
        ...(symptoms.length ? { symptoms } : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
        deleted: false
      };

      await onSave(obs, photoIndexPatch, mainPhotoId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div
        class="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Новое наблюдение"
        onClick={(e) => e.stopPropagation()}
      >
        <div class="modal-head">
          <h3>Новое наблюдение</h3>
          <button type="button" class="btn sm" onClick={onClose}>
            Закрыть
          </button>
        </div>

        <form class="stack" onSubmit={handleSubmit}>
          <div class="form-grid two">
            <label class="field">
              <span>Растение</span>
              <select
                value={plantId}
                required
                onChange={(e) => setPlantId((e.currentTarget as HTMLSelectElement).value)}
              >
                {plants.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.ru}
                  </option>
                ))}
              </select>
            </label>
            <label class="field">
              <span>Дата</span>
              <input
                type="date"
                required
                value={date}
                onInput={(e) => setDate((e.currentTarget as HTMLInputElement).value)}
              />
            </label>
          </div>

          <div class="field">
            <span>Теги</span>
            <div class="month-grid">
              {TAG_OPTIONS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  class={`chip ${tags.includes(tag) ? 'obs-active' : ''}`}
                  onClick={() => toggleItem(tags, setTags, tag)}
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>

          <label class="field">
            <span>Состояние (необязательно)</span>
            <select
              value={healthStatus}
              onChange={(e) =>
                setHealthStatus((e.currentTarget as HTMLSelectElement).value as HealthStatus | '')
              }
            >
              <option value="">Не указано</option>
              <option value="thriving">Отлично (thriving)</option>
              <option value="stable">Стабильно (stable)</option>
              <option value="recovering">Восстанавливается (recovering)</option>
              <option value="stressed">Стресс (stressed)</option>
              <option value="critical">Критическое (critical)</option>
            </select>
          </label>

          <div class="field">
            <span>Симптомы / признаки</span>
            <div class="month-grid">
              {SYMPTOM_OPTIONS.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  class={`chip ${symptoms.includes(sym) ? 'obs-active' : ''}`}
                  onClick={() => toggleItem(symptoms, setSymptoms, sym)}
                >
                  {sym}
                </button>
              ))}
            </div>
          </div>

          <label class="field">
            <span>Заметка</span>
            <textarea
              rows={3}
              value={text}
              placeholder="Что заметили: новые бутоны, состояние листьев, пересадка…"
              onInput={(e) => setText((e.currentTarget as HTMLTextAreaElement).value)}
            />
          </label>

          <div class="subcard stack">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              <label class="btn sm">
                Камера
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  hidden
                  onChange={(e) => addFiles((e.currentTarget as HTMLInputElement).files)}
                />
              </label>
              <label class="btn sm">
                Из галереи
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  onChange={(e) => addFiles((e.currentTarget as HTMLInputElement).files)}
                />
              </label>
            </div>
            {photos.length > 0 ? (
              <div class="obs-photos">
                {photos.map((p, idx) => (
                  <div key={p.previewUrl} class="obs-photo-btn">
                    <img
                      src={p.previewUrl}
                      alt={`Превью ${idx + 1}`}
                      onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                      title="Нажмите, чтобы убрать"
                    />
                  </div>
                ))}
              </div>
            ) : null}
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px' }}>
              <input
                type="checkbox"
                checked={setMain}
                onChange={(e) => setSetMain((e.currentTarget as HTMLInputElement).checked)}
              />
              Также обновить «наше фото» растения
            </label>
          </div>

          {error ? (
            <div style={{ color: 'var(--alert)', fontSize: '13px' }}>{error}</div>
          ) : null}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <button type="button" class="btn" disabled={saving} onClick={onClose}>
              Отмена
            </button>
            <button type="submit" class="btn primary" disabled={saving}>
              {saving ? 'Сохранение…' : 'Сохранить'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
