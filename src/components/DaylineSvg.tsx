import {
  directSunWindow,
  fmtTimeTz,
  hasLocation,
  minsLocalTz,
  solar
} from '../core/climate.js';
import type { GardenSettings } from '../core/types.js';
import type { YmdParts } from '../core/ui-helpers.js';

interface DaylineSvgProps {
  settings: GardenSettings;
  today: YmdParts;
}

export function DaylineSvg({ settings, today }: DaylineSvgProps) {
  if (!hasLocation(settings)) return null;

  const s = solar(today.y, today.m, today.d, settings.lat, settings.lon);
  const win = directSunWindow(s, settings.facing);
  const tz = settings.timezone;

  const toX = (dt: Date): number => {
    const mins = minsLocalTz(dt, tz);
    return (Math.max(0, Math.min(1440, mins)) / 1440) * 640;
  };

  const riseX = toX(s.rise);
  const setX = toX(s.set);
  const sunStartX = toX(win.start);
  const sunEndX = toX(win.end);
  const nowX = toX(new Date());

  const riseStr = fmtTimeTz(s.rise, tz);
  const setStr = fmtTimeTz(s.set, tz);
  const winStr = `${fmtTimeTz(win.start, tz)}–${fmtTimeTz(win.end, tz)}`;

  return (
    <div>
      <svg
        class="dayline-svg"
        viewBox="0 0 640 58"
        role="img"
        aria-label="Световой день и часы прямого солнца"
      >
        <rect x="0" y="14" width="640" height="14" rx="7" fill="var(--surface-2)" />
        <rect
          x={riseX}
          y="14"
          width={Math.max(4, setX - riseX)}
          height="14"
          rx="7"
          fill="var(--daylight)"
        />
        <rect
          x={sunStartX}
          y="14"
          width={Math.max(4, sunEndX - sunStartX)}
          height="14"
          rx="7"
          fill="var(--sun)"
          opacity="0.85"
        />
        <circle cx={nowX} cy="21" r="5.5" fill="var(--leaf)" stroke="var(--surface)" stroke-width="1.5" />
        <text x={Math.min(540, Math.max(4, riseX))} y="48" font-size="12" fill="var(--muted)">
          Восход {riseStr}
        </text>
        <text
          x={Math.min(430, Math.max(120, sunStartX))}
          y="48"
          font-size="12"
          font-weight="600"
          fill="var(--sun)"
        >
          {win.label}: {winStr}
        </text>
        <text x={Math.min(565, Math.max(480, setX - 60))} y="48" font-size="12" fill="var(--muted)">
          Закат {setStr}
        </text>
      </svg>
    </div>
  );
}
