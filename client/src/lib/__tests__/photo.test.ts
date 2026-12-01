import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PHOTO_MAX_EDGE, PhotoError, fitWithin, openImage, preparePhoto } from '../photo';

describe('fitWithin', () => {
  it('shrinks a phone photo to the longest edge, keeping its shape', () => {
    expect(fitWithin(3024, 4032, PHOTO_MAX_EDGE)).toEqual({ width: 900, height: 1200 });
    expect(fitWithin(4032, 3024, PHOTO_MAX_EDGE)).toEqual({ width: 1200, height: 900 });
  });

  it('never scales a small photo up', () => {
    expect(fitWithin(640, 480, PHOTO_MAX_EDGE)).toEqual({ width: 640, height: 480 });
  });

  it('keeps at least a pixel on a very thin image', () => {
    expect(fitWithin(10000, 2, 1200)).toEqual({ width: 1200, height: 1 });
  });
});

/** An <img> that decodes to the given size, or fails to. */
function fakeImage(width: number, height: number, ok = true) {
  return class {
    src = '';
    naturalWidth = width;
    naturalHeight = height;
    decode = () => (ok ? Promise.resolve() : Promise.reject(new Error('bad')));
  };
}

describe('openImage', () => {
  beforeEach(() => {
    vi.stubGlobal('URL', { ...URL, createObjectURL: () => 'blob:x', revokeObjectURL: vi.fn() });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('uses createImageBitmap when it can', async () => {
    const close = vi.fn();
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValue({ width: 4000, height: 3000, close }),
    );
    const image = await openImage(new Blob());
    expect([image.width, image.height]).toEqual([4000, 3000]);
    image.close();
    expect(close).toHaveBeenCalled();
  });

  it('falls back to an <img> when createImageBitmap refuses a big photo', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('out of memory')));
    vi.stubGlobal('Image', fakeImage(8064, 6048));
    const image = await openImage(new Blob());
    expect([image.width, image.height]).toEqual([8064, 6048]);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x');
  });

  it('says so when neither can open it', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('nope')));
    vi.stubGlobal('Image', fakeImage(0, 0, false));
    await expect(openImage(new Blob())).rejects.toBeInstanceOf(PhotoError);
  });
});

describe('preparePhoto', () => {
  let calls: string[];
  let encodes: Record<string, string | null>;

  beforeEach(() => {
    calls = [];
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValue({ width: 2400, height: 1800, close: () => {} }),
    );
    const ctx = {
      set fillStyle(v: string) {
        calls.push(`fillStyle ${v}`);
      },
      fillRect: () => calls.push('fillRect'),
      drawImage: () => calls.push('drawImage'),
    };
    const realCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      if (tag !== 'canvas') return realCreate(tag);
      return {
        width: 0,
        height: 0,
        getContext: () => ctx,
        toBlob: (cb: (b: Blob | null) => void, type: string) => {
          const out = encodes[type];
          cb(out ? new Blob(['x'], { type: out }) : null);
        },
      } as unknown as HTMLCanvasElement;
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('paints white under the photo, so a clear background is never black', async () => {
    encodes = { 'image/webp': 'image/webp' };
    await preparePhoto(new Blob());
    expect(calls).toEqual(['fillStyle #fff', 'fillRect', 'drawImage']);
  });

  it("falls back to JPEG where the browser can't write WebP (Safari)", async () => {
    // Safari ignores the WebP request and hands back a PNG.
    encodes = { 'image/webp': 'image/png', 'image/jpeg': 'image/jpeg' };
    const out = await preparePhoto(new Blob());
    expect(out.type).toBe('image/jpeg');
  });
});
