import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { Lightbox } from './components/Lightbox.js';
import { ObservationModal } from './components/ObservationModal.js';
import { PlantModal } from './components/PlantModal.js';
import {
  buildBackupZip,
  importBackupZip,
  importGardenJson,
  importPhotoFiles
} from './core/backup.js';
import {
  clearAllData,
  loadMeta,
  loadState,
  requestPersistentStorage,
  saveMeta,
  saveState,
  type AppMeta
} from './core/idb.js';
import { clearAllPhotoUrls } from './core/photos.js';
import {
  createEmptyState,
  exportFullGardenJson,
  getActiveFertilizers,
  getActiveObservations,
  getActivePlants,
  normalizeState
} from './core/state.js';
import { todayInTz } from './core/ui-helpers.js';
import {
  loadBotanicalDb,
  matchPlantToSpecies,
  type BotanicalSpecies
} from './core/botany.js';
import { loadWeather, type WeatherSummary } from './core/weather.js';
import { loadWorldMap, type WorldMapData } from './core/world-map.js';
import {
  DEFAULT_GEMINI_MODEL,
  type AiConfig,
  type GardenSettings,
  type GardenState,
  type Observation,
  type Plant,
  type PlantPhotos
} from './core/types.js';
import { useTheme } from './hooks/useTheme.js';
import { GardenView } from './views/GardenView.js';
import { InsightsView, type InsightsSubTab } from './views/InsightsView.js';
import { JournalView } from './views/JournalView.js';
import { PlantDetailView, type DetailSubTab } from './views/PlantDetailView.js';
import { TodayView } from './views/TodayView.js';

type MainTab = 'today' | 'garden' | 'journal' | 'insights';

interface RouteState {
  tab: MainTab;
  plantId: string | null;
}

interface UndoSnapshot {
  message: string;
  watering: Record<string, string[]>;
  feeding: Record<string, string[]>;
}

