import { useState, type PointerEvent } from 'react';
import { fmt } from '../lib/format';
import type { TracePoint } from '../lib/scaleCurve';
import { timeTicks } from './charts';

export interface Trace {
  label: string;
  unit: string;
  // What it came to, shown until a moment is pointed at.
  summary: string;
  colour: string;
  points: TracePoint[];
  // The lines across it, the last at the top. Defaults to round numbers that hold its highest point.
  ticks?: number[];
  // Its scale reaches at least this, so a line still being drawn doesn't keep changing height.
  atLeast?: number;
  // Drawn dashed: asked for, not measured.
  planned?: boolean;
}

// Two or three round values above zero, the last at or above `max`.
function valueTicks(max: number): number[] {
  const step = [0.5, 1, 2, 5, 10, 20, 50].find((s) => max / s <= 3) ?? 100;
  const count = Math.max(1, Math.ceil(max / step));
  return Array.from({ length: count }, (_, i) => (i + 1) * step);
}

function valueAt(points: TracePoint[], t: number): number | null {
  if (!points.length || t < points[0].t || t > points[points.length - 1].t) return null;
  return points.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a), points[0]).v;
}

// Measures of one shot, each on its own scale, over one time axis. Pointing at a moment reads them all.
export default function Traces({
  traces,
  spanS,
  markS,
}: {
  traces: Trace[];
  spanS: number;
  // A moment marked down every trace.
  markS?: number;
}) {
  const [at, setAt] = useState<number | null>(null);
  const span = Math.max(1, spanS);
  const left = (t: number) => `${(t / span) * 100}%`;

  function point(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    if (!box.width) return;
    setAt(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * span);
  }

  return (
    <div className="traces">
      {traces.map(({ label, unit, summary, colour, points, atLeast = 0, planned, ...trace }) => {
        const ticks = trace.ticks ?? valueTicks(Math.max(atLeast, ...points.map((p) => p.v)));
        const top = ticks[ticks.length - 1];
        const y = (v: number) => 100 - (v / top) * 100;
        const now = at == null ? null : valueAt(points, at);
        const line = points
          .map((p, i) => `${i ? 'L' : 'M'}${((p.t / span) * 100).toFixed(2)},${y(p.v).toFixed(2)}`)
          .join(' ');
        return (
          <div key={label} className="trace">
            <p className="trace-head">
              <span className="trace-label">{label}</span>
              <span className="mono">
                {at == null
                  ? summary
                  : `${fmt(now)}${now == null ? '' : ` ${unit}`} at ${fmt(at, 0)} s`}
              </span>
            </p>
            <div className="trace-axis" aria-hidden="true">
              {ticks.map((v) => (
                <span key={v} style={{ top: `${y(v)}%` }}>
                  {v}
                </span>
              ))}
            </div>
            <div
              className="trace-plot"
              onPointerMove={point}
              onPointerDown={point}
              onPointerLeave={() => setAt(null)}
            >
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                role="img"
                aria-label={`${label}: ${summary}`}
              >
                {ticks.map((v) => (
                  <line key={v} className="trace-grid" x1={0} x2={100} y1={y(v)} y2={y(v)} />
                ))}
                <line className="trace-base" x1={0} x2={100} y1={100} y2={100} />
                <path
                  className={planned ? 'trace-line planned' : 'trace-line'}
                  d={line}
                  stroke={colour}
                />
              </svg>
              {markS != null ? <span className="trace-mark" style={{ left: left(markS) }} /> : null}
              {at != null ? <span className="trace-cursor" style={{ left: left(at) }} /> : null}
            </div>
          </div>
        );
      })}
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
