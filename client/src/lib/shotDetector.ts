import { SHOT_CURVE_STEP_S } from '@brewlab/shared';

export interface ScaleShot {
  yieldG: number;
  // First drips to the machine stopping. The scale can't see the shot's start, so this is not the shot time.
  pourS: number;
  // When the first drips fell, on the readings' clock. The same pour reported again has the same one.
  startedAt: number;
  // Every SHOT_CURVE_STEP_S from `startedAt`, on past the stop to the last drips.
  weightsG: number[];
}

interface Sample {
  t: number;
  g: number;
}

export interface ShotDetector {
  readonly pouring: boolean;
  // The pour under way, as `ScaleShot` has it. Null when none is.
  pourSoFar(): Pick<ScaleShot, 'startedAt' | 'weightsG'> | null;
  // Takes each reading in turn, with its time in ms. Answers with the shot once it is over.
  add(t: number, g: number): ScaleShot | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

// Espresso never lands this fast, so it is a cup, a hand or a tare.
const HANDLING_G_PER_S = 10;
const HANDLING_MIN_G = 1;
const POUR_STARTS_G = 0.5;
const LIFTED_G = 2;
// A cup back at its weight this soon was nudged, or lifted for a moment, and the pour goes on.
const BUMP_MS = 2000;
// The most that lands meanwhile. Faster than any espresso.
const BUMP_G_PER_S = 5;
const RATE_WINDOW_MS = 500;
const SETTLED_MS = 1500;
const RESETTLED_MS = 3000;
// A pour that stalls and picks up again this soon is still the same shot.
const RESUME_MS = 30_000;
// A few drips and then this long without any is a soak, not the pour.
const STALLED_MS = 15_000;
// Less than this is beans, a rinse or a drip. The most is what a shot can be saved with.
const SHOT_MIN_G = 10;
const SHOT_MAX_G = 200;
const SHOT_MIN_S = 8;

// The last sample at least `ms` before `t`.
const before = (trace: Sample[], t: number, ms: number) => trace.findLast((s) => s.t <= t - ms);

const rate = (from: Sample, to: Sample) => ((to.g - from.g) / (to.t - from.t)) * 1000;

// When the machine stopped: the last moment coffee still landed about as fast as just before.
function stopTime(trace: Sample[]): number {
  const flow = trace.flatMap((s) => {
    const recent = before(trace, s.t, RATE_WINDOW_MS);
    const earlier = before(trace, s.t, 3000) ?? trace[0];
    return recent ? [{ t: s.t, now: rate(recent, s), lately: rate(earlier, s) }] : [];
  });
  const peak = Math.max(...flow.map((f) => f.now));
  const last = flow.findLast((f) => f.now >= 0.6 * f.lately && f.now >= 0.3 * peak);
  return last?.t ?? trace[trace.length - 1].t;
}

// Readings come unevenly, and none are kept while a cup is nudged, so the gaps are filled in straight lines.
function evenly(trace: Sample[], empty: Sample): number[] {
  const stepMs = SHOT_CURVE_STEP_S * 1000;
  const end = trace[trace.length - 1];
  const weights: number[] = [];
  let next = 0;
  for (let i = 0; i <= Math.ceil((end.t - empty.t) / stepMs); i++) {
    const t = Math.min(end.t, empty.t + i * stepMs);
    while (trace[next].t < t) next++;
    const to = trace[next];
    const from = trace[next - 1] ?? empty;
    const g = to.t > from.t ? from.g + ((to.g - from.g) * (t - from.t)) / (to.t - from.t) : to.g;
    weights.push(Math.max(0, round1(g - empty.g)));
  }
  return weights;
}

// Finds a shot from weight alone, as the Mini sends nothing else that marks one.
export function createShotDetector(): ShotDetector {
  // The empty cup: its weight, and when it last weighed that.
  let rest: Sample | null = null;
  // Every sample since the first drips.
  let pour: Sample[] | null = null;
  let settledAt: number | null = null;
  let bumpedAt: number | null = null;
  // The weight of the early drips, while they soak.
  let soakG: number | null = null;
  let recent: Sample[] = [];

  function measure(trace: Sample[], empty: Sample): ScaleShot | null {
    const yieldG = round1(trace[trace.length - 1].g - empty.g);
    const pourS = (stopTime(trace) - empty.t) / 1000;
    const isShot = yieldG >= SHOT_MIN_G && yieldG <= SHOT_MAX_G && pourS >= SHOT_MIN_S;
    return isShot ? { yieldG, pourS, startedAt: empty.t, weightsG: evenly(trace, empty) } : null;
  }

  function reset(to: Sample | null) {
    rest = to;
    pour = null;
    settledAt = null;
    bumpedAt = null;
    soakG = null;
  }

  const pouring = () => pour != null && settledAt == null && soakG == null;

  return {
    get pouring() {
      return pouring();
    },

    pourSoFar() {
      if (!pour || !rest || !pouring()) return null;
      return { startedAt: rest.t, weightsG: evenly(pour, rest) };
    },

    add(t, g) {
      const now = { t, g };
      const last = recent.at(-1);
      const step = last ? Math.abs(g - last.g) : 0;
      const handled =
        last != null && step > Math.max(HANDLING_MIN_G, (HANDLING_G_PER_S * (t - last.t)) / 1000);
      if (handled) recent = [];
      recent = [...recent.filter((s) => s.t >= t - RESETTLED_MS - 1000), now];

      if (pour && rest) {
        const top = Math.max(...pour.map((s) => s.g));
        if (bumpedAt == null && (handled || g < top - LIFTED_G)) bumpedAt = t;
        if (bumpedAt != null) {
          const landed = POUR_STARTS_G + (BUMP_G_PER_S * (t - bumpedAt)) / 1000;
          if (g >= top - POUR_STARTS_G && g <= top + landed) bumpedAt = null;
          else if (t - bumpedAt < BUMP_MS) return null;
        }
        if (bumpedAt != null) {
          // The cup was lifted or the scale zeroed itself. What it weighed until then still counts.
          const full = pour.findLastIndex((s) => s.g === top);
          const shot = settledAt == null ? measure(pour.slice(0, full + 1), rest) : null;
          reset(null);
          return shot;
        }
        if (settledAt != null) {
          if (t - settledAt > RESUME_MS) reset(now);
          else {
            pour.push(now);
            if (g - (before(pour, settledAt, 0)?.g ?? g) >= POUR_STARTS_G) settledAt = null;
          }
          return null;
        }
        if (soakG != null) {
          if (g - soakG < POUR_STARTS_G) {
            // What dripped still counts towards the yield, but the pour is timed from where it picks up.
            rest = { t, g: Math.min(rest.g, g) };
            pour = [now];
            return null;
          }
          soakG = null;
        }
        pour.push(now);
        const earlier = before(pour, t, SETTLED_MS);
        if (earlier && g - earlier.g <= 0.1) {
          const shot = measure(pour, rest);
          if (shot) {
            settledAt = t;
            return shot;
          }
          const stalled = before(pour, t, STALLED_MS);
          if (stalled && g - stalled.g <= 0.1) soakG = g;
        }
        return null;
      }

      if (handled) rest = null;
      const steady = (ms: number) => {
        const earlier = before(recent, t, ms);
        return earlier != null && recent.every((s) => s.t < earlier.t || Math.abs(s.g - g) <= 0.05);
      };
      if (!rest) {
        if (steady(RATE_WINDOW_MS)) rest = now;
      } else if (g <= rest.g || steady(RESETTLED_MS)) {
        rest = now;
      } else if (g - rest.g >= POUR_STARTS_G) {
        const empty = rest;
        pour = [empty, ...recent.filter((s) => s.t > empty.t)];
      }
      return null;
    },
  };
}
