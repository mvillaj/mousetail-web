import type { PointerEvent } from 'react';
import { fmt } from '../lib/format';
import type { TracePoint } from '../lib/scaleCurve';
import { timeTicks } from './charts';

export interface Trace {
  label: string;
  unit: string;
  // What it came to, for a screen reader.
  summary: string;
  colour: string;
  points: TracePoint[];
  // The values marked on its axis, the last at the top. Defaults to round numbers that hold its highest point.
  ticks?: number[];
  // Its scale reaches at least this, so a line still being drawn doesn't keep changing height.
  atLeast?: number;
  // Shaded down to zero.
  filled?: boolean;
  // Drawn dashed: asked for, not measured.
  planned?: boolean;
}

// Every axis is cut into as many parts, so two of them share one set of lines.
const INTERVALS = 4;
const STEPS = [0.5, 1, 2, 5, 10, 15, 20, 25, 50];

function valueTicks(max: number): number[] {
  const step = STEPS.find((s) => s * INTERVALS >= max) ?? Math.ceil(max / INTERVALS / 100) * 100;
  return Array.from({ length: INTERVALS }, (_, i) => (i + 1) * step);
}

function valueAt(points: TracePoint[], t: number): number | null {
  if (!points.length || t < points[0].t || t > points[points.length - 1].t) return null;
  return points.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a), points[0]).v;
}

// One or two measures of a shot over one time axis, the first read on the left and the second on the right.
// The caller holds the moment pointed at, so charts on the same clock can share it.
export default function Traces({
  traces,
  spanS,
  markS,
  target,
  at,
  onPoint,
}: {
  traces: [Trace] | [Trace, Trace];
  spanS: number;
  // A moment marked down the chart.
  markS?: number;
  // A value to reach, drawn across the first measure.
  target?: number;
  at: number | null;
  onPoint: (at: number | null) => void;
}) {
  const span = Math.max(1, spanS);
  const left = (t: number) => `${(t / span) * 100}%`;

  function point(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    if (!box.width) return;
    onPoint(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * span);
  }

  const drawn = traces.map((trace) => {
    const { points, atLeast = 0 } = trace;
    const ticks = trace.ticks ?? valueTicks(Math.max(atLeast, ...points.map((p) => p.v)));
    const top = ticks[ticks.length - 1];
    const y = (v: number) => 100 - (v / top) * 100;
    const x = (t: number) => ((t / span) * 100).toFixed(2);
    const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t)},${y(p.v).toFixed(2)}`).join(' ');
    const area = points.length
      ? `${line} L${x(points[points.length - 1].t)},100 L${x(points[0].t)},100 Z`
      : '';
    return { ...trace, ticks, y, line, area, now: at == null ? null : valueAt(points, at) };
  });
  const [main] = drawn;

  return (
    <div className="traces">
      <p className="trace-head">
        {drawn.map(({ label, unit, colour, planned, now }) => (
          <span key={label} className="trace-key">
            <svg viewBox="0 0 16 4" aria-hidden="true">
              <line
                className={planned ? 'trace-line planned' : 'trace-line'}
                x2={16}
                y1={2}
                y2={2}
                stroke={colour}
              />
            </svg>
            <span className="trace-label">{label}</span>{' '}
            {at == null ? (
              <span className="trace-unit">{unit}</span>
            ) : (
              <span className="mono">{now == null ? fmt(now) : `${fmt(now)} ${unit}`}</span>
            )}
          </span>
        ))}
        {at == null ? null : <span className="trace-at mono">{fmt(at, 0)} s</span>}
      </p>
      {drawn.map(({ label, ticks, y }, i) => (
        <div key={label} className="trace-axis" data-side={i ? 'right' : 'left'} aria-hidden="true">
          {ticks.map((v) => (
            <span key={v} style={{ top: `${y(v)}%` }}>
              {v}
            </span>
          ))}
        </div>
      ))}
      <div
        className="trace-plot"
        onPointerMove={point}
        onPointerDown={point}
        onPointerLeave={() => onPoint(null)}
      >
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          role="img"
          aria-label={[
            ...drawn.map(({ label, summary }) => `${label}: ${summary}`),
            ...(target == null ? [] : [`Target: ${fmt(target)} ${main.unit}`]),
          ].join(', ')}
        >
          {main.ticks.map((v) => (
            <line key={v} className="trace-grid" x1={0} x2={100} y1={main.y(v)} y2={main.y(v)} />
          ))}
          <line className="trace-base" x1={0} x2={100} y1={100} y2={100} />
          {drawn.map(({ label, filled, area, colour }) =>
            filled ? <path key={label} className="trace-area" d={area} fill={colour} /> : null,
          )}
          {target == null ? null : (
            <line
              className="trace-target"
              x1={0}
              x2={100}
              y1={main.y(target)}
              y2={main.y(target)}
            />
          )}
          {drawn.map(({ label, planned, line, colour }) => (
            <path
              key={label}
              className={planned ? 'trace-line planned' : 'trace-line'}
              d={line}
              stroke={colour}
            />
          ))}
        </svg>
        {target == null ? null : (
          <span
            className="trace-target-label"
            style={{ top: `${main.y(target)}%` }}
            aria-hidden="true"
          >
            Target
          </span>
        )}
        {markS != null ? <span className="trace-mark" style={{ left: left(markS) }} /> : null}
        {at != null ? <span className="trace-cursor" style={{ left: left(at) }} /> : null}
      </div>
      <div className="trace-ticks" aria-hidden="true">
        {timeTicks(span).map((t) => (
          <span
            key={t}
            style={{ left: left(t) }}
            data-edge={t === 0 ? 'start' : t / span > 0.94 ? 'end' : undefined}
          >
            {t}s
          </span>
        ))}
      </div>
    </div>
  );
}
