// Shrinking keeps uploads quick and the database small; the canvas also drops EXIF location.

// The longest side of an uploaded photo, in pixels. Enough for a 2× screen.
export const PHOTO_MAX_EDGE = 1200;
// For a photo the model reads: small print blurs at 1200.
export const SCAN_MAX_EDGE = 2000;

// Scales a size down to fit within `max` on its longest side. Never scales up.
export function fitWithin(width: number, height: number, max: number) {
  const scale = Math.min(1, max / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

// A square cut from a photo: its centre as fractions of the photo's width and height, and the zoom.
// Zoom 1 is the largest square that fits; 2 shows half as much of it.
export interface SquareCrop {
  x: number;
  y: number;
  zoom: number;
}
export const CROP_ZOOM_MAX = 3;
// The smallest square worth keeping, in the photo's pixels: it's shown up to 360px wide.
export const CROP_MIN_EDGE = 480;
export const CENTRED: SquareCrop = { x: 0.5, y: 0.5, zoom: 1 };

// How far in a photo of this size can zoom before the square drops below CROP_MIN_EDGE.
export const maxCropZoom = (width: number, height: number) =>
  Math.min(CROP_ZOOM_MAX, Math.max(1, Math.min(width, height) / CROP_MIN_EDGE));

// Keeps the square inside the photo and the zoom in range.
export function clampCrop(width: number, height: number, crop: SquareCrop): SquareCrop {
  const zoom = Math.min(maxCropZoom(width, height), Math.max(1, crop.zoom));
  const side = Math.min(width, height) / zoom;
  const within = (v: number, half: number) => Math.min(1 - half, Math.max(half, v));
  return {
    x: within(crop.x, side / (2 * width)),
    y: within(crop.y, side / (2 * height)),
    zoom,
  };
}

// The square in the photo's own pixels.
export function cropRect(width: number, height: number, crop: SquareCrop) {
  const c = clampCrop(width, height, crop);
  const side = Math.min(width, height) / c.zoom;
  return { sx: c.x * width - side / 2, sy: c.y * height - side / 2, sw: side, sh: side };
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

// <img> fallback: iOS Safari can refuse createImageBitmap on a 48 MP photo. Both apply EXIF rotation.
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

// A smaller WebP (or JPEG, where the browser can't write WebP) of `file`, or of the square `crop` of it.
export async function preparePhoto(file: Blob, crop?: SquareCrop): Promise<Blob> {
  return encode(await openImage(file), crop);
}

// A larger copy of the whole photo, for reading a bag's label.
export async function prepareScan(file: Blob): Promise<Blob> {
  return encode(await openImage(file), undefined, SCAN_MAX_EDGE);
}

// A shrunk, upright preview to crop on, and the photo's own upright size, which a crop is judged by.
export async function prepareCropPreview(
  file: Blob,
): Promise<{ preview: Blob; width: number; height: number }> {
  const image = await openImage(file);
  const { width, height } = image;
  return { preview: await encode(image), width, height };
}

async function encode(
  image: OpenedImage,
  crop?: SquareCrop,
  maxEdge = PHOTO_MAX_EDGE,
): Promise<Blob> {
  const { sx, sy, sw, sh } = crop
    ? cropRect(image.width, image.height, crop)
    : { sx: 0, sy: 0, sw: image.width, sh: image.height };
  const { width, height } = fitWithin(sw, sh, maxEdge);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    image.close();
    throw new PhotoError("This browser can't prepare photos.");
  }
  // White, not transparent: JPEG has no alpha, so a cut-out PNG would turn black.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image.source, sx, sy, sw, sh, 0, 0, width, height);
  image.close();

  // Safari can't encode WebP and hands back a PNG instead: fall back to JPEG.
  const webp = await toBlob(canvas, 'image/webp', 0.82);
  if (webp?.type === 'image/webp') return webp;
  const jpeg = await toBlob(canvas, 'image/jpeg', 0.85);
  if (!jpeg) throw new PhotoError("That photo couldn't be prepared. Try another.");
  return jpeg;
}
