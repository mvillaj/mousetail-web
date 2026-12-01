/**
 * Getting a bag photo ready to upload. A phone photo is 3–12 MB at 4000px and
 * more; a card shows it at about 400px. Shrinking it here keeps uploads quick
 * and the database small, and drawing it through a canvas drops its EXIF,
 * which is where a phone writes the photo's location.
 */

/** The longest side of an uploaded photo, in pixels. Enough for a 2× screen. */
export const PHOTO_MAX_EDGE = 1200;

/** Scales a size down to fit within `max` on its longest side. Never scales up. */
export function fitWithin(width: number, height: number, max: number) {
  const scale = Math.min(1, max / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

export class PhotoError extends Error {}

interface OpenedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

/**
 * The photo, decoded and the right way up. createImageBitmap first; if it
 * refuses, an <img> instead. A 48 MP phone photo is ~190 MB decoded in one go,
 * which iOS Safari can turn down, while its <img> decoder copes with big JPEGs.
 * Both apply the photo's EXIF rotation.
 */
export async function openImage(file: Blob): Promise<OpenedImage> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      close: () => bitmap.close(),
    };
  } catch {
    // Fall through to <img>.
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('empty image');
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
  } catch {
    throw new PhotoError("That photo couldn't be opened. Try a JPEG, PNG or WebP.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A smaller WebP (or JPEG, where the browser can't write WebP) of `file`. */
export async function preparePhoto(file: Blob): Promise<Blob> {
  const image = await openImage(file);
  const { width, height } = fitWithin(image.width, image.height, PHOTO_MAX_EDGE);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    image.close();
    throw new PhotoError("This browser can't prepare photos.");
  }
  // On white, not transparent: a JPEG has no alpha, so a cut-out PNG's clear
  // background would otherwise come out black. Same on every browser, WebP too.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image.source, 0, 0, width, height);
  image.close();

  // Safari can't encode WebP and hands back a PNG instead: fall back to JPEG.
  const webp = await toBlob(canvas, 'image/webp', 0.82);
  if (webp?.type === 'image/webp') return webp;
  const jpeg = await toBlob(canvas, 'image/jpeg', 0.85);
  if (!jpeg) throw new PhotoError("That photo couldn't be prepared. Try another.");
  return jpeg;
}
