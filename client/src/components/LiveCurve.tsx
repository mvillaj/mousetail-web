import { useState } from 'react';
import { SHOT_CURVE_STEP_S } from '@brewlab/shared';
import { useScale } from '../hooks/useScale';
import { fmt } from '../lib/format';
import { flowOf } from '../lib/scaleCurve';
import Traces from './Traces';

// A knock or a few beans is over sooner than this.
const SHOWN_AFTER_S = 3;
const isDrawn = (weightsG: readonly number[]) =>
  (weightsG.length - 1) * SHOT_CURVE_STEP_S >= SHOWN_AFTER_S;

// The pour as it lands, then the finished one until it's logged. Its own component, because the form
// MUST NOT render along with the scale.
export default function LiveCurve() {
  const trace = useScale((s) => s.trace);
  const shot = useScale((s) => s.shot);
  const [at, setAt] = useState<number | null>(null);
  const live = isDrawn(trace);
  const weightsG = live ? trace : (shot?.weightsG ?? []);
  if (!isDrawn(weightsG)) return null;

  const onClock = (values: readonly number[]) =>
    values.map((v, i) => ({ t: i * SHOT_CURVE_STEP_S, v }));
  const flow = flowOf(weightsG, SHOT_CURVE_STEP_S);
  const lastsS = (weightsG.length - 1) * SHOT_CURVE_STEP_S;
  const weightNow = `${fmt(weightsG[weightsG.length - 1])} g`;
  const flowNow = live ? `${fmt(flow[flow.length - 1])} g/s` : `peak ${fmt(Math.max(...flow))} g/s`;
  return (
    <div className="live-curve" role="group" aria-label={live ? 'Pouring now' : 'The pour'}>
      <p className="live-curve-now mono">
        {weightNow} · {flowNow}
      </p>
      <Traces
        traces={[
          {
            label: 'Weight',
            unit: 'g',
            summary: weightNow,
            colour: 'var(--text-dim)',
            points: onClock(weightsG),
            atLeast: 40,
            filled: true,
          },
          {
            label: 'Flow',
            unit: 'g/s',
            summary: flowNow,
            colour: 'var(--cool)',
            points: onClock(flow),
            atLeast: 4,
          },
        ]}
        // Grows ten seconds at a time, so the line isn't squeezed at every reading.
        spanS={Math.max(30, Math.ceil(lastsS / 10) * 10)}
        at={at}
        onPoint={setAt}
      />
      <p className="shot-log-hint">
        Timed from the first drips, so shorter than your machine’s time.
      </p>
    </div>
  );
}
