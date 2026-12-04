import {
  getContinentPath,
  getLandPath,
  getPlantNativePath,
  getPlantOriginDots,
  type WorldMapData
} from '../core/world-map.js';
import type { Plant } from '../core/types.js';

interface WorldMapSvgProps {
  mapData: WorldMapData | null;
  plants: readonly Plant[];
  selectedPlantId?: string | null;
  activeContinent?: string | null;
  ariaLabel?: string;
}

export function WorldMapSvg({
  mapData,
  plants,
  selectedPlantId = null,
  activeContinent = null,
  ariaLabel = 'Карта происхождения растений'
}: WorldMapSvgProps) {
  if (!mapData) {
    return <div class="subcard muted">Загрузка карты мира…</div>;
  }

  const land = getLandPath(mapData);
  const contCodes = Object.keys(mapData.contIds);

  return (
    <svg class="world-svg" viewBox="0 0 360 143" role="img" aria-label={ariaLabel}>
      <path class="land" d={land} />
      {contCodes.map((code) => (
        <path
          key={code}
          class={`ct ${activeContinent && activeContinent !== code ? 'dim' : ''}`}
          d={getContinentPath(code, mapData)}
        />
      ))}
      {plants.map((p) => {
        const d = getPlantNativePath(p, mapData);
        const isSel = selectedPlantId === p.id;
        return d ? (
          <path key={p.id} class={isSel ? 'native-sel' : 'native'} d={d} />
        ) : null;
      })}
      {plants.flatMap((p) =>
        getPlantOriginDots(p).map((pt, idx) => (
          <circle
            key={`${p.id}_${idx}`}
            class="dot"
            cx={pt.cx}
            cy={pt.cy}
            r={selectedPlantId === p.id ? 3.5 : 2.1}
          />
        ))
      )}
    </svg>
  );
}
