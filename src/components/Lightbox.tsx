import { useEffect } from 'preact/hooks';
import { usePhotoUrl } from '../hooks/usePhotoUrl.js';

interface LightboxProps {
  photoId: string | null;
  caption?: string;
  photoVersion?: number;
  onClose: () => void;
}

export function Lightbox({
  photoId,
  caption = '',
  photoVersion = 0,
  onClose
}: LightboxProps) {
  const url = usePhotoUrl(photoId, photoVersion);

  useEffect(() => {
    if (!photoId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [photoId, onClose]);

  if (!photoId || !url) return null;

  return (
    <div
      class="lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={caption || 'Просмотр фото'}
      onClick={onClose}
    >
      <img src={url} alt={caption || 'Фото растения'} onClick={(e) => e.stopPropagation()} />
      {caption ? <div style={{ color: '#ffffff', fontSize: '14px' }}>{caption}</div> : null}
      <button type="button" class="btn" onClick={onClose}>
        Закрыть
      </button>
    </div>
  );
}
