// Suggests one change at a time: changing two things at once teaches nothing.
// Dials in toward the recipe the shot was pulled to, and moves away from it only in small steps.

import type { RoastLevel } from './types.ts';

export interface ShotLike {
  doseG: number;
  yieldG: number;
  shotTimeS: number;
  preInfusionS?: number | null;
  tasteBalance?: number | null; // -2 sour … 0 balanced … +2 bitter
  rating?: number | null;
  // The saved profile's ratio and run time, when the shot was pulled on one.
  profileRatio?: number | null;
  profileDurationS?: number | null;
  coffeeRoastLevel?: RoastLevel | null;
}

export type SuggestionDirection = 'finer' | 'coarser' | 'hold' | 'more-yield' | 'less-yield';

export interface Suggestion {
  direction: SuggestionDirection;
  // Suggested move in native grinder units, when the direction is a grind change.
  steps: number;
  // The ratio to pull next, when the direction is a yield change. Rounded as the headline shows it.
  targetRatio?: number;
  headline: string;
  reason: string;
  confidence: 'low' | 'medium' | 'high';
}

type Confidence = Suggestion['confidence'];

// The recipe a shot is dialed in toward: its profile's, else the user's own from well-rated shots.
export interface Recipe {
  ratio: number;
  // Expected shot time in seconds, when the recipe gives one.
  timeS: number | null;
  source: 'profile' | 'history';
}

// A coffee counts as dialed in once this many shots have each rated at least this well.
export const DIALED_IN_MIN_SHOTS = 3;
export const DIALED_IN_MIN_RATING = 4;

export const isDialedIn = (wellRatedShots: number | null | undefined) =>
  (wellRatedShots ?? 0) >= DIALED_IN_MIN_SHOTS;

export const ratioOf = (s: ShotLike) => s.yieldG / s.doseG;
// To one decimal, with a whole ratio left whole: 1:2, 1:2.5.
export const formatRatio = (ratio: number) => `1:${ratio.toFixed(1).replace(/\.0$/, '')}`;
// Grams of liquid per second, excluding pre-infusion.
export const flowRate = (s: ShotLike) =>
  s.yieldG / Math.max(1, s.shotTimeS - (s.preInfusionS ?? 0));

// Fewer well-rated shots than this are not yet a recipe; only the latest few count.
const ESTABLISHED_MIN_SHOTS = 2;
const HISTORY_MAX = 10;

// Expected shot time when no recipe gives one. Darker roasts extract faster.
const ROAST_TIME_S: Record<RoastLevel, number> = {
  light: 30,
  'medium-light': 29,
  medium: 28,
  'medium-dark': 27,
  dark: 26,
};

// How far yield may move from the recipe before the grind is the better lever, as a share of the
// recipe's ratio. Light roasts take longer ratios well; dark roasts turn harsh quickly.
const ROAST_YIELD_MARGIN: Record<RoastLevel, number> = {
  light: 0.25,
  'medium-light': 0.2,
  medium: 0.15,
  'medium-dark': 0.12,
  dark: 0.1,
};

// One yield step, as a share of the ratio, so a 1:1.5 shot moves as gently as a 1:2.5 one.
const YIELD_STEP = 0.08;
// The time window either side of the target, as a share of it. About ±5 s at 28 s.
const TIME_TOLERANCE = 0.18;

const round1 = (n: number) => Math.round(n * 10) / 10;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// `earlier` holds the same coffee's previous shots, newest first.
export function intendedRecipe(s: ShotLike, earlier: readonly ShotLike[] = []): Recipe | null {
  if (s.profileRatio) {
    return { ratio: s.profileRatio, timeS: s.profileDurationS ?? null, source: 'profile' };
  }
  const good = earlier.slice(0, HISTORY_MAX).filter((e) => (e.rating ?? 0) >= DIALED_IN_MIN_RATING);
  if (good.length < ESTABLISHED_MIN_SHOTS) return null;
  return {
    ratio: median(good.map(ratioOf)),
    timeS: median(good.map((e) => e.shotTimeS)),
    source: 'history',
  };
}

