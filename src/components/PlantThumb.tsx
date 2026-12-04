import { usePhotoUrl } from '../hooks/usePhotoUrl.js';
import type { Plant } from '../core/types.js';

interface PlantThumbProps {
  plant: Plant;
  photoIdOverride?: string | null;
  photoVersion?: number;
  large?: boolean;
}

export function PlantThumb({
  plant,
  photoIdOverride,
  photoVersion = 0,
  large = false
}: PlantThumbProps) {
  const chosenId =
    photoIdOverride !== undefined
      ? photoIdOverride
      : plant.photos.own || plant.photos.ref || plant.photos.flw || null;
  const url = usePhotoUrl(chosenId, photoVersion);

  return (
    <div class={`thumb ${large ? 'lg' : ''}`}>
      {url ? (
        <img src={url} alt={plant.ru} loading="lazy" />
      ) : (
        <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
          <rect width="64" height="64" fill="var(--surface-2)" />
          <path d="M22 44 L42 44 L39 55 L25 55 Z" fill="#C47D54" opacity="0.85" />
          <path
            d="M32 42 C30 30, 21 22, 14 24 C19 31, 26 37, 31 42 Z"
            fill="var(--leaf)"
          />
          <path
            d="M32 42 C32 25, 34 15, 29 10 C27 18, 28 30, 31 42 Z"
            fill="var(--leaf)"
            opacity="0.85"
          />
          <path
            d="M33 42 C39 30, 48 25, 52 29 C46 35, 39 39, 33 42 Z"
            fill="var(--leaf)"
            opacity="0.8"
          />
        </svg>
      )}
    </div>
  );
}
