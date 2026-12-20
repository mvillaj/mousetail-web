import { totalDurationS, type BrewProfileRecord } from '@brewlab/shared';
import { timeTicks } from '../components/charts';
import { useWidth } from './useWidth';

// The chart's drawn height against its 720 width; the axis labels are placed against it too.
// A narrow card (a phone, or three to a row) takes the taller shape so the curve stays readable.
const CURVE_H = 245;
const NARROW_CURVE_H = 340;
const NARROW_PLOT_PX = 400;

// What a grid of profile cards shares: one measured shape and one time axis, so curves compare by length too.
// Attach `plotRef` to the first card's plot: every card in the grid is as wide as the first.
export function useProfileCurves(records: BrewProfileRecord[] | null | undefined) {
  const [plotRef, plotWidth] = useWidth();
  const curveH = plotWidth != null && plotWidth < NARROW_PLOT_PX ? NARROW_CURVE_H : CURVE_H;
  const longest = Math.max(1, ...(records ?? []).map((p) => totalDurationS(p.profile)));
  const step = timeTicks(longest)[1] ?? longest;
  // The axis ends on a tick.
  const span = Math.ceil(longest / step) * step;
  return { plotRef, curveH, span };
}
