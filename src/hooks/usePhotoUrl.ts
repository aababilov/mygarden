import { useEffect, useState } from 'preact/hooks';
import { getPhotoUrl } from '../core/photos.js';

export function usePhotoUrl(
  photoId: string | null | undefined,
  version = 0
): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!photoId) {
      setUrl(null);
      return;
    }
    getPhotoUrl(photoId)
      .then((resolved) => {
        if (active) setUrl(resolved);
      })
      .catch(() => {
        if (active) setUrl(null);
      });
    return () => {
      active = false;
    };
  }, [photoId, version]);

  return url;
}
