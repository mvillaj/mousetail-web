import { useEffect, useState } from 'react';
import { CENTRED, prepareCropPreview, type SquareCrop } from '../lib/photo';

// What saving does to the photo: leave it, put up the square `crop` of this file, or take it down.
type PhotoChange =
  | { kind: 'keep' }
  | {
      kind: 'set';
      file: Blob;
      width: number;
      height: number;
      preview: string;
      crop: SquareCrop;
      // Set by the first crop change, so the drag hint goes however the photo was moved.
      moved: boolean;
    }
  | { kind: 'remove' };

// A photo being chosen and positioned over the `saved` one. Nothing is uploaded: the caller does that on save.
export function usePhotoEdit(saved: string | null | undefined) {
  const [photo, setPhoto] = useState<PhotoChange>({ kind: 'keep' });
  const [preparing, setPreparing] = useState(false);

  const preview = photo.kind === 'set' ? photo.preview : null;
  useEffect(() => () => (preview ? URL.revokeObjectURL(preview) : undefined), [preview]);

  // Rejects when the photo can't be opened, leaving the last one in place.
  async function pick(file: Blob) {
    setPreparing(true);
    try {
      // The preview is shrunk and turned upright; the square is cut from the original on save.
      const { preview, width, height } = await prepareCropPreview(file);
      setPhoto({
        kind: 'set',
        file,
        width,
        height,
        preview: URL.createObjectURL(preview),
        crop: CENTRED,
        moved: false,
      });
    } finally {
      setPreparing(false);
    }
  }

  function changeCrop(update: (crop: SquareCrop) => SquareCrop) {
    setPhoto((p) => (p.kind === 'set' ? { ...p, crop: update(p.crop), moved: true } : p));
  }

  return {
    photo,
    shown: preview ?? (photo.kind === 'keep' ? (saved ?? null) : null),
    preparing,
    pick,
    changeCrop,
    remove: () => setPhoto(saved ? { kind: 'remove' } : { kind: 'keep' }),
  };
}
