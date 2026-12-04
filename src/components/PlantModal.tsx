import { useMemo, useState } from 'preact/hooks';
import {
  CATEGORY_LABELS_RU,
  getSpeciesById,
  searchSpecies,
  speciesToPlantDefaults,
  type BotanicalSpecies
} from '../core/botany.js';
import { compressImageFile, saveLocalPhoto } from '../core/photos.js';
import { nextPlantIndex } from '../core/state.js';
import { MON_SHORT, genId } from '../core/ui-helpers.js';
import type { GardenState, Plant, PlantPhotos } from '../core/types.js';

interface PlantModalProps {
  garden: GardenState;
  botanicalDb: readonly BotanicalSpecies[];
  editingPlant: Plant | null;
  onSave: (plant: Plant, photoIndexPatch: GardenState['photoIndex'], isNew: boolean) => Promise<void>;
  onDelete: (plantId: string) => Promise<void>;
  onClose: () => void;
}

export function PlantModal({
  garden,
  botanicalDb,
  editingPlant,
  onSave,
  onDelete,
  onClose
}: PlantModalProps) {
  const isNew = !editingPlant;
  const [speciesId, setSpeciesId] = useState<string | null>(editingPlant?.speciesId ?? null);
  const [speciesQuery, setSpeciesQuery] = useState('');
  const [ru, setRu] = useState(editingPlant?.ru ?? '');
  const [en, setEn] = useState(editingPlant?.en ?? '');
  const [lat, setLat] = useState(editingPlant?.lat ?? '');
  const [cont, setCont] = useState(editingPlant?.cont ?? '');
  const [sun, setSun] = useState<number>(editingPlant?.sun ?? 2);
  const [water, setWater] = useState<number>(editingPlant?.water ?? 2);
  const [ivSum, setIvSum] = useState(editingPlant?.iv[0] ?? 3);
  const [ivWin, setIvWin] = useState(editingPlant?.iv[1] ?? 7);
  const [mist, setMist] = useState(editingPlant?.mist ?? false);
  const [bloom, setBloom] = useState<number[]>(editingPlant?.bloom ?? []);
  const [feed, setFeed] = useState<number[]>(editingPlant?.feed ?? []);
  const [originT, setOriginT] = useState(editingPlant?.origin.t ?? '');
  const [originCountries, setOriginCountries] = useState<unknown[] | undefined>(() =>
    editingPlant?.origin.c ? [...editingPlant.origin.c] : undefined
  );
  const [light, setLight] = useState(editingPlant?.light ?? '');
  const [wat, setWat] = useState(editingPlant?.wat ?? '');
  const [west, setWest] = useState(editingPlant?.west ?? '');
  const [indoor, setIndoor] = useState(editingPlant?.indoor ?? '');
  const [fert, setFert] = useState(editingPlant?.fert ?? '');
  const [blm, setBlm] = useState(editingPlant?.blm ?? '');
  const [pendingFiles, setPendingFiles] = useState<Partial<Record<keyof PlantPhotos, File>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const linkedSpecies = useMemo(
    () => (speciesId ? getSpeciesById(botanicalDb, speciesId) : null),
    [botanicalDb, speciesId]
  );

  const speciesMatches = useMemo(
    () => (speciesQuery.trim() ? searchSpecies(botanicalDb, speciesQuery, 8) : []),
    [botanicalDb, speciesQuery]
  );

  const applySpecies = (sp: BotanicalSpecies) => {
    const defaults = speciesToPlantDefaults(sp, garden.settings.lat);
    setSpeciesId(defaults.speciesId);
    setRu(defaults.ru);
    setEn(defaults.en);
    setLat(defaults.lat);
    setCont(defaults.cont);
    setSun(defaults.sun);
    setWater(defaults.water);
    setMist(defaults.mist);
    setIvSum(defaults.iv[0]);
    setIvWin(defaults.iv[1]);
    setBloom(defaults.bloom);
    setFeed(defaults.feed);
    setOriginT(defaults.origin.t ?? '');
    setOriginCountries(defaults.origin.c ? [...defaults.origin.c] : undefined);
    setLight(defaults.light);
    setWat(defaults.wat);
    setFert(defaults.fert);
    setBlm(defaults.blm);
    setSpeciesQuery('');
  };

  const toggleMonth = (list: number[], setList: (next: number[]) => void, m: number) => {
    if (list.includes(m)) {
      setList(list.filter((x) => x !== m));
    } else {
      setList([...list, m].sort((a, b) => a - b));
    }
  };

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    if (!ru.trim()) {
      setError('Укажите название растения.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const nowIso = new Date().toISOString();
      const id = editingPlant?.id ?? genId('plant');
      const photos: PlantPhotos = editingPlant
        ? { ...editingPlant.photos }
        : { own: null, ref: null, flw: null };
      const photoIndexPatch: GardenState['photoIndex'] = {};

      for (const kind of ['own', 'ref', 'flw'] as const) {
        const file = pendingFiles[kind];
        if (!file) continue;
        const photoId = `${kind}_${id}`;
        const compressed = await compressImageFile(file, 1280, 0.82);
        const saved = await saveLocalPhoto(photoId, compressed, `${photoId}.jpg`);
        photos[kind] = photoId;
        photoIndexPatch[photoId] = {
          driveFileId: null,
          md5: null,
          mimeType: 'image/jpeg',
          updatedAt: saved.updatedAt,
          deleted: false
        };
      }

      const nextPlant: Plant = {
        id,
        idx: editingPlant?.idx ?? nextPlantIndex(garden),
        order: editingPlant?.order ?? garden.plants.length,
        ...(speciesId ? { speciesId } : {}),
        ru: ru.trim(),
        en: en.trim(),
        lat: lat.trim(),
        sun,
        water,
        mist,
        iv: [Math.max(0.5, Number(ivSum) || 3), Math.max(0.5, Number(ivWin) || 7)],
        feed,
        bloom,
        rare: editingPlant?.rare ?? '',
        flwNote: editingPlant?.flwNote ?? '',
        noRef: editingPlant?.noRef ?? false,
        light: light.trim(),
        wat: wat.trim(),
        fert: fert.trim(),
        blm: blm.trim(),
        west: west.trim(),
        indoor: indoor.trim(),
        origin: {
          ...(editingPlant?.origin ?? {}),
          t: originT.trim(),
          ...(originCountries ? { c: originCountries } : {})
        },
        nativePath: editingPlant?.nativePath ?? '',
        cont,
        flowerColors: editingPlant?.flowerColors ?? [],
        fertPlan: editingPlant?.fertPlan ?? null,
        primaryPhotoKind: editingPlant?.primaryPhotoKind ?? 'own',
        photos,
        deleted: false,
        updatedAt: nowIso
      };

      await onSave(nextPlant, photoIndexPatch, isNew);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingPlant) return;
    if (!window.confirm(`Удалить «${editingPlant.ru}» из сада?`)) return;
    setSaving(true);
    try {
      await onDelete(editingPlant.id);
      onClose();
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
        aria-label={isNew ? 'Добавить растение' : 'Редактировать растение'}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="modal-head">
          <h3>{isNew ? 'Добавить растение' : `Редактировать: ${editingPlant.ru}`}</h3>
          <button type="button" class="btn sm" onClick={onClose}>
            Закрыть
          </button>
        </div>

        <form class="stack" onSubmit={handleSubmit}>
          {botanicalDb.length > 0 ? (
            <div class="subcard stack species-search-wrap">
              <label class="field">
                <span>Заполнить из ботанического каталога ({botanicalDb.length} видов)</span>
                <input
                  type="text"
                  value={speciesQuery}
                  placeholder="Поиск по каталогу (RU / EN / латынь), например: Монстера, Лимон, Dicksonia..."
                  onInput={(e) => setSpeciesQuery((e.currentTarget as HTMLInputElement).value)}
                />
              </label>

              {speciesMatches.length > 0 ? (
                <div class="species-dropdown" role="listbox" aria-label="Совпадения в каталоге">
                  {speciesMatches.map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      class="species-option"
                      role="option"
                      onClick={() => applySpecies(sp)}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'center' }}>
                        <strong>{sp.ru}</strong>
                        <span class="pill">{CATEGORY_LABELS_RU[sp.category]}</span>
                      </div>
                      <div class="muted" style={{ fontSize: '12px' }}>
                        <em>{sp.scientificName}</em>
                        {sp.en ? ` · ${sp.en}` : ''}
                      </div>
                    </button>
                  ))}
                </div>
              ) : null}

              {linkedSpecies ? (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', fontSize: '12.5px' }}>
                  <span class="muted">
                    Справочник: <strong style={{ color: 'var(--ink)' }}>{linkedSpecies.scientificName}</strong> ·{' '}
                    {linkedSpecies.family}
                  </span>
                  <button
                    type="button"
                    class="btn sm"
                    onClick={() => setSpeciesId(null)}
                  >
                    Отвязать
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          <div class="form-grid two">
            <label class="field">
              <span>Название (RU) *</span>
              <input
                type="text"
                required
                value={ru}
                placeholder="Например: Монстера"
                onInput={(e) => setRu((e.currentTarget as HTMLInputElement).value)}
              />
            </label>
            <label class="field">
              <span>English name</span>
              <input
                type="text"
                value={en}
                placeholder="Swiss cheese plant"
                onInput={(e) => setEn((e.currentTarget as HTMLInputElement).value)}
              />
            </label>
          </div>

          <div class="form-grid two">
            <label class="field">
              <span>Латинское название</span>
              <input
                type="text"
                value={lat}
                placeholder="Monstera deliciosa"
                onInput={(e) => setLat((e.currentTarget as HTMLInputElement).value)}
              />
            </label>
            <label class="field">
              <span>Континент происхождения</span>
              <select
                value={cont}
                onChange={(e) => setCont((e.currentTarget as HTMLSelectElement).value)}
              >
                <option value="">Не указан</option>
                <option value="AS">Азия</option>
                <option value="AF">Африка</option>
                <option value="EU">Европа</option>
                <option value="NA">Северная и Центральная Америка</option>
                <option value="SA">Южная Америка</option>
                <option value="OC">Австралия и Океания</option>
              </select>
            </label>
          </div>

          <div class="form-grid two">
            <label class="field">
              <span>Свет (0–3)</span>
              <select
                value={sun}
                onChange={(e) => setSun(Number((e.currentTarget as HTMLSelectElement).value) as 0 | 1 | 2 | 3)}
              >
                <option value={3}>3 — Прямое солнце</option>
                <option value={2}>2 — Полутень / мягкое солнце</option>
                <option value={1}>1 — Рассеянный свет</option>
                <option value={0}>0 — Тень</option>
              </select>
            </label>
            <label class="field">
              <span>Полив (1–3)</span>
              <select
                value={water}
                onChange={(e) => setWater(Number((e.currentTarget as HTMLSelectElement).value) as 1 | 2 | 3)}
              >
                <option value={3}>3 — Обильно</option>
                <option value={2}>2 — Умеренно</option>
                <option value={1}>1 — Мало</option>
              </select>
            </label>
          </div>

          <div class="form-grid two">
            <label class="field">
              <span>Интервал летом (дней)</span>
              <input
                type="number"
                min="0.5"
                max="60"
                step="0.5"
                value={ivSum}
                onInput={(e) => setIvSum(Number((e.currentTarget as HTMLInputElement).value))}
              />
            </label>
            <label class="field">
              <span>Интервал зимой (дней)</span>
              <input
                type="number"
                min="0.5"
                max="60"
                step="0.5"
                value={ivWin}
                onInput={(e) => setIvWin(Number((e.currentTarget as HTMLInputElement).value))}
              />
            </label>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
            <input
              type="checkbox"
              checked={mist}
              onChange={(e) => setMist((e.currentTarget as HTMLInputElement).checked)}
            />
            Опрыскивание вместо обычного полива
          </label>

          <div class="field">
            <span>Месяцы цветения</span>
            <div class="month-grid">
              {MON_SHORT.map((lbl, idx) => {
                const m = idx + 1;
                const on = bloom.includes(m);
                return (
                  <button
                    key={m}
                    type="button"
                    class={`chip ${on ? 'active' : ''}`}
                    onClick={() => toggleMonth(bloom, setBloom, m)}
                  >
                    {lbl}
                  </button>
                );
              })}
            </div>
          </div>

          <div class="field">
            <span>Месяцы подкормки</span>
            <div class="month-grid">
              {MON_SHORT.map((lbl, idx) => {
                const m = idx + 1;
                const on = feed.includes(m);
                return (
                  <button
                    key={m}
                    type="button"
                    class={`chip ${on ? 'active' : ''}`}
                    onClick={() => toggleMonth(feed, setFeed, m)}
                  >
                    {lbl}
                  </button>
                );
              })}
            </div>
          </div>

          <label class="field">
            <span>Родина (описание)</span>
            <input
              type="text"
              value={originT}
              placeholder="Южная Мексика и Центральная Америка"
              onInput={(e) => setOriginT((e.currentTarget as HTMLInputElement).value)}
            />
          </label>

          <div class="form-grid two">
            <label class="field">
              <span>Место на балконе</span>
              <input
                type="text"
                value={west}
                onInput={(e) => setWest((e.currentTarget as HTMLInputElement).value)}
              />
            </label>
            <label class="field">
              <span>В квартире</span>
              <input
                type="text"
                value={indoor}
                onInput={(e) => setIndoor((e.currentTarget as HTMLInputElement).value)}
              />
            </label>
          </div>

          <div class="form-grid two">
            <label class="field">
              <span>Освещение (заметка)</span>
              <textarea
                rows={2}
                value={light}
                onInput={(e) => setLight((e.currentTarget as HTMLTextAreaElement).value)}
              />
            </label>
            <label class="field">
              <span>Полив (заметка)</span>
              <textarea
                rows={2}
                value={wat}
                onInput={(e) => setWat((e.currentTarget as HTMLTextAreaElement).value)}
              />
            </label>
          </div>

          <div class="form-grid two">
            <label class="field">
              <span>Подкормка (заметка)</span>
              <input
                type="text"
                value={fert}
                onInput={(e) => setFert((e.currentTarget as HTMLInputElement).value)}
              />
            </label>
            <label class="field">
              <span>Цветение (заметка)</span>
              <input
                type="text"
                value={blm}
                onInput={(e) => setBlm((e.currentTarget as HTMLInputElement).value)}
              />
            </label>
          </div>

          <div class="subcard stack">
            <div style={{ fontSize: '13px', fontWeight: 600 }}>Фотографии (сжимаются локально)</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {(
                [
                  ['own', 'Наше фото'],
                  ['ref', 'Эталон'],
                  ['flw', 'Цветок']
                ] as const
              ).map(([kind, label]) => (
                <label key={kind} class="btn sm">
                  {pendingFiles[kind] ? `${label}: выбрано` : label}
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => {
                      const f = (e.currentTarget as HTMLInputElement).files?.[0];
                      if (f) {
                        setPendingFiles((prev) => ({ ...prev, [kind]: f }));
                      }
                    }}
                  />
                </label>
              ))}
            </div>
          </div>

          {error ? (
            <div style={{ color: 'var(--alert)', fontSize: '13px' }}>{error}</div>
          ) : null}

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '8px'
            }}
          >
            {!isNew ? (
              <button
                type="button"
                class="btn danger"
                disabled={saving}
                onClick={handleDelete}
              >
                Удалить
              </button>
            ) : (
              <span />
            )}
            <div style={{ display: 'flex', gap: '8px' }}>
              <button type="button" class="btn" disabled={saving} onClick={onClose}>
                Отмена
              </button>
              <button type="submit" class="btn primary" disabled={saving}>
                {saving ? 'Сохранение…' : 'Сохранить'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