function parseHash(): RouteState {
  const raw = (window.location.hash || '').replace(/^#/, '');
  if (raw.startsWith('plant/')) {
    const pid = decodeURIComponent(raw.slice(6));
    if (pid) return { tab: 'garden', plantId: pid };
  }
  if (raw === 'garden' || raw === 'journal' || raw === 'insights' || raw === 'today') {
    return { tab: raw, plantId: null };
  }
  return { tab: 'today', plantId: null };
}

function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function App() {
  const [garden, setGarden] = useState<GardenState | null>(null);
  const [meta, setMeta] = useState<AppMeta>({});
  const [route, setRoute] = useState<RouteState>(parseHash);
  const [selectedPlantId, setSelectedPlantId] = useState<string | null>(
    () => parseHash().plantId
  );
  const [detailSubTab, setDetailSubTab] = useState<DetailSubTab>('overview');
  const [insightsSubTab, setInsightsSubTab] = useState<InsightsSubTab>('bloom');
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 900px)').matches : false
  );
  const [weather, setWeather] = useState<WeatherSummary | null>(null);
  const [mapData, setMapData] = useState<WorldMapData | null>(null);
  const [botanicalDb, setBotanicalDb] = useState<BotanicalSpecies[]>([]);
  const [photoVersion, setPhotoVersion] = useState(0);
  const [theme, setTheme] = useTheme();

  const [plantModalOpen, setPlantModalOpen] = useState(false);
  const [editingPlant, setEditingPlant] = useState<Plant | null>(null);
  const [obsModalOpen, setObsModalOpen] = useState(false);
  const [editingObs, setEditingObs] = useState<Observation | null>(null);
  const [obsDefaultPlantId, setObsDefaultPlantId] = useState<string | null>(null);
  const [obsDefaultLinkedId, setObsDefaultLinkedId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ photoId: string; caption: string } | null>(null);

  const [ioProgress, setIoProgress] = useState('');
  const [ioBusy, setIoBusy] = useState(false);
  const [undoToast, setUndoToast] = useState<UndoSnapshot | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 900px)');
    const onChange = () => setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const onHash = () => {
      const next = parseHash();
      setRoute(next);
      if (next.plantId) setSelectedPlantId(next.plantId);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    let active = true;
    requestPersistentStorage();
    Promise.all([loadState(), loadMeta(), loadWorldMap(), loadBotanicalDb()]).then(
      ([loadedGarden, loadedMeta, loadedMap, loadedBotany]) => {
        if (!active) return;
        setGarden(loadedGarden);
        setMeta(loadedMeta);
        setMapData(loadedMap);
        setBotanicalDb(loadedBotany);
        const firstId = getActivePlants(loadedGarden)[0]?.id ?? null;
        setSelectedPlantId((prev) => prev || firstId);
      }
    );
    return () => {
      active = false;
    };
  }, []);

  const today = todayInTz(garden?.settings.timezone);

  useEffect(() => {
    if (!garden) return;
    loadWeather(garden.settings, today.str, (summary) => {
      setWeather(summary);
    });
  }, [garden?.settings.lat, garden?.settings.lon, garden?.settings.timezone, today.str]);

  useEffect(() => {
    if (garden?.settings.title) {
      document.title = garden.settings.title;
    }
  }, [garden?.settings.title]);

  const navigate = useCallback((tab: MainTab, plantId: string | null = null) => {
    const hash = tab === 'garden' && plantId ? `#plant/${encodeURIComponent(plantId)}` : `#${tab}`;
    if (window.location.hash !== hash) {
      window.location.hash = hash;
    } else {
      setRoute({ tab, plantId });
    }
    if (plantId) setSelectedPlantId(plantId);
  }, []);

  const persistGarden = useCallback(
    async (next: GardenState, { markDirty = true }: { markDirty?: boolean } = {}) => {
      const normalized = normalizeState(next);
      setGarden(normalized);
      await saveState(normalized);
      if (markDirty) {
        setMeta((prev) => {
          const updated: AppMeta = { ...prev, dirtySinceBackup: true };
          saveMeta(updated);
          return updated;
        });
      }
    },
    []
  );

  const showUndo = useCallback((snapshot: UndoSnapshot) => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
    }
    setUndoToast(snapshot);
    undoTimerRef.current = window.setTimeout(() => {
      setUndoToast(null);
      undoTimerRef.current = null;
    }, 8000);
  }, []);

  if (!garden) {
    return (
      <div class="boot-wrap">
        <div class="card muted">Загрузка сада…</div>
      </div>
    );
  }

  const plants = getActivePlants(garden);
  const fertilizers = getActiveFertilizers(garden);
  const observations = getActiveObservations(garden);
  const autoLinkableCount = plants.filter(
    (p) => !p.speciesId && matchPlantToSpecies(p, botanicalDb) !== null
  ).length;
  const aiConfig: AiConfig = {
    apiKey: meta.aiConfig?.apiKey ?? '',
    model: meta.aiConfig?.model?.trim() || DEFAULT_GEMINI_MODEL,
    enableSearchGrounding: Boolean(meta.aiConfig?.enableSearchGrounding)
  };

  const activeDetailPlant =
    plants.find((p) => p.id === (route.plantId || selectedPlantId)) ?? plants[0] ?? null;

  const markWateredIds = async (ids: string[]) => {
    if (!ids.length) return;
    const prevWatering = structuredClone(garden.watering);
    const prevFeeding = structuredClone(garden.feeding);
    const nextWatering = { ...garden.watering };

    for (const id of ids) {
      const list = [...(nextWatering[id] ?? [])];
      if (!list.includes(today.str)) {
        list.push(today.str);
        list.sort();
      }
      nextWatering[id] = list;
    }

    await persistGarden({ ...garden, watering: nextWatering });
    const label =
      ids.length === 1
        ? `${plants.find((p) => p.id === ids[0])?.ru ?? 'Растение'}: полив отмечен`
        : `Полив отмечен (${ids.length})`;
    showUndo({ message: label, watering: prevWatering, feeding: prevFeeding });
  };

  const markFedId = async (id: string) => {
    const prevWatering = structuredClone(garden.watering);
    const prevFeeding = structuredClone(garden.feeding);
    const nextFeeding = { ...garden.feeding };
    const list = [...(nextFeeding[id] ?? [])];
    if (!list.includes(today.str)) {
      list.push(today.str);
      list.sort();
    }
    nextFeeding[id] = list;

    await persistGarden({ ...garden, feeding: nextFeeding });
    showUndo({
      message: `${plants.find((p) => p.id === id)?.ru ?? 'Растение'}: подкормка отмечена`,
      watering: prevWatering,
      feeding: prevFeeding
    });
  };

  const handleUndo = async () => {
    if (!undoToast) return;
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    const snap = undoToast;
    setUndoToast(null);
    await persistGarden({
      ...garden,
      watering: snap.watering,
      feeding: snap.feeding
    });
  };

  const handleToggleHome = async (plantId: string) => {
    const cur = Boolean(garden.home[plantId]?.value);
    await persistGarden({
      ...garden,
      home: {
        ...garden.home,
        [plantId]: { value: !cur, updatedAt: new Date().toISOString() }
      }
    });
  };

  const handleSavePlant = async (
    plant: Plant,
    photoIndexPatch: GardenState['photoIndex'],
    isNew: boolean
  ) => {
    const nextPlants = isNew
      ? [...garden.plants, plant]
      : garden.plants.map((p) => (p.id === plant.id ? plant : p));
    await persistGarden({
      ...garden,
      plants: nextPlants,
      photoIndex: { ...garden.photoIndex, ...photoIndexPatch }
    });
    setPhotoVersion((v) => v + 1);
    setSelectedPlantId(plant.id);
    if (isNew) {
      navigate('garden', isDesktop ? null : plant.id);
    }
  };

  const handleLinkSpecies = async (plantId: string, species: BotanicalSpecies) => {
    const nowIso = new Date().toISOString();
    const nextPlants = garden.plants.map((p) =>
      p.id === plantId
        ? {
            ...p,
            speciesId: species.id,
            lat: p.lat || species.scientificName,
            en: p.en || species.en,
            cont: p.cont || species.origin.continent,
            origin: {
              ...p.origin,
              t: p.origin.t || species.origin.regionRu,
              c:
                p.origin.c && p.origin.c.length > 0
                  ? p.origin.c
                  : species.origin.countriesIso.slice()
            },
            updatedAt: nowIso
          }
        : p
    );
    await persistGarden({ ...garden, plants: nextPlants });
  };

  const handleAutoLinkAllSpecies = async (): Promise<number> => {
    if (botanicalDb.length === 0) return 0;
    const nowIso = new Date().toISOString();
    let linkedCount = 0;
    const nextPlants = garden.plants.map((p) => {
      if (p.deleted || p.speciesId) return p;
      const matched = matchPlantToSpecies(p, botanicalDb);
      if (!matched) return p;
      linkedCount++;
      return {
        ...p,
        speciesId: matched.id,
        cont: p.cont || matched.origin.continent,
        origin: {
          ...p.origin,
          c:
            p.origin.c && p.origin.c.length > 0
              ? p.origin.c
              : matched.origin.countriesIso.slice()
        },
        updatedAt: nowIso
      };
    });
    if (linkedCount > 0) {
      await persistGarden({ ...garden, plants: nextPlants });
    }
    return linkedCount;
  };

  const handleDeletePlant = async (plantId: string) => {
    const nowIso = new Date().toISOString();
    const nextPlants = garden.plants.map((p) =>
      p.id === plantId ? { ...p, deleted: true, updatedAt: nowIso } : p
    );
    await persistGarden({ ...garden, plants: nextPlants });
    if (route.plantId === plantId) {
      navigate('garden', null);
    }
  };

  const handleSaveObservation = async (
    obs: Observation,
    photoIndexPatch: GardenState['photoIndex'],
    setAsMainPhotoId: string | null
  ) => {
    const nextPlants = setAsMainPhotoId
      ? garden.plants.map((p) =>
          p.id === obs.plantId
            ? {
                ...p,
                photos: { ...p.photos, own: setAsMainPhotoId },
                updatedAt: obs.updatedAt
              }
            : p
        )
      : garden.plants;

    const exists = garden.observations.some((o) => o.id === obs.id);
    const nextObservations = exists
      ? garden.observations.map((o) => (o.id === obs.id ? obs : o))
      : [obs, ...garden.observations];

    await persistGarden({
      ...garden,
      plants: nextPlants,
      observations: nextObservations,
      photoIndex: { ...garden.photoIndex, ...photoIndexPatch }
    });
    setPhotoVersion((v) => v + 1);
  };

  const handleApplyScheduleProposal = async (
    plantId: string,
    summerDays: number,
    winterDays: number
  ) => {
    const nowIso = new Date().toISOString();
    const nextPlants = garden.plants.map((p) =>
      p.id === plantId
        ? {
            ...p,
            iv: [summerDays, winterDays] as [number, number],
            updatedAt: nowIso
          }
        : p
    );
    await persistGarden({ ...garden, plants: nextPlants });
  };

  const handleDeleteObservation = async (obsId: string) => {
    const nowIso = new Date().toISOString();
    const nextObs = garden.observations.map((o) =>
      o.id === obsId ? { ...o, deleted: true, updatedAt: nowIso } : o
    );
    await persistGarden({ ...garden, observations: nextObs });
  };

  const handleUploadSlotPhoto = async (
    plantId: string,
    kind: keyof PlantPhotos,
    photoId: string,
    updatedAt: string
  ) => {
    const nextPlants = garden.plants.map((p) =>
      p.id === plantId
        ? { ...p, photos: { ...p.photos, [kind]: photoId }, updatedAt }
        : p
    );
    await persistGarden({
      ...garden,
      plants: nextPlants,
      photoIndex: {
        ...garden.photoIndex,
        [photoId]: {
          driveFileId: null,
          md5: null,
          mimeType: 'image/jpeg',
          updatedAt,
          deleted: false
        }
      }
    });
    setPhotoVersion((v) => v + 1);
  };

  const handleDetectLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setIoProgress('Геолокация недоступна в этом браузере.');
      return;
    }
    setIoProgress('Определение координат…');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Math.round(pos.coords.latitude * 10000) / 10000;
        const lon = Math.round(pos.coords.longitude * 10000) / 10000;
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || garden.settings.timezone;
        await persistGarden({
          ...garden,
          settings: {
            ...garden.settings,
            lat,
            lon,
            timezone: tz,
            updatedAt: new Date().toISOString()
          }
        });
        setIoProgress(`Координаты обновлены: ${lat}, ${lon} (${tz})`);
      },
      (err) => {
        setIoProgress(`Не удалось определить координаты: ${err.message}`);
      },
      { enableHighAccuracy: false, timeout: 12000 }
    );
  };

  const handleExportZip = async (preferShare: boolean) => {
    setIoBusy(true);
    try {
      const res = await buildBackupZip(garden, (msg) => setIoProgress(msg));
      let shared = false;
      if (preferShare && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          const file = new File([res.blob], res.filename, { type: 'application/zip' });
          if (!navigator.canShare || navigator.canShare({ files: [file] })) {
            await navigator.share({
              files: [file],
              title: garden.settings.title || 'Мой Сад'
            });
            shared = true;
          }
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') {
            setIoProgress('Отправка ZIP отменена.');
            return;
          }
        }
      }
      if (!shared) {
        downloadBlob(res.filename, res.blob);
      }
      const nextMeta: AppMeta = {
        ...meta,
        dirtySinceBackup: false,
        lastBackupAt: new Date().toISOString()
      };
      setMeta(nextMeta);
      await saveMeta(nextMeta);
      setIoProgress(`ZIP готов: ${res.filename} (${res.photoCount} фото).`);
    } catch (err) {
      setIoProgress(`Ошибка ZIP: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIoBusy(false);
    }
  };

  const handleRestoreZip = async (file: File, replace: boolean) => {
    if (
      replace &&
      !window.confirm('Заменить всю локальную базу и фото содержимым этого ZIP-архива?')
    ) {
      return;
    }
    setIoBusy(true);
    try {
      const res = await importBackupZip(garden, file, {
        replace,
        onProgress: (msg) => setIoProgress(msg)
      });
      await persistGarden(res.state, { markDirty: false });
      const nextMeta: AppMeta = {
        ...meta,
        dirtySinceBackup: false,
        lastBackupAt: new Date().toISOString()
      };
      setMeta(nextMeta);
      await saveMeta(nextMeta);
      setPhotoVersion((v) => v + 1);
      setSelectedPlantId(getActivePlants(res.state)[0]?.id ?? null);
      setIoProgress(
        `Восстановлено: ${res.plantsCount} растений, ${res.observationsCount} наблюдений, ${res.photosImported} фото.`
      );
    } catch (err) {
      setIoProgress(`Ошибка восстановления ZIP: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIoBusy(false);
    }
  };

  const handleImportJson = async (file: File) => {
    setIoBusy(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const res = importGardenJson(garden, parsed);
      await persistGarden(res.state);
      setIoProgress(
        `Импортировано: ${res.plantsCount} растений, ${res.observationsCount} наблюдений.`
      );
    } catch (err) {
      setIoProgress(`Ошибка JSON: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIoBusy(false);
    }
  };

  const handleImportPhotos = async (files: FileList) => {
    setIoBusy(true);
    try {
      const res = await importPhotoFiles(garden, files, (msg) => setIoProgress(msg));
      await persistGarden(res.state);
      setPhotoVersion((v) => v + 1);
      setIoProgress(`Фото: загружено ${res.imported}, пропущено ${res.skipped}.`);
    } catch (err) {
      setIoProgress(`Ошибка фото: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIoBusy(false);
    }
  };

  const handleClearDb = async () => {
    if (!window.confirm('Очистить все локальные растения, наблюдения и фото?')) return;
    setIoBusy(true);
    try {
      await clearAllData();
      clearAllPhotoUrls();
      const empty = createEmptyState();
      setGarden(empty);
      setSelectedPlantId(null);
      setPhotoVersion((v) => v + 1);
      setIoProgress('Локальная база очищена.');
    } finally {
      setIoBusy(false);
    }
  };

  const navItems: ReadonlyArray<readonly [MainTab, string, string]> = [
    ['today', 'Сегодня', '☀️'],
    ['garden', 'Растения', '🌿'],
    ['journal', 'Журнал', '📷'],
    ['insights', 'Обзор', '📊']
  ];

  const openAddPlant = () => {
    setEditingPlant(null);
    setPlantModalOpen(true);
  };

  const openAddObs = (defaultPlantId?: string, linkedObsId: string | null = null) => {
    setEditingObs(null);
    setObsDefaultPlantId(defaultPlantId ?? activeDetailPlant?.id ?? null);
    setObsDefaultLinkedId(linkedObsId);
    setObsModalOpen(true);
  };

  const openEditObs = (obs: Observation) => {
    setEditingObs(obs);
    setObsDefaultPlantId(obs.plantId);
    setObsDefaultLinkedId(obs.linkedObservationId ?? null);
    setObsModalOpen(true);
  };

  const openSettings = () => {
    setInsightsSubTab('settings');
    navigate('insights', null);
  };
  const isSettingsActive = route.tab === 'insights' && insightsSubTab === 'settings';

  const renderDetail = (showBackButton: boolean) => (
    <PlantDetailView
      plant={activeDetailPlant}
      garden={garden}
      observations={observations}
      today={today}
      weather={weather}
      mapData={mapData}
      botanicalDb={botanicalDb}
      aiConfig={aiConfig}
      photoVersion={photoVersion}
      subTab={detailSubTab}
      showBackButton={showBackButton}
      onChangeSubTab={setDetailSubTab}
      onBack={() => navigate('garden', null)}
      onWater={(pid) => markWateredIds([pid])}
      onFeed={markFedId}
      onToggleHome={handleToggleHome}
      onLinkSpecies={handleLinkSpecies}
      onEdit={(pl) => {
        setEditingPlant(pl);
        setPlantModalOpen(true);
      }}
      onAddObservation={(pid) => openAddObs(pid)}
      onAddFollowUpObservation={(pid, linkedObsId) => openAddObs(pid, linkedObsId)}
      onEditObservation={openEditObs}
      onDeleteObservation={handleDeleteObservation}
      onOpenSettings={openSettings}
      onApplyScheduleProposal={handleApplyScheduleProposal}
      onUploadSlotPhoto={handleUploadSlotPhoto}
      onZoomPhoto={(photoId, caption) => setLightbox({ photoId, caption })}
    />
  );

  return (
    <div class="app-shell">
      {/* Desktop Left Navigation Rail */}
      <aside class="rail">
        <div>
          <div class="brand">
            <img src="./icons/icon.svg" alt="" width={32} height={32} />
            <div style={{ minWidth: 0 }}>
              <div class="brand-title">{garden.settings.title}</div>
              <div class="brand-sub">{plants.length} растений</div>
            </div>
          </div>

          <nav class="rail-nav" aria-label="Основная навигация">
            {navItems.map(([id, label, icon]) => {
              const active =
                id === 'insights'
                  ? route.tab === 'insights' && !isSettingsActive
                  : route.tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  class={`rail-item ${active ? 'active' : ''}`}
                  onClick={() => {
                    if (id === 'insights' && isSettingsActive) {
                      setInsightsSubTab('bloom');
                    }
                    navigate(id, null);
                  }}
                >
                  <span>{icon}</span>
                  <span>{label}</span>
                </button>
              );
            })}
            <button
              type="button"
              class={`rail-item ${isSettingsActive ? 'active' : ''}`}
              onClick={openSettings}
            >
              <span aria-hidden="true">⚙️</span>
              <span>Настройки</span>
            </button>
          </nav>
        </div>

        <div class="rail-actions">
          <button type="button" class="btn primary" onClick={openAddPlant}>
            + Растение
          </button>
          <button
            type="button"
            class="btn obs"
            disabled={plants.length === 0}
            onClick={() => openAddObs()}
          >
            + Наблюдение
          </button>
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header class="mobile-topbar">
        <div class="brand">
          <img src="./icons/icon.svg" alt="" width={32} height={32} />
          <div class="brand-title">{garden.settings.title}</div>
        </div>
        <div class="top-quick">
          <button
            type="button"
            class="btn sm obs"
            disabled={plants.length === 0}
            onClick={() => openAddObs()}
          >
            + Фото
          </button>
          <button type="button" class="btn sm primary" onClick={openAddPlant}>
            + Растение
          </button>
          <button
            type="button"
            class={`btn sm icon-btn ${isSettingsActive ? 'primary' : ''}`}
            aria-label="Настройки"
            title="Настройки"
            onClick={openSettings}
          >
            ⚙️
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main class="main-area">
        {route.tab === 'today' ? (
          <TodayView
            garden={garden}
            plants={plants}
            observations={observations}
            botanicalDb={botanicalDb}
            today={today}
            weather={weather}
            photoVersion={photoVersion}
            hasUnsavedBackup={Boolean(meta.dirtySinceBackup)}
            onWaterPlant={(pid) => markWateredIds([pid])}
            onFeedPlant={markFedId}
            onWaterMany={markWateredIds}
            onOpenPlant={(pid, sub = 'overview') => {
              setDetailSubTab(sub);
              navigate('garden', pid);
            }}
            onOpenAddPlant={openAddPlant}
            onOpenSettings={openSettings}
            onDetectLocation={handleDetectLocation}
          />
        ) : null}

        {route.tab === 'garden' ? (
          isDesktop ? (
            <div class="garden-split">
              <GardenView
                garden={garden}
                plants={plants}
                observations={observations}
                today={today}
                weather={weather}
                photoVersion={photoVersion}
                selectedPlantId={activeDetailPlant?.id ?? null}
                highlightSelected
                onSelectPlant={(pid) => setSelectedPlantId(pid)}
                onOpenAddPlant={openAddPlant}
              />
              {renderDetail(false)}
            </div>
          ) : route.plantId ? (
            renderDetail(true)
          ) : (
            <GardenView
              garden={garden}
              plants={plants}
              observations={observations}
              today={today}
              weather={weather}
              photoVersion={photoVersion}
              selectedPlantId={selectedPlantId}
              highlightSelected={false}
              onSelectPlant={(pid) => {
                setDetailSubTab('overview');
                navigate('garden', pid);
              }}
              onOpenAddPlant={openAddPlant}
            />
          )
        ) : null}

        {route.tab === 'journal' ? (
          <JournalView
            plants={plants}
            observations={observations}
            photoVersion={photoVersion}
            onAddObservation={(pid) => openAddObs(pid)}
            onEditObservation={openEditObs}
            onOpenPlant={(pid) => {
              setDetailSubTab('overview');
              navigate('garden', pid);
            }}
            onDeleteObservation={handleDeleteObservation}
            onZoomPhoto={(photoId, caption) => setLightbox({ photoId, caption })}
          />
        ) : null}

        {route.tab === 'insights' ? (
          <InsightsView
            subTab={insightsSubTab}
            garden={garden}
            plants={plants}
            fertilizers={fertilizers}
            today={today}
            weather={weather}
            mapData={mapData}
            photoVersion={photoVersion}
            theme={theme}
            aiConfig={aiConfig}
            botanicalDbCount={botanicalDb.length}
            autoLinkableCount={autoLinkableCount}
            ioProgress={ioProgress}
            ioBusy={ioBusy}
            onChangeSubTab={setInsightsSubTab}
            onChangeTheme={setTheme}
            onAutoLinkAllSpecies={handleAutoLinkAllSpecies}
            onSaveSettings={async (nextSettings: GardenSettings) => {
              await persistGarden({ ...garden, settings: nextSettings });
            }}
            onSaveAiConfig={async (nextAi: AiConfig) => {
              const nextMeta: AppMeta = { ...meta, aiConfig: nextAi };
              setMeta(nextMeta);
              await saveMeta(nextMeta);
            }}
            onDetectLocation={handleDetectLocation}
            onOpenPlant={(pid) => {
              setDetailSubTab('overview');
              navigate('garden', pid);
            }}
            onShareZip={() => handleExportZip(true)}
            onDownloadZip={() => handleExportZip(false)}
            onRestoreZip={handleRestoreZip}
            onImportJson={handleImportJson}
            onImportPhotos={handleImportPhotos}
            onExportJson={() => {
              const exported = exportFullGardenJson(garden);
              const blob = new Blob([JSON.stringify(exported, null, 2)], {
                type: 'application/json'
              });
              downloadBlob(`mygarden-${today.str}.json`, blob);
            }}
            onClearDb={handleClearDb}
          />
        ) : null}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav class="bottom-nav" aria-label="Навигация">
        {navItems.map(([id, label, icon]) => (
          <button
            key={id}
            type="button"
            class={`nav-item ${route.tab === id ? 'active' : ''}`}
            onClick={() => navigate(id, null)}
          >
            <span>{icon}</span>
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {/* Undo Toast */}
      {undoToast ? (
        <div class="undo-toast" role="status">
          <span>{undoToast.message}</span>
          <button type="button" onClick={handleUndo}>
            Отменить
          </button>
        </div>
      ) : null}

      {/* Modals & Lightbox */}
      {plantModalOpen ? (
        <PlantModal
          garden={garden}
          botanicalDb={botanicalDb}
          editingPlant={editingPlant}
          onSave={handleSavePlant}
          onDelete={handleDeletePlant}
          onClose={() => setPlantModalOpen(false)}
        />
      ) : null}

      {obsModalOpen ? (
        <ObservationModal
          plants={plants}
          allObservations={observations}
          defaultPlantId={obsDefaultPlantId}
          defaultLinkedObsId={obsDefaultLinkedId}
          editingObs={editingObs}
          todayStr={today.str}
          onSave={handleSaveObservation}
          onClose={() => {
            setObsModalOpen(false);
            setEditingObs(null);
            setObsDefaultLinkedId(null);
          }}
        />
      ) : null}

      <Lightbox
        photoId={lightbox?.photoId ?? null}
        caption={lightbox?.caption ?? ''}
        photoVersion={photoVersion}
        onClose={() => setLightbox(null)}
      />
    </div>
  );
}
