import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { curveBetween, type CurveProfile } from '../lib/curve';

// The phase bars under the curve (.phase-span) transition over the same time and ease. They MUST match.
const CURVE_MS = 360;
const easeOut = (u: number) => 1 - (1 - u) ** 3;

// The profile as drawn: an edit moves it there over CURVE_MS, and one made on the way carries on from
// where it had got to. Each frame renders the caller, so call it in the chart, not in the form.
export function useEasedCurve(profile: CurveProfile): CurveProfile {
  const still = useReducedMotion() ?? false;
  const [drawn, setDrawn] = useState(profile);
  const latest = useRef(profile);
  // All the curve is drawn from: an edit to anything else, like the name, MUST NOT animate it.
  const { stages, transition } = profile;
  useEffect(() => {
    const show = (next: CurveProfile) => {
      latest.current = next;
      setDrawn(next);
    };
    const from = latest.current;
    const to: CurveProfile = { stages, transition };
    if (from.stages === stages && from.transition === transition) return;
    let start: number | undefined;
    let frame = requestAnimationFrame(function step(now) {
      start ??= now;
      const u = still ? 1 : Math.min(1, (now - start) / CURVE_MS);
      show(curveBetween(from, to, easeOut(u)));
      if (u < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [stages, transition, still]);
  return still ? profile : drawn;
}
