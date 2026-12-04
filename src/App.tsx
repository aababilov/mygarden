import { useEffect, useRef, useState } from 'preact/hooks';
import { loadState, saveState } from './core/idb.js';
import { getActiveObservations, getActivePlants } from './core/state.js';
import { buildBackupZip, importBackupZip } from './core/backup.js';
import type { GardenState } from './core/types.js';

export function App() {
  const [garden, setGarden] = useState<GardenState | null>(null);
  const [status, setStatus] = useState<string>('Загрузка локальной базы IndexedDB…');
  const [isError, setIsError] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    loadState()
      .then((loaded) => {
        if (!active) return;
        setGarden(loaded);
        setStatus('Фаза 1: ядро TypeScript + Preact + IndexedDB готово к проверке.');
        setIsError(false);
      })
      .catch((err) => {
        if (!active) return;
        const msg = err instanceof Error ? err.message : String(err);
        setStatus(`Ошибка загрузки IndexedDB: ${msg}`);
        setIsError(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleRestoreZip = async (ev: Event) => {
    const input = ev.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !garden) return;

    setBusy(true);
    setIsError(false);
    try {
      const res = await importBackupZip(garden, file, {
        replace: false,
        onProgress: (msg) => setStatus(msg)
      });
      await saveState(res.state);
      setGarden(res.state);
      setStatus(
        `Восстановлено из ZIP: ${res.plantsCount} растений, ${res.observationsCount} наблюдений, ${res.photosImported} фото.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatus(`Ошибка восстановления ZIP: ${msg}`);
      setIsError(true);
    } finally {
      setBusy(false);
    }
  };

  const handleExportZip = async () => {
    if (!garden) return;
    setBusy(true);
    setIsError(false);
    try {
      const res = await buildBackupZip(garden, (msg) => setStatus(msg));
      const url = URL.createObjectURL(res.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setStatus(`Архив ${res.filename} собран (${res.photoCount} фото).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatus(`Ошибка сборки ZIP: ${msg}`);
      setIsError(true);
    } finally {
      setBusy(false);
    }
  };

  const plants = garden ? getActivePlants(garden) : [];
  const observations = garden ? getActiveObservations(garden) : [];

  return (
    <div class="boot-wrap">
      <div class="boot-card">
        <div class="boot-head">
          <img class="boot-logo" src="./icons/icon.svg" alt="" width={40} height={40} />
          <div>
            <h1 class="boot-title">{garden?.settings.title || 'Мой Сад'}</h1>
            <p class="boot-muted">
              MyGarden v2 (ветка v2-preact) · Фаза 1: Preact + Vite + TypeScript
            </p>
          </div>
        </div>

        <div class="boot-stats">
          <div class="boot-stat">
            <b>{plants.length}</b>
            <span>Растений в базе</span>
          </div>
          <div class="boot-stat">
            <b>{observations.length}</b>
            <span>Наблюдений</span>
          </div>
          <div class="boot-stat">
            <b>v{garden?.schemaVersion ?? 1}</b>
            <span>Версия схемы</span>
          </div>
        </div>

        <p class={`boot-status ${isError ? 'error' : ''}`}>{status}</p>

        <div class="boot-actions">
          <button
            type="button"
            class="boot-btn primary"
            disabled={busy || !garden}
            onClick={() => fileInputRef.current?.click()}
          >
            Восстановить из ZIP
          </button>
          <button
            type="button"
            class="boot-btn"
            disabled={busy || !garden}
            onClick={handleExportZip}
          >
            Скачать ZIP-бэкап
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".zip,application/zip"
          hidden
          onChange={handleRestoreZip}
        />
      </div>
    </div>
  );
}
