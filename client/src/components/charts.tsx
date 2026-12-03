import { ES1_LIMITS, totalDurationS, type Es1Profile, type Es1Stage } from '@brewlab/shared';
import type { Shot } from '@brewlab/shared';
import { relativeDate } from '../lib/format';
import { smoothPressurePaths } from '../lib/curve';

const STAGE_COLOUR: Record<Es1Stage['kind'], string> = {
  preinfusion: 'var(--stage-pre)',
  infusion: 'var(--stage-infusion)',
  rampdown: 'var(--stage-ramp)',
};

/** What each stage is called on screen; a stage's own label wins where it has one. */
const STAGE_NAME: Record<Es1Stage['kind'], string> = {
  preinfusion: 'Pre-infusion',
  infusion: 'Infusion',
  rampdown: 'Ramp down',
};

export { STAGE_COLOUR, STAGE_NAME };

/** Room around the plot: axis labels sit outside it unless the chart is bare. */
const CURVE_PAD = { top: 14, right: 46, bottom: 26, left: 34 };
const BARE_PAD = { top: 14, right: 0, bottom: 2, left: 0 };

/**
 * Where a pressure sits on a curve `height` units tall, as a fraction from the
 * top, so labels drawn outside a bare chart can line up with its grid.
 */
export function curveBarFraction(bar: number, height = 220) {
  const pad = BARE_PAD;
  return (
    (height - pad.bottom - (bar / ES1_LIMITS.pressureBar.max) * (height - pad.top - pad.bottom)) /
    height
  );
}

/** Round seconds for the time axis: at most five intervals, never 41s or 83s. */
export function timeTicks(total: number) {
  const step = [5, 10, 15, 20, 30, 60, 120, 240, 480].find((s) => total / s <= 5) ?? 600;
  const ticks: number[] = [];
  for (let t = 0; t <= total + 1e-9; t += step) ticks.push(t);
  return ticks;
}

/**
 * The shot as the machine will run it: pressure against time, with each phase
 * shaded in its own colour. The dashed line is pre-infusion's fill-flow limit,
 * the only flow a profile sets, so it spans pre-infusion and nothing else. Joins
 * between phases follow the profile's transition: eased, or nearly straight.
 */
export function ProfileCurve({
  profile,
  height = 220,
  width = 720,
  bare = false,
}: {
  profile: Es1Profile;
  height?: number;
  /** Narrower boxes render the same 9-unit labels larger, for charts drawn small. */
  width?: number;
  /**
   * Plot edge to edge with no axis labels, so rows below can line up with its
   * time axis. The caller draws the labels at the size it wants (see
   * curveBarFraction and timeTicks); text inside a stretched chart would shrink.
   */
  bare?: boolean;
}) {
  const W = width;
  const H = height;
  const pad = bare ? BARE_PAD : CURVE_PAD;
  const total = Math.max(1, totalDurationS(profile));
  const maxBar = ES1_LIMITS.pressureBar.max;
  const maxFlow = ES1_LIMITS.flowMlS.max;

  const x = (t: number) => pad.left + (t / total) * (W - pad.left - pad.right);
  const y = (bar: number) => H - pad.bottom - (bar / maxBar) * (H - pad.top - pad.bottom);
  const yFlow = (f: number) => H - pad.bottom - (f / maxFlow) * (H - pad.top - pad.bottom);

  // Pressure is drawn with rounded corners, as the pump runs it; the flow ceiling stays a step,
  // because a limit is exactly what the profile says.
  const { line, area } = smoothPressurePaths(profile, x, y);
  const pre = profile.stages[0]?.kind === 'preinfusion' ? profile.stages[0] : null;

  const bands: { stage: (typeof profile.stages)[number]; from: number; to: number }[] = [];
  for (const s of profile.stages) {
    const from = bands.at(-1)?.to ?? 0;
    bands.push({ stage: s, from, to: from + s.durationS });
  }

  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Pressure profile">
      <defs>
        <linearGradient id="crema-fill" x1="0" y1="0" x2="0" y2="1">
          <stop
            offset="0%"
            stopColor="var(--chart-pressure)"
            stopOpacity="var(--chart-area-opacity)"
          />
          <stop offset="100%" stopColor="var(--chart-pressure)" stopOpacity="0.02" />
        </linearGradient>
      </defs>

      {[0, 3, 6, 9].map((bar) => (
        <g key={bar}>
          <line className="grid-line" x1={pad.left} y1={y(bar)} x2={W - pad.right} y2={y(bar)} />
          {/* The time axis's 0s already marks the origin. */}
          {bar && !bare ? (
            <text x={pad.left - 7} y={y(bar) + 3} textAnchor="end">
              {bar}
            </text>
          ) : null}
        </g>
      ))}

      {bands.map((b, i) => (
        <g key={b.stage.id ?? i}>
          <rect
            className="chart-band"
            x={x(b.from)}
            y={pad.top}
            width={Math.max(0, x(b.to) - x(b.from))}
            height={H - pad.top - pad.bottom}
            fill={STAGE_COLOUR[b.stage.kind]}
          />
          {i > 0 ? (
            <line
              className="grid-line"
              x1={x(b.from)}
              y1={pad.top}
              x2={x(b.from)}
              y2={H - pad.bottom}
              strokeDasharray="2 3"
            />
          ) : null}
        </g>
      ))}

      <path className="chart-fade" d={area} fill="url(#crema-fill)" />
      {pre ? (
        <line
          className="chart-fade"
          x1={x(0)}
          x2={x(pre.durationS)}
          y1={yFlow(pre.flowLimitMlS)}
          y2={yFlow(pre.flowLimitMlS)}
          stroke="var(--cool)"
          strokeWidth="1.4"
          strokeDasharray="4 3"
          strokeOpacity="0.75"
        />
      ) : null}
      <path
        className="chart-draw"
        pathLength={1}
        d={line}
        fill="none"
        stroke="var(--chart-pressure)"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />

      <line
        className="axis"
        x1={pad.left}
        y1={H - pad.bottom}
        x2={W - pad.right}
        y2={H - pad.bottom}
      />
      {bare
        ? null
        : timeTicks(total).map((t) => (
            <text key={t} x={x(t)} y={H - pad.bottom + 14} textAnchor="middle">
              {t}s
            </text>
          ))}

      {bare ? null : (
        <>
          <text x={W - pad.right + 6} y={y(maxBar) + 4} fill="var(--chart-pressure)">
            bar
          </text>
          {pre ? (
            <text x={W - pad.right + 6} y={yFlow(maxFlow) + 4} dy="1.3em" fill="var(--cool)">
              ml/s
            </text>
          ) : null}
        </>
      )}
    </svg>
  );
}

