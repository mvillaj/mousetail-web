import { useEffect, useEffectEvent, useRef, useState, type CSSProperties } from 'react';
import { clampCrop, maxCropZoom, type SquareCrop } from '../lib/photo';

type Point = { x: number; y: number };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

// A share of the visible square that one arrow key press moves.
const KEY_STEP = 0.05;
const KEY_ZOOM = 0.25;

// The photo's size in a square window, as a multiple of the window's width.
const across = (width: number, height: number, zoom: number) =>
  (width / Math.min(width, height)) * zoom;
const down = (width: number, height: number, zoom: number) =>
  (height / Math.min(width, height)) * zoom;

// The photo as its crop frames it, for a square box that clips what falls outside.
// It fades in once it has loaded, as saved photos do; `fadeIn` is off for one that was already on screen.
export function CroppedPhoto({
  src,
  width,
  height,
  crop,
  fadeIn = true,
}: {
  src: string;
  width: number;
  height: number;
  crop: SquareCrop;
  fadeIn?: boolean;
}) {
  const [loaded, setLoaded] = useState(!fadeIn);
  const shown = clampCrop(width, height, crop);
  const w = across(width, height, shown.zoom) * 100;
  const h = down(width, height, shown.zoom) * 100;
  return (
    <img
      className="cropped-photo"
      data-pending={loaded ? undefined : ''}
      data-instant={fadeIn ? undefined : ''}
      onLoad={() => setLoaded(true)}
      // A broken photo shows rather than leaving a blank frame.
      onError={() => setLoaded(true)}
      src={src}
      alt=""
      draggable={false}
      style={{
        width: `${w}%`,
        height: `${h}%`,
        left: `${50 - shown.x * w}%`,
        top: `${50 - shown.y * h}%`,
      }}
    />
  );
}

