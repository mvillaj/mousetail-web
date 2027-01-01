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

export interface ScaleTraces {
  weight: TracePoint[];
  flow: TracePoint[];
  // Up to when the machine stopped. Empty without a profile, or when it can't be lined up.
  pressure: TracePoint[];
  // When the pour began, in seconds from the machine's button.
  pourFromS: number;
  // False when the shot's time is shorter than its pour. The chart then starts where the pour did.
  linedUp: boolean;
  spanS: number;
}

// Everything on the shot's own clock. The scale can't see the button pressed, so that is worked
// back from the time typed off the machine: both stop together.
export function scaleTraces(curve: ShotCurve, shotTimeS: number): ScaleTraces {
  const { stepS, pourS, weightsG, plan } = curve;
  const linedUp = shotTimeS >= pourS - POUR_SLACK_S;
  const pourFromS = linedUp ? Math.max(0, shotTimeS - pourS) : 0;
  const onClock = (values: readonly number[]) =>
    values.map((v, i) => ({ t: pourFromS + i * stepS, v }));

  const pressure: TracePoint[] = [];
  if (plan && linedUp) {
    const bar = pressureAt(plan);
    const until = Math.min(shotTimeS, totalDurationS(plan));
    for (let t = 0; t < until; t += stepS) pressure.push({ t, v: bar(t) });
    pressure.push({ t: until, v: bar(until) });
  }

  return {
    weight: onClock(weightsG),
    flow: onClock(flowOf(weightsG, stepS)),
    pressure,
    pourFromS,
    linedUp,
    spanS: Math.max(linedUp ? shotTimeS : 0, pourFromS + (weightsG.length - 1) * stepS),
  };
}