/** The profile's shape and nothing else, small enough to sit beside its name. */
export function ProfileShape({ profile }: { profile: Es1Profile }) {
  const W = 112;
  const H = 30;
  const total = Math.max(1, totalDurationS(profile));
  const x = (t: number) => (t / total) * W;
  const y = (bar: number) => H - 2 - (bar / ES1_LIMITS.pressureBar.max) * (H - 4);
  const { line } = smoothPressurePaths(profile, x, y, 4);
  return (
    <svg className="profile-shape" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <path
        d={line}
        fill="none"
        stroke="var(--chart-pressure)"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * The dial-in story for one coffee: shot time over successive pulls, with the
 * target window shaded and each point coloured by how it tasted.
 */
export function DialInChart({ shots, targetS = 28 }: { shots: Shot[]; targetS?: number }) {
  const ordered = [...shots].sort((a, b) => a.brewedAt.localeCompare(b.brewedAt));
  if (ordered.length < 2) return null;

  const W = 720;
  const H = 200;
  const pad = { top: 14, right: 16, bottom: 30, left: 34 };
  const times = ordered.map((s) => s.shotTimeS);
  const lo = Math.min(...times, targetS - 8) - 2;
  const hi = Math.max(...times, targetS + 8) + 2;

  const x = (i: number) =>
    pad.left + (i / Math.max(1, ordered.length - 1)) * (W - pad.left - pad.right);
  const y = (t: number) => H - pad.bottom - ((t - lo) / (hi - lo)) * (H - pad.top - pad.bottom);

  const path = ordered
    .map((s, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(s.shotTimeS).toFixed(1)}`)
    .join(' ');
  const colour = (s: Shot) =>
    s.rating == null
      ? 'var(--text-faint)'
      : s.rating >= 4
        ? 'var(--good)'
        : s.rating >= 3
          ? 'var(--warn)'
          : 'var(--bad)';

  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Shot time history">
      <rect
        className="chart-target"
        x={pad.left}
        y={y(targetS + 4)}
        width={W - pad.left - pad.right}
        height={Math.max(0, y(targetS - 4) - y(targetS + 4))}
        fill="var(--good)"
      />
      <line
        className="grid-line"
        x1={pad.left}
        y1={y(targetS)}
        x2={W - pad.right}
        y2={y(targetS)}
        strokeDasharray="3 4"
      />
      <text x={W - pad.right} y={y(targetS) - 5} textAnchor="end" fill="var(--good)">
        {targetS}s target
      </text>

      <path
        className="chart-draw"
        pathLength={1}
        d={path}
        fill="none"
        stroke="var(--text-dim)"
        strokeWidth="1.5"
        opacity="0.55"
      />
      {ordered.map((s, i) => (
        <g key={s.id}>
          <circle
            className="chart-dot"
            style={{ animationDelay: `${0.35 + (i / ordered.length) * 0.5}s` }}
            cx={x(i)}
            cy={y(s.shotTimeS)}
            r="5"
            fill={colour(s)}
            stroke="var(--surface)"
            strokeWidth="1.5"
          >
            <title>{`${relativeDate(s.brewedAt)} · ${s.shotTimeS}s · ${s.rating ?? '–'}★${
              s.grindSetting != null ? ` · grind ${s.grindSetting}` : ''
            }`}</title>
          </circle>
        </g>
      ))}

      <line
        className="axis"
        x1={pad.left}
        y1={H - pad.bottom}
        x2={W - pad.right}
        y2={H - pad.bottom}
      />
      {[lo, (lo + hi) / 2, hi].map((t) => (
        <text key={t} x={pad.left - 7} y={y(t) + 3} textAnchor="end">
          {Math.round(t)}s
        </text>
      ))}
      <text x={pad.left} y={H - 8}>
        {relativeDate(ordered[0].brewedAt)}
      </text>
      <text x={W - pad.right} y={H - 8} textAnchor="end">
        {relativeDate(ordered[ordered.length - 1].brewedAt)}
      </text>
    </svg>
  );
}

/** A tiny inline bar for a value inside a known range. */
export function Meter({
  value,
  min,
  max,
  colour = 'var(--action)',
}: {
  value: number;
  min: number;
  max: number;
  colour?: string;
}) {
  const pct = Math.max(0, Math.min(1, (value - min) / (max - min))) * 100;
  return (
    <div className="meter">
      <span style={{ width: `${pct}%`, background: colour }} />
    </div>
  );
}
