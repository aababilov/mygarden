import { useEffect, useState } from 'preact/hooks';
import {
  HEALTH_STATUS_LABELS_RU,
  OBSERVATION_TAGS,
  SYMPTOM_OPTIONS,
  isProblemObservation
} from '../core/development.js';
import { compressImageFile, saveLocalPhoto } from '../core/photos.js';
import { formatDateRu, genId } from '../core/ui-helpers.js';
import type { GardenState, HealthStatus, Observation, Plant } from '../core/types.js';
import { usePhotoUrl } from '../hooks/usePhotoUrl.js';

interface PendingPhoto {
  file: File;
  previewUrl: string;
}

interface ObservationModalProps {
  plants: readonly Plant[];
  allObservations: readonly Observation[];
  defaultPlantId: string | null;
  defaultLinkedObsId?: string | null;
  editingObs?: Observation | null;
  todayStr: string;
  onSave: (
    obs: Observation,
    photoIndexPatch: GardenState['photoIndex'],
    setAsMainPhotoId: string | null
  ) => Promise<void>;
  onClose: () => void;
}

function ExistingPhotoThumb({
  photoId,
  onRemove
}: {
  photoId: string;
  onRemove: () => void;
}) {
  const url = usePhotoUrl(photoId, 0);
  if (!url) return null;
  return (
    <div class="obs-photo-btn">
      <img
        src={url}
        alt="Прикреплённое фото"
        onClick={onRemove}
        title="Нажмите, чтобы убрать"
      />
    </div>
  );
}

export function ObservationModal({
  plants,
  allObservations,
  defaultPlantId,
  defaultLinkedObsId = null,
  editingObs = null,
  todayStr,
  onSave,
  onClose
}: ObservationModalProps) {
  const initialPlantId = editingObs?.plantId || defaultPlantId || plants[0]?.id || '';
  const [plantId, setPlantId] = useState(initialPlantId);
  const [date, setDate] = useState(editingObs?.date ?? todayStr);
  const [tags, setTags] = useState<string[]>(() => editingObs?.tags.slice() ?? []);
  const [healthStatus, setHealthStatus] = useState<HealthStatus | ''>(
    editingObs?.healthStatus ?? ''
  );
  const [symptoms, setSymptoms] = useState<string[]>(() => editingObs?.symptoms?.slice() ?? []);
  const [linkedObservationId, setLinkedObservationId] = useState<string>(
    editingObs?.linkedObservationId ?? defaultLinkedObsId ?? ''
  );
  const [text, setText] = useState(editingObs?.text ?? '');
  const [existingPhotoIds, setExistingPhotoIds] = useState<string[]>(
    () => editingObs?.photoIds.slice() ?? []
  );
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

  const symptomChoices: string[] = [
    ...SYMPTOM_OPTIONS,
    ...symptoms.filter((s) => !(SYMPTOM_OPTIONS as readonly string[]).includes(s))
  ];

  const problemCandidates = allObservations
    .filter(
      (o) =>
        !o.deleted &&
        o.plantId === plantId &&
        o.id !== editingObs?.id &&
        (isProblemObservation(o) || o.id === linkedObservationId)
    )
    .slice()
    .sort((a, b) => (a.date !== b.date ? (a.date > b.date ? -1 : 1) : 0));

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

  const handlePlantChange = (nextPid: string) => {
    setPlantId(nextPid);
    if (linkedObservationId) {
      const stillValid = allObservations.some(
        (o) => !o.deleted && o.id === linkedObservationId && o.plantId === nextPid
      );
      if (!stillValid) setLinkedObservationId('');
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
      const obsId = editingObs?.id ?? genId('obs');
      const photoIds: string[] = existingPhotoIds.slice();
      const photoIndexPatch: GardenState['photoIndex'] = {};

      let maxSuffix = 0;
      for (const pid of existingPhotoIds) {
        const tail = Number(pid.split('_').pop());
        if (Number.isInteger(tail) && tail > maxSuffix) maxSuffix = tail;
      }

      for (let i = 0; i < photos.length; i++) {
        const item = photos[i];
        if (!item) continue;
        const pid = `${obsId}_${maxSuffix + i + 1}`;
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
        ...(linkedObservationId ? { linkedObservationId } : {}),
        createdAt: editingObs?.createdAt ?? nowIso,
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
        aria-label={editingObs ? 'Редактировать наблюдение' : 'Новое наблюдение'}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="modal-head">
          <h3>{editingObs ? 'Редактировать наблюдение' : 'Новое наблюдение'}</h3>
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
                onChange={(e) => handlePlantChange((e.currentTarget as HTMLSelectElement).value)}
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
              {OBSERVATION_TAGS.map((tag) => (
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

          <div class="form-grid two">
            <label class="field">
              <span>Состояние (необязательно)</span>
              <select
                value={healthStatus}
                onChange={(e) =>
                  setHealthStatus((e.currentTarget as HTMLSelectElement).value as HealthStatus | '')
                }
              >
                <option value="">Не указано</option>
                {(Object.keys(HEALTH_STATUS_LABELS_RU) as HealthStatus[]).map((key) => (
                  <option key={key} value={key}>
                    {HEALTH_STATUS_LABELS_RU[key]}
                  </option>
                ))}
              </select>
            </label>

            {problemCandidates.length > 0 || linkedObservationId ? (
              <label class="field">
                <span>Связать с проблемой (необязательно)</span>
                <select
                  value={linkedObservationId}
                  onChange={(e) =>
                    setLinkedObservationId((e.currentTarget as HTMLSelectElement).value)
                  }
                >
                  <option value="">Не связывать</option>
                  {problemCandidates.map((cand) => {
                    const preview =
                      cand.text.trim().slice(0, 36) ||
                      cand.symptoms?.slice(0, 2).join(', ') ||
                      cand.tags.join(', ');
                    return (
                      <option key={cand.id} value={cand.id}>
                        {formatDateRu(cand.date)}
                        {preview ? ` · ${preview}` : ''}
                      </option>
                    );
                  })}
                </select>
              </label>
            ) : null}
          </div>

          <div class="field">
            <span>Симптомы / признаки</span>
            <div class="month-grid">
              {symptomChoices.map((sym) => (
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
            {existingPhotoIds.length > 0 || photos.length > 0 ? (
              <div class="obs-photos">
                {existingPhotoIds.map((pid) => (
                  <ExistingPhotoThumb
                    key={pid}
                    photoId={pid}
                    onRemove={() =>
                      setExistingPhotoIds((prev) => prev.filter((id) => id !== pid))
                    }
                  />
                ))}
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
            {photos.length > 0 ? (
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px' }}>
                <input
                  type="checkbox"
                  checked={setMain}
                  onChange={(e) => setSetMain((e.currentTarget as HTMLInputElement).checked)}
                />
                Также обновить «наше фото» растения
              </label>
            ) : null}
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