// A window onto a photo, square unless `className` rounds it: drag to move it, pinch to zoom, or use the arrow keys and + and -.
// It reports a crop in fractions of the photo; the caller cuts the square out when it saves.
// `width` and `height` are the photo's own upright size, so the crop is judged as the save will judge it.
export default function PhotoCrop({
  src,
  width,
  height,
  crop,
  moved = false,
  hint = true,
  fadeIn,
  onChange,
  disabled = false,
  className,
}: {
  src: string;
  width: number;
  height: number;
  crop: SquareCrop;
  // The photo has been moved or zoomed, from here or outside: the drag hint has done its job.
  moved?: boolean;
  // Off where the page says how to move it beside the photo instead.
  hint?: boolean;
  fadeIn?: boolean;
  onChange: (update: (crop: SquareCrop) => SquareCrop) => void;
  disabled?: boolean;
  className?: string;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Point>());

  // Every change starts from the clamped crop, so zooming out never leaves a dead zone to drag through.
  function update(change: (c: SquareCrop) => SquareCrop) {
    if (disabled) return;
    onChange((c) => clampCrop(width, height, change(clampCrop(width, height, c))));
  }

  const wide = (c: SquareCrop) => across(width, height, c.zoom);
  const tall = (c: SquareCrop) => down(width, height, c.zoom);
  const shown = clampCrop(width, height, crop);

  // Zooms by `factor` keeping the photo still under `at`, a point in the page.
  function zoomAt(factor: number, at: Point) {
    const box = frame.current?.getBoundingClientRect();
    if (!box?.width) return;
    const ox = at.x - (box.left + box.width / 2);
    const oy = at.y - (box.top + box.height / 2);
    update((c) => {
      const next = clampCrop(width, height, { ...c, zoom: c.zoom * factor });
      return {
        zoom: next.zoom,
        x: c.x + ox / (box.width * wide(c)) - ox / (box.width * wide(next)),
        y: c.y + oy / (box.width * tall(c)) - oy / (box.width * tall(next)),
      };
    });
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const last = pointers.current.get(e.pointerId);
    if (!last) return;
    const now = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, now);
    if (pointers.current.size === 1) {
      const box = e.currentTarget.getBoundingClientRect().width;
      const dx = (now.x - last.x) / (box * wide(shown));
      const dy = (now.y - last.y) / (box * tall(shown));
      update((c) => ({ ...c, x: c.x - dx, y: c.y - dy }));
    } else if (pointers.current.size === 2) {
      const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
      const before = other ? distance(last, other) : 0;
      if (other && before > 0)
        zoomAt(distance(now, other) / before, {
          x: (now.x + other.x) / 2,
          y: (now.y + other.y) / 2,
        });
    }
  }

  function onPointerEnd(e: React.PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    // Cmd/Ctrl with + or - zooms the page, and Cmd+Arrow moves the caret: those stay the browser's.
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // A step is a share of what's visible, so it feels the same at any zoom.
    const stepX = KEY_STEP / wide(shown);
    const stepY = KEY_STEP / tall(shown);
    const moves: Record<string, (c: SquareCrop) => SquareCrop> = {
      ArrowLeft: (c) => ({ ...c, x: c.x - stepX }),
      ArrowRight: (c) => ({ ...c, x: c.x + stepX }),
      ArrowUp: (c) => ({ ...c, y: c.y - stepY }),
      ArrowDown: (c) => ({ ...c, y: c.y + stepY }),
      '+': (c) => ({ ...c, zoom: c.zoom + KEY_ZOOM }),
      '=': (c) => ({ ...c, zoom: c.zoom + KEY_ZOOM }),
      '-': (c) => ({ ...c, zoom: c.zoom - KEY_ZOOM }),
    };
    const move = moves[e.key];
    if (!move) return;
    e.preventDefault();
    update(move);
  }

  // A trackpad pinch arrives as a ctrl+wheel. React's wheel listener is passive, and only a
  // non-passive one can stop the browser zooming the whole page instead.
  const onWheel = useEffectEvent((e: WheelEvent) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    zoomAt(Math.exp(-e.deltaY * 0.01), { x: e.clientX, y: e.clientY });
  });
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const listener = (e: WheelEvent) => onWheel(e);
    el.addEventListener('wheel', listener, { passive: false });
    return () => el.removeEventListener('wheel', listener);
  }, []);

  return (
    <div
      ref={frame}
      className={['photo-crop', className].filter(Boolean).join(' ')}
      role="group"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined}
      aria-label="Position the photo: drag it, or use the arrow keys, and plus or minus to zoom"
      data-moved={moved || undefined}
      onPointerDown={(e) => {
        if (disabled) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      // Capture can go with no up or cancel (the window loses focus mid-drag); a pointer left
      // behind would turn the next one-finger drag into a pinch.
      onLostPointerCapture={onPointerEnd}
      onKeyDown={onKeyDown}
    >
      <CroppedPhoto src={src} width={width} height={height} crop={crop} fadeIn={fadeIn} />
      {hint ? (
        <span className="photo-crop-hint" aria-hidden="true">
          Drag to move
        </span>
      ) : null}
    </div>
  );
}

// The slider that goes with it, for a mouse or anyone who can't pinch.
export function PhotoZoom({
  width,
  height,
  crop,
  onChange,
  disabled = false,
}: {
  width: number;
  height: number;
  crop: SquareCrop;
  onChange: (update: (crop: SquareCrop) => SquareCrop) => void;
  disabled?: boolean;
}) {
  const max = maxCropZoom(width, height);
  return (
    <input
      type="range"
      className="slider photo-zoom"
      style={{ '--fill': max > 1 ? (crop.zoom - 1) / (max - 1) : 0 } as CSSProperties}
      aria-label="Zoom"
      min={1}
      max={max}
      step={0.01}
      value={crop.zoom}
      onChange={(e) => {
        const zoom = Number(e.target.value);
        onChange((c) => ({ ...c, zoom }));
      }}
      // Too small to zoom at all: any closer and the square would come out blurry.
      disabled={disabled || max <= 1}
    />
  );
}