// The shots of the same coffee pulled before this one, newest first.
export function earlierShots<T extends { id: string; coffeeId: string | null; brewedAt: string }>(
  shot: T,
  list: readonly T[],
): T[] {
  if (shot.coffeeId == null) return [];
  return list
    .filter((o) => o.id !== shot.id && o.coffeeId === shot.coffeeId && o.brewedAt < shot.brewedAt)
    .sort((a, b) => b.brewedAt.localeCompare(a.brewedAt));
}

type Taste = -1 | 0 | 1;
const tasteOf = (balance: number | null | undefined): Taste =>
  balance == null ? 0 : balance <= -1 ? -1 : balance >= 1 ? 1 : 0;

// What changed since the previous shot, when it tasted the same way: the lever already tried.
function leverTried(s: ShotLike, earlier: readonly ShotLike[], taste: Taste) {
  const prev = earlier[0];
  if (!prev || taste === 0 || tasteOf(prev.tasteBalance) !== taste) return null;
  // A different profile is a new recipe, not an adjustment that failed.
  if ((prev.profileRatio ?? null) !== (s.profileRatio ?? null)) return null;
  // Sour wants more yield or a slower shot; bitter wants less or a faster one.
  if ((ratioOf(s) - ratioOf(prev)) * -taste >= 0.05) return 'yield';
  if ((s.shotTimeS - prev.shotTimeS) * -taste >= 2) return 'grind';
  return null;
}

const lower = (c: Confidence): Confidence => (c === 'high' ? 'medium' : 'low');

// The shot times the coach reads as on target: the recipe's time, else the usual for the roast.
export interface TimeWindow {
  targetS: number;
  toleranceS: number;
  // True when no recipe gave a time.
  guessed: boolean;
}

export function timeWindow(s: ShotLike, earlier: readonly ShotLike[] = []): TimeWindow {
  const recipeTimeS = intendedRecipe(s, earlier)?.timeS ?? null;
  const targetS = Math.round(recipeTimeS ?? ROAST_TIME_S[s.coffeeRoastLevel ?? 'medium']);
  return {
    targetS,
    toleranceS: Math.max(3, targetS * TIME_TOLERANCE),
    guessed: recipeTimeS == null,
  };
}

export const isOnTime = (s: ShotLike, w: TimeWindow) =>
  Math.abs(s.shotTimeS - w.targetS) <= w.toleranceS;

