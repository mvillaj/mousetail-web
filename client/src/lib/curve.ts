import { totalDurationS, type Es1Profile, type Es1Stage } from '@brewlab/shared';

// Drawn as Fellow's app draws it: steps become short slopes with rounded corners, which never overshoot the lines they join.

interface Segment {
  from: number;
  to: number;
  a: number;
  b: number;
}

// Half the time a smooth transition takes to move between stages, in seconds.
const EDGE_S = 1.2;
// The same under "Fast" transitions: the machine moves straight to the next pressure.
const FAST_EDGE_S = 0.3;
// Time to rise from 0 bar at the start of the shot.
const START_S = 2;

// A stage's line, held at its end values outside it so a ramp never extrapolates past them.
function lineAt(s: Segment, t: number) {
  const d = s.to - s.from;
  const u = d ? Math.min(1, Math.max(0, (t - s.from) / d)) : 0;
  return s.a + (s.b - s.a) * u;
}

export type CurveProfile = Pick<Es1Profile, 'stages'> &
  Partial<Pick<Es1Profile, 'transition'>> & {
    // Set on a curve part-way between two transitions, in place of `transition`'s own length.
    edgeS?: number;
  };

const edgeOf = (p: CurveProfile) => p.edgeS ?? (p.transition === 'fast' ? FAST_EDGE_S : EDGE_S);

export interface CurvePoint {
  t: number;
  bar: number;
}

// Unrounded corners: from 0 bar, along each stage, and across each edge for the transition's length.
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
  const edgeS = edgeOf(profile);
  const start = Math.min(START_S, span(segs[0]) * 0.5);

  const pts: CurvePoint[] = [
    { t: 0, bar: 0 },
    { t: start, bar: lineAt(segs[0], start) },
  ];
  for (let i = 1; i < segs.length; i++) {
    const prev = segs[i - 1];
    const next = segs[i];
    // A stage starting where the last ended needs no transition, just one rounded corner.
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

// Pressure in bar at any second of the shot, along the curve's straight lines.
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

// Each corner takes at most half of either line, so corners never overlap.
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

// SVG line and area paths for the curve, with the caller's scales and corner radius.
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

type StagePair =
  | { from: Es1Stage; to: Es1Stage }
  | { from?: undefined; to: Es1Stage }
  | { from: Es1Stage; to?: undefined };

// The stages of both profiles in one order: the same stage paired, one only in either on its own.
// Reordered stages, or a different profile's, share no order to merge by, so they pair by position. So
// do repeated ids, which a saved profile may hold.
function pairStages(from: Es1Stage[], to: Es1Stage[]): StagePair[] {
  const fromIds = from.map((s) => s.id);
  const toIds = to.map((s) => s.id);
  const kept = fromIds.filter((id) => toIds.includes(id));
  const keptInTo = toIds.filter((id) => fromIds.includes(id));
  const sameOrder = kept.length === keptInTo.length && kept.every((id, i) => id === keptInTo[i]);
  if (!kept.length || !sameOrder || new Set(kept).size < kept.length) {
    const shared = Math.min(from.length, to.length);
    return [
      ...to.slice(0, shared).map((t, i) => ({ from: from[i], to: t })),
      // Its id may already be on a stage paired above.
      ...from.slice(shared).map((s) => ({ from: { ...s, id: `${s.id}-leaving` } })),
      ...to.slice(shared).map((t) => ({ to: t })),
    ];
  }
  const pairs: StagePair[] = [];
  let next = 0;
  for (const s of from) {
    const match = to.findIndex((t) => t.id === s.id);
    if (match < 0) {
      pairs.push({ from: s });
      continue;
    }
    for (; next < match; next++) pairs.push({ to: to[next] });
    pairs.push({ from: s, to: to[match] });
    next = match + 1;
  }
  return [...pairs, ...to.slice(next).map((t) => ({ to: t }))];
}

// A stage as it is before it is added or after it is removed: no time, at the pressure beside it, so
// it opens out of the curve and closes into it.
function collapsed(stage: Es1Stage, before?: Es1Stage, after?: Es1Stage): Es1Stage {
  const bar = before?.endPressureBar ?? after?.pressureBar ?? stage.pressureBar;
  return { ...stage, durationS: 0, pressureBar: bar, endPressureBar: bar };
}

// The curve `u` of the way from one profile to another, 0 to 1.
export function curveBetween(from: CurveProfile, to: CurveProfile, u: number): CurveProfile {
  if (u >= 1) return to;
  const mix = (a: number, b: number) => a + (b - a) * u;
  const pairs = pairStages(from.stages, to.stages);
  const stages = pairs.map((pair, i): Es1Stage => {
    const beside = (side: 'from' | 'to') => {
      const before = pairs.slice(0, i).findLast((p) => p[side])?.[side];
      const after = pairs.slice(i + 1).find((p) => p[side])?.[side];
      return [before, after] as const;
    };
    const a = pair.from ?? collapsed(pair.to, ...beside('from'));
    const b = pair.to ?? collapsed(pair.from, ...beside('to'));
    return {
      ...b,
      durationS: mix(a.durationS, b.durationS),
      pressureBar: mix(a.pressureBar, b.pressureBar),
      endPressureBar: mix(a.endPressureBar, b.endPressureBar),
      flowLimitMlS: mix(a.flowLimitMlS, b.flowLimitMlS),
    };
  });
  return { stages, edgeS: mix(edgeOf(from), edgeOf(to)) };
}
