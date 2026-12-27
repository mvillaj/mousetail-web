import type { CSSProperties } from 'react';
import { Minus, Plus } from 'lucide-react';
import { snapToScale, type Grinder } from '@brewlab/shared';
import { SlidingNumber } from './SlidingNumber';

interface Props {
  grinder: Grinder | null;
  value: string;
  onChange: (next: string) => void;
  microns: number | null;
  problem: string | null;
  // Lets the browser accept a logged setting that the dial no longer has.
  unchecked?: boolean;
  labelledBy: string;
  describedBy: string;
  // The last shot's setting, marked on the ruler.
  last?: number | null;
}

// Grains sit at a percentage of the tray, so they fill it at any width, and are sized in px,
// so a wide tray doesn't stretch them.
const MAX_GROUNDS = 150;

// Deterministic, so each ground keeps its shape between renders.
function noise(i: number, k: number): number {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

// A Halton sequence: any first n points are spread evenly, so fewer, bigger grounds still fill the tray.
function halton(i: number, base: number): number {
  let f = 1;
  let r = 0;
  for (let n = i; n > 0; n = Math.floor(n / base)) {
    f /= base;
    r += f * (n % base);
  }
  return r;
}

// Drawn at unit size and scaled, so a new setting is an animatable transform.
const GROUNDS = Array.from({ length: MAX_GROUNDS }, (_, i) => {
  const corners = 5 + (i % 3);
  const points = Array.from({ length: corners }, (_, c) => {
    const angle = ((c + (noise(i, c) - 0.5) * 0.7) / corners) * Math.PI * 2;
    const reach = 0.5 + noise(i, c + 20) * 0.7;
    return `${(Math.cos(angle) * reach).toFixed(2)},${(Math.sin(angle) * reach).toFixed(2)}`;
  }).join(' ');
  return {
    x: 4 + halton(i + 1, 2) * 92,
    y: 12 + halton(i + 1, 3) * 76,
    points,
    turn: Math.round(noise(i, 40) * 360),
    // Each particle varies around the setting's size, as a real grind does.
    spread: 0.7 + noise(i, 41) * 0.6,
    // Mostly roast browns, with the odd fleck of pale chaff.
    tone: i % 9 === 8 ? 'chaff' : `t${i % 3}`,
  };
});

// 150 µm of powder to 1 mm of rubble: many fine grains, or a few big chunks.
function grindLook(microns: number | null) {
  const t = microns == null ? 0.5 : Math.min(1, Math.max(0, (microns - 150) / 850));
  return { count: Math.round(MAX_GROUNDS - t * 110), size: 1.6 + t * 5.4 };
}

// Ruler marks: numbered majors at a round interval, minors between them when they fit.
function rulerMarks(min: number, max: number, step: number) {
  const span = max - min;
  const major = [1, 2, 5, 10, 20, 50, 100].find((m) => span / m <= 10) ?? span;
  const minor = [major / 5, major / 2, step].find((m) => m >= step && span / m <= 60) ?? major;
  const marks: { at: number; major: boolean }[] = [];
  const count = Math.round(span / minor);
  for (let k = 0; k <= count; k++) {
    const at = min + k * minor;
    const onMajor = Math.abs((at - min) / major - Math.round((at - min) / major)) < 1e-6;
    marks.push({ at, major: onMajor });
  }
  return marks;
}

const fmtMark = (n: number) => String(Math.round(n * 100) / 100);

// Still just a number underneath, so the form needs nothing new.
export default function GrindDial({
  grinder,
  value,
  onChange,
  microns,
  problem,
  unchecked,
  labelledBy,
  describedBy,
  last,
}: Props) {
  const scale = grinder?.scale;
  const number = Number(value);
  const hasValue = value !== '' && Number.isFinite(number);

  function nudge(dir: 1 | -1) {
    if (!grinder || !scale) return;
    const from = hasValue ? number : (scale.min + scale.max) / 2;
    const next = hasValue ? from + dir * scale.step : from;
    if (hasValue && scale.kind === 'stepless') {
      // Snapping would round away decimals the user typed. toFixed only drops float dust.
      const clamped = Math.min(scale.max, Math.max(scale.min, next));
      onChange(String(Number(clamped.toFixed(6))));
      return;
    }
    onChange(String(snapToScale(grinder, next)));
  }

  // Most grinders count up to coarser, some don't.
  const finerAtMin = (grinder?.calibration.umPerUnit ?? 1) >= 0;
  const ends = finerAtMin ? (['Finer', 'Coarser'] as const) : (['Coarser', 'Finer'] as const);

  const at = (n: number) =>
    scale ? Math.min(1, Math.max(0, (n - scale.min) / (scale.max - scale.min))) : 0;
  const { count, size } = grindLook(microns);
  // Turning the dial tumbles the grounds a little, like a fresh dose landing.
  const tumble = hasValue ? number * 37 : 0;

  return (
    <div className={`grind-dial${problem ? ' bad' : ''}`}>
      <div className="grind-dial-top">
        <div className="grind-dial-stepper">
          {scale ? (
            <button
              type="button"
              className="grind-dial-step"
              aria-label="Lower the setting"
              onClick={() => nudge(-1)}
            >
              <Minus aria-hidden="true" />
            </button>
          ) : null}
          {/* The input is what assistive tech reads; rolling digits cover it only while unfocused. */}
          <div className={`grind-dial-field${value === '' ? '' : ' has-value'}`}>
            <input
              className="simple-number grind-dial-number"
              type="number"
              inputMode="decimal"
              placeholder="—"
              aria-labelledby={labelledBy}
              aria-describedby={describedBy}
              aria-invalid={problem ? true : undefined}
              step={unchecked || scale?.kind === 'stepless' ? 'any' : (scale?.step ?? 1)}
              min={unchecked ? undefined : scale?.min}
              max={unchecked ? undefined : scale?.max}
              value={value}
              onChange={(e) => onChange(e.target.value)}
            />
            <SlidingNumber value={value} className="grind-dial-rolling" />
          </div>
          {scale ? (
            <button
              type="button"
              className="grind-dial-step"
              aria-label="Raise the setting"
              onClick={() => nudge(1)}
            >
              <Plus aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <svg
          className={`grind-dial-grounds${microns == null ? ' resting' : ''}`}
          aria-hidden="true"
        >
          {GROUNDS.map((g, i) => (
            <svg key={i} x={`${g.x}%`} y={`${g.y}%`} overflow="visible">
              <polygon
                points={g.points}
                className={g.tone}
                style={
                  {
                    '--i': i % 16,
                    opacity: i < count ? 1 : 0,
                    transform: `rotate(${g.turn + tumble}deg) scale(${i < count ? size * g.spread : 0})`,
                  } as CSSProperties
                }
              />
            </svg>
          ))}
        </svg>
      </div>

      {scale ? (
        <div className="grind-dial-ruler">
          <div
            className="grind-dial-track"
            style={{ '--fill': hasValue ? at(number) : 0 } as CSSProperties}
          >
            {last != null && Number.isFinite(last) ? (
              <span
                className="grind-dial-last"
                style={{ '--p': at(last) } as CSSProperties}
                aria-hidden="true"
              >
                last
              </span>
            ) : null}
            <input
              type="range"
              aria-label={`Slide between ${ends[0].toLowerCase()} and ${ends[1].toLowerCase()}`}
              min={scale.min}
              max={scale.max}
              step={scale.step}
              value={hasValue ? Math.min(scale.max, Math.max(scale.min, number)) : scale.min}
              className={hasValue ? 'slider' : 'slider idle'}
              onChange={(e) => onChange(e.target.value)}
              // Empty, the range already sits at its minimum, so choosing that fires no change.
              onClick={hasValue ? undefined : (e) => onChange(e.currentTarget.value)}
              onKeyDown={
                hasValue
                  ? undefined
                  : (e) => {
                      if (['ArrowLeft', 'ArrowDown', 'Home', 'PageDown'].includes(e.key)) {
                        onChange(String(scale.min));
                      }
                    }
              }
            />
          </div>
          <div className="grind-dial-marks" aria-hidden="true">
            {rulerMarks(scale.min, scale.max, scale.step).map((m) => (
              <span
                key={m.at}
                className={m.major ? 'major' : undefined}
                style={{ '--p': at(m.at) } as CSSProperties}
              >
                {m.major ? <em>{fmtMark(m.at)}</em> : null}
              </span>
            ))}
          </div>
          <div className="grind-dial-ends" aria-hidden="true">
            <span>{ends[0]}</span>
            <span>{ends[1]}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