export function suggestNextShot(s: ShotLike, earlier: readonly ShotLike[] = []): Suggestion {
  const ratio = ratioOf(s);
  const t = s.shotTimeS;
  const taste = s.tasteBalance ?? null;
  const roast = s.coffeeRoastLevel ?? 'medium';
  const recipe = intendedRecipe(s, earlier);

  const {
    targetS: targetTimeS,
    toleranceS: tolerance,
    guessed: timeGuessed,
  } = timeWindow(s, earlier);
  const fast = t < targetTimeS - tolerance;
  const slow = t > targetTimeS + tolerance;
  // A guessed target time only backs a strong call when the shot is far outside it.
  const timeSure = (c: Confidence) =>
    timeGuessed && Math.abs(t - targetTimeS) <= 2 * tolerance ? lower(c) : c;
  const timeLabel =
    recipe?.source === 'profile' && !timeGuessed
      ? `the profile's ${targetTimeS}s`
      : recipe?.source === 'history'
        ? `your usual ${targetTimeS}s`
        : s.coffeeRoastLevel
          ? `about ${targetTimeS}s for a ${roast} roast`
          : `about ${targetTimeS}s`;

  if (fast && taste !== null && taste <= -1) {
    return {
      direction: 'finer',
      steps: 2,
      headline: 'Go finer — 2 steps',
      reason: `${t}s at ${formatRatio(ratio)} is running fast and it tasted sour. Both point the same way: under-extracted.`,
      confidence: timeSure('high'),
    };
  }
  if (slow && taste !== null && taste >= 1) {
    return {
      direction: 'coarser',
      steps: 2,
      headline: 'Go coarser — 2 steps',
      reason: `${t}s is slow and the cup read bitter. You are pulling past the sweet spot.`,
      confidence: timeSure('high'),
    };
  }
  if (fast) {
    return {
      direction: 'finer',
      steps: 1,
      headline: 'Go finer — 1 step',
      reason: `${t}s is ${round1(targetTimeS - t)}s short of ${timeLabel}. Tighten the grind before touching anything else.`,
      confidence: timeSure('medium'),
    };
  }
  if (slow) {
    return {
      direction: 'coarser',
      steps: 1,
      headline: 'Go coarser — 1 step',
      reason: `${t}s is ${round1(t - targetTimeS)}s past ${timeLabel}. Open the grind up a step.`,
      confidence: timeSure('medium'),
    };
  }

  const off = tasteOf(taste);
  if (off !== 0) {
    const sour = off === -1;
    const grind = sour ? 'finer' : 'coarser';
    const tried = leverTried(s, earlier, off);
    if (tried === 'yield') {
      return {
        direction: grind,
        steps: 1,
        headline: `Go ${grind} — 1 step`,
        reason: `The last shot was ${sour ? 'longer' : 'shorter'} and this one still tasted ${sour ? 'sour' : 'bitter'}. Change the grind instead of the yield.`,
        confidence: 'medium',
      };
    }

    // Toward the recipe first, then one small step past wherever the shot landed.
    const ref = recipe?.ratio ?? ratio;
    const step = Math.max(0.1, round1(ref * YIELD_STEP));
    const next = round1(
      sour ? Math.max(ratio + step, ref) : Math.max(1, Math.min(ratio - step, ref)),
    );
    // A grind change that did not fix the taste earns the yield more room.
    const margin = ROAST_YIELD_MARGIN[roast] * (tried === 'grind' ? 2 : 1);
    const recipeLabel =
      recipe?.source === 'profile'
        ? `the profile's ${formatRatio(ref)}`
        : `your usual ${formatRatio(ref)}`;
    const tooFar = sour ? next > ref * (1 + margin) + 1e-9 : next < ref * (1 - margin) - 1e-9;
    // Near 1:1 there is no shorter shot left to pull.
    const noShorter = !sour && next > ratio - 0.05;
    if ((recipe && tooFar) || noShorter) {
      return {
        direction: grind,
        steps: 1,
        headline: `Go ${grind} — 1 step`,
        reason: noShorter
          ? `${formatRatio(ratio)} is about as short as a shot goes. Grind coarser to extract less at the same yield.`
          : `${formatRatio(next)} would take it well ${sour ? 'past' : 'short of'} ${recipeLabel}. ${sour ? 'Grind finer to extract more' : 'Grind coarser to extract less'} at the same yield.`,
        confidence: 'medium',
      };
    }

    const grams = round1(s.doseG * next);
    const toward = recipe
      ? Math.abs(next - ref) < 0.05
        ? ` That is ${recipeLabel}.`
        : ` A small step from ${recipeLabel}.`
      : '';
    const afterGrind =
      tried === 'grind' ? ' The grind change did not fix it, so move the yield.' : '';
    return sour
      ? {
          direction: 'more-yield',
          steps: 0,
          targetRatio: next,
          headline: `Pull longer — try ${formatRatio(next)}`,
          reason: `Time is on target but it tasted sour. Run it to ${grams} g.${toward}${afterGrind}`,
          confidence: recipe ? 'medium' : 'low',
        }
      : {
          direction: 'less-yield',
          steps: 0,
          targetRatio: next,
          headline: `Cut it shorter — try ${formatRatio(next)}`,
          reason: `Time is on target but it tasted bitter. Stop it at ${grams} g.${toward}${afterGrind}`,
          confidence: recipe ? 'medium' : 'low',
        };
  }

  return {
    direction: 'hold',
    steps: 0,
    headline: 'Hold this setting',
    reason: `${t}s at ${formatRatio(ratio)} is inside the window. Pull it again and see if it repeats.`,
    confidence: taste === null ? 'low' : 'high',
  };
}
