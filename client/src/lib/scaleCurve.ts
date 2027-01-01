import { totalDurationS, type ShotCurve } from '@brewlab/shared';
import { pressureAt } from './curve';

// The machine shows whole seconds, and the scale notices the stop a moment late.
export const POUR_SLACK_S = 1;

export interface TracePoint {
  t: number;
  v: number;
}

// Flow is read over this long. Over less, the scale's 0.1 g steps show as spikes.
const FLOW_WINDOW_S = 2;

// Grams a second at each weight, from the weights either side of it.
export function flowOf(weightsG: readonly number[], stepS: number): number[] {
  const reach = Math.round(FLOW_WINDOW_S / 2 / stepS);
  return weightsG.map((_, i) => {
    const from = Math.max(0, i - reach);
    const to = Math.min(weightsG.length - 1, i + reach);
    return to > from ? Math.max(0, (weightsG[to] - weightsG[from]) / ((to - from) * stepS)) : 0;
  });
}

// How the pour's start was placed on the shot's clock. It is never measured.
// - estimated: worked back from the shot time.
// - too-close: the times match but for rounding, so there is no start to work out.
// - not-aligned: the shot time is shorter than the pour, so it can't be this pour's.
export type PourStart = 'estimated' | 'too-close' | 'not-aligned';

export interface ScaleTraces {
  weight: TracePoint[];
  flow: TracePoint[];
  // Up to when the machine stopped, or all of it on its own clock when not aligned. Empty without a profile.
  pressure: TracePoint[];
  pourStart: PourStart;
  // Seconds from the machine's button to the pour. Zero unless estimated.
  pourFromS: number;
  spanS: number;
  // The pressure's own time axis. The same as `spanS` when aligned.
  planSpanS: number;
}

function placePour(pourS: number, shotTimeS: number): PourStart {
  if (Math.abs(shotTimeS - pourS) <= POUR_SLACK_S) return 'too-close';
  return shotTimeS > pourS ? 'estimated' : 'not-aligned';
}

// The scale can't see the machine's button pressed, so that is worked back from the time typed off
// the machine, taking both to stop together.
export function scaleTraces(curve: ShotCurve, shotTimeS: number): ScaleTraces {
  const { stepS, pourS, weightsG, plan } = curve;
  const pourStart = placePour(pourS, shotTimeS);
  const aligned = pourStart !== 'not-aligned';
  const pourFromS = pourStart === 'estimated' ? shotTimeS - pourS : 0;
  const onClock = (values: readonly number[]) =>
    values.map((v, i) => ({ t: pourFromS + i * stepS, v }));
  const spanS = Math.max(aligned ? shotTimeS : 0, pourFromS + (weightsG.length - 1) * stepS);

  const pressure: TracePoint[] = [];
  const planS = plan ? totalDurationS(plan) : 0;
  if (plan) {
    const bar = pressureAt(plan);
    const until = aligned ? Math.min(shotTimeS, planS) : planS;
    for (let t = 0; t < until; t += stepS) pressure.push({ t, v: bar(t) });
    pressure.push({ t: until, v: bar(until) });
  }

  return {
    weight: onClock(weightsG),
    flow: onClock(flowOf(weightsG, stepS)),
    pressure,
    pourStart,
    pourFromS,
    spanS,
    planSpanS: aligned ? spanS : planS,
  };
}
