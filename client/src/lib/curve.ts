import { totalDurationS, type Es1Profile } from '@brewlab/shared';

/**
 * A profile is written as straight lines with steps at the stage edges, but the
 * pump can't jump from 3 to 9 bar in no time, so a chart drawn that way shows a
 * shot no machine pulls. The curve is drawn as Fellow's app draws it: each step
 * becomes a short straight rise or fall, and every corner is rounded off by the
 * same radius on screen. A rounded corner stays between the two lines it joins,
 * so the curve never overshoots them: a 9 bar stage still peaks at 9 bar.
 */

interface Segment {
  from: number;
  to: number;
  a: number;
  b: number;
}

/** Half the time a smooth transition takes to move between stages, in seconds. */
const EDGE_S = 1.2;
/** The same under "Fast" transitions: the machine moves straight to the next pressure. */
const FAST_EDGE_S = 0.3;
/** Time to rise from 0 bar at the start of the shot. */
const START_S = 2;

/** A stage's line, held at its end values outside it so a ramp never extrapolates past them. */
function lineAt(s: Segment, t: number) {
  const d = s.to - s.from;
  const u = d ? Math.min(1, Math.max(0, (t - s.from) / d)) : 0;
  return s.a + (s.b - s.a) * u;
}

type CurveProfile = Pick<Es1Profile, 'stages'> & Partial<Pick<Es1Profile, 'transition'>>;

export interface CurvePoint {
  t: number;
  bar: number;
}

/**
 * The corners of the curve before rounding, in seconds and bar: from 0 bar,
 * up to the first stage, along each stage, and across each edge by a straight
 * line as long as the transition takes.
 */
export function pressureCorners(profile: CurveProfile): CurvePoint[] {
  const segs: Segment[] = [];
  let cursor = 0;
  for (const st of profile.stages) {
    if (st.durationS <= 0) continue;
    segs.push({ from: cursor, to: cursor + st.durationS, a: st.pressureBar, b: st.endPressureBar });
    cursor += st.durationS;
  }
  if (!segs.length) return [];

  const span = (s: Segment) => s.to - s.from;
  const edgeS = profile.transition === 'fast' ? FAST_EDGE_S : EDGE_S;
  const start = Math.min(START_S, span(segs[0]) * 0.5);

  const pts: CurvePoint[] = [
    { t: 0, bar: 0 },
    { t: start, bar: lineAt(segs[0], start) },
  ];
  for (let i = 1; i < segs.length; i++) {
    const prev = segs[i - 1];
    const next = segs[i];
    // A stage that starts where the last one ended (a ramp down off its
    // step) needs no transition: one corner, rounded where they meet.
    if (prev.b === next.a) {
      pts.push({ t: next.from, bar: next.a });
      continue;
    }
    // Kept inside both stages, so a short stage still shows its level.
    const half = Math.min(edgeS, span(prev) * 0.35, span(next) * 0.35);
    const before = { t: next.from - half, bar: lineAt(prev, next.from - half) };
    const after = { t: next.from + half, bar: lineAt(next, next.from + half) };
    pts.push(before, after);
  }
  const last = segs[segs.length - 1];
  pts.push({ t: last.to, bar: last.b });
  return pts;
}

/** Pressure in bar at any second of the shot, along the curve's straight lines. */
export function pressureAt(profile: CurveProfile): (t: number) => number {
  const pts = pressureCorners(profile);
  if (!pts.length) return () => 0;
  return (t: number) => {
    const i = pts.findIndex((p) => p.t >= t);
    if (i <= 0) return i === 0 ? pts[0].bar : pts[pts.length - 1].bar;
    const a = pts[i - 1];
    const b = pts[i];
    return a.bar + (b.bar - a.bar) * ((t - a.t) / (b.t - a.t || 1));
  };
}

interface XY {
  x: number;
  y: number;
}

/**
 * A polyline with every inner corner rounded by `radius`, in the caller's
 * units. Each corner takes at most half of either line it joins, so two
 * corners never overlap on a short line.
 */
export function roundedPath(points: XY[], radius: number) {
  if (!points.length) return '';
  const f = (n: number) => n.toFixed(2);
  let d = `M${f(points[0].x)},${f(points[0].y)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1];
    const p = points[i];
    const b = points[i + 1];
    const inLen = Math.hypot(p.x - a.x, p.y - a.y);
    const outLen = Math.hypot(b.x - p.x, b.y - p.y);
    const r = Math.min(radius, inLen / 2, outLen / 2);
    if (!r) {
      d += ` L${f(p.x)},${f(p.y)}`;
      continue;
    }
    const s = { x: p.x - ((p.x - a.x) / inLen) * r, y: p.y - ((p.y - a.y) / inLen) * r };
    const e = { x: p.x + ((b.x - p.x) / outLen) * r, y: p.y + ((b.y - p.y) / outLen) * r };
    d += ` L${f(s.x)},${f(s.y)} Q${f(p.x)},${f(p.y)} ${f(e.x)},${f(e.y)}`;
  }
  const end = points[points.length - 1];
  return `${d} L${f(end.x)},${f(end.y)}`;
}

/** SVG line and area paths for the curve, with the caller's scales and corner radius. */
export function smoothPressurePaths(
  profile: CurveProfile,
  x: (t: number) => number,
  y: (bar: number) => number,
  radius = 18,
) {
  const corners = pressureCorners(profile);
  if (!corners.length) {
    const flat = `M${x(0).toFixed(2)},${y(0).toFixed(2)} L${x(Math.max(1, totalDurationS(profile))).toFixed(2)},${y(0).toFixed(2)}`;
    return { line: flat, area: '' };
  }
  const line = roundedPath(
    corners.map((c) => ({ x: x(c.t), y: y(c.bar) })),
    radius,
  );
  const last = corners[corners.length - 1];
  const area = `${line} L${x(last.t).toFixed(2)},${y(0).toFixed(2)} L${x(0).toFixed(2)},${y(0).toFixed(2)} Z`;
  return { line, area };
}
