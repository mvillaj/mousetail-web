import { useState } from 'react';
import { SHOT_CURVE_STEP_S } from '@brewlab/shared';
import { useScale } from '../hooks/useScale';
import { fmt } from '../lib/format';
import { pourShows, tareScale, type Pour } from '../lib/scale';
import { flowOf } from '../lib/scaleCurve';
import type { ScaleShot } from '../lib/shotDetector';
import Traces from './Traces';

const NO_POUR: Pour = { startedAt: 0, weightsG: [] };
const lastOf = (values: readonly number[]) => values[values.length - 1] ?? 0;
const durationS = (pour: Pour) => Math.max(0, pour.weightsG.length - 1) * SHOT_CURVE_STEP_S;

interface Axes {
  startedAt: number;
  spanS: number;
  weightG: number;
  flowGS: number;
}

function axesFor(pour: Pour, flow: number[], targetG: number | null): Axes {
  return {
    startedAt: pour.startedAt,
    // Ten seconds at a time, so the line isn't squeezed at every reading.
    spanS: Math.max(30, Math.ceil(durationS(pour) / 10) * 10),
    // Room above the target, so its line isn't the top edge.
    weightG: Math.max(40, (targetG ?? 0) * 1.05, ...pour.weightsG),
    flowGS: Math.max(4, ...flow),
  };
}

// Grows with a pour and never shrinks: smoothed flow is revised down as readings arrive.
function useGrowingAxes(needed: Axes): Axes {
  const [held, setHeld] = useState(needed);
  const same = held.startedAt === needed.startedAt && needed.startedAt !== NO_POUR.startedAt;
  const axes = same
    ? {
        startedAt: needed.startedAt,
        spanS: Math.max(held.spanS, needed.spanS),
        weightG: Math.max(held.weightG, needed.weightG),
        flowGS: Math.max(held.flowGS, needed.flowGS),
      }
    : needed;
  const changed =
    axes.startedAt !== held.startedAt ||
    axes.spanS !== held.spanS ||
    axes.weightG !== held.weightG ||
    axes.flowGS !== held.flowGS;
  if (changed) setHeld(axes);
  return axes;
}

// Renders with every reading, about ten a second, so the form MUST NOT subscribe to what it does.
function Panel({ targetG, captured }: { targetG: number | null; captured: ScaleShot | null }) {
  const { status, weightG, trace, pourStartedAt, holding, shot, interrupted, canTare } = useScale(
    (s) => s,
  );
  const [at, setAt] = useState<number | null>(null);
  const on = status === 'on';
  // Moving a cup looks like a pour for a moment. That MUST NOT take a captured shot off the screen.
  const pouring = trace.length > 0 && (!captured || pourShows(trace));
  const pour: Pour = pouring
    ? { startedAt: pourStartedAt ?? NO_POUR.startedAt, weightsG: trace }
    : (captured ?? interrupted ?? NO_POUR);
  const showsCapture = captured != null && !pouring;
  const cutOff = !pouring && !captured && interrupted != null;
  // Late drips belong to the captured shot, so losing those loses nothing.
  const laterCutOff =
    showsCapture && interrupted != null && interrupted.startedAt !== captured.startedAt;
  const empty = pour.weightsG.length === 0;

  const flow = flowOf(pour.weightsG, SHOT_CURVE_STEP_S);
  const axes = useGrowingAxes(axesFor(pour, flow, targetG));
  const onClock = (values: readonly number[]) =>
    values.map((v, i) => ({ t: i * SHOT_CURVE_STEP_S, v }));

  // A pour the form didn't take MUST NOT hold up the one it did.
  const held = showsCapture && (!on || (holding && shot?.startedAt === captured.startedAt));
  const lastG = lastOf(pour.weightsG);
  // While pouring, only what landed: the scale's own reading counts a cup that wasn't tared.
  const readingG = pouring || (cutOff && !on) ? lastG : weightG;
  const shownG = held ? captured.yieldG : readingG;
  const pourS = showsCapture ? captured.pourS : durationS(pour);
  const flowGS = pouring ? lastOf(flow) : Math.max(0, ...flow);

  let message = 'Ready when you are.';
  if (pouring) message = 'Pouring';
  else if (cutOff)
    message = `We lost your scale mid-pour. It last read ${fmt(lastG)} g. Weigh the cup again, or type the yield yourself.`;
  else if (laterCutOff)
    message =
      'We lost your scale mid-pour. The yield below is from the pour before. Weigh the cup again, or type the yield yourself.';
  else if (!on)
    message = captured
      ? 'Your scale disconnected, but this shot is safe.'
      : 'Your scale disconnected. Reconnect it, or type the yield yourself.';
  else if (held) message = 'Got it. Now add your shot time.';
  const tone =
    cutOff || laterCutOff || (!on && !captured) ? 'warn' : held && on ? 'good' : undefined;

  return (
    <div className="scale-panel" role="group" aria-label="Your scale">
      <div className="scale-panel-top">
        <p className="scale-panel-weight">
          <span className="mono">{shownG == null ? '–' : shownG.toFixed(1)}</span>
          <span className="scale-panel-of">
            g{targetG == null ? null : ` of ${fmt(targetG)} g`}
          </span>
        </p>
        {canTare ? (
          <button
            type="button"
            className="btn btn-sm scale-panel-tare"
            disabled={pouring}
            onClick={() => void tareScale()}
          >
            Tare
          </button>
        ) : null}
      </div>
      <dl className="scale-panel-figures">
        <div>
          <dt>Pour time</dt>
          <dd>{empty ? '–' : `${fmt(pourS, 0)} s`}</dd>
        </div>
        <div>
          <dt>{pouring || empty ? 'Flow' : 'Peak flow'}</dt>
          <dd>{empty ? '–' : `${flowGS.toFixed(1)} g/s`}</dd>
        </div>
        {/* The main figure has gone back to the scale, so the shot keeps its own. */}
        {showsCapture && !held ? (
          <div>
            <dt>Captured</dt>
            <dd>{fmt(captured.yieldG)} g</dd>
          </div>
        ) : null}
      </dl>
      <p className="scale-panel-message" role="status" data-tone={tone}>
        {message}
      </p>
      <Traces
        traces={[
          {
            label: 'Weight',
            unit: 'g',
            summary: empty ? 'none yet' : `${fmt(lastG)} g`,
            colour: 'var(--text-dim)',
            points: onClock(pour.weightsG),
            atLeast: axes.weightG,
            filled: true,
          },
          {
            label: 'Flow',
            unit: 'g/s',
            summary: empty ? 'none yet' : `${pouring ? '' : 'peak '}${fmt(flowGS)} g/s`,
            colour: 'var(--cool)',
            points: onClock(flow),
            atLeast: axes.flowGS,
          },
        ]}
        spanS={axes.spanS}
        target={targetG ?? undefined}
        at={at}
        onPoint={setAt}
      />
      <p className="scale-panel-clock">
        Timed from the start of the pour, not your machine’s start.
      </p>
    </div>
  );
}

// What the scale reads now, and the shot it captured. `captured` is the form's, so what shows here is what
// will be saved, whatever has been on the scale since.
export default function ScalePanel(props: { targetG: number | null; captured: ScaleShot | null }) {
  const open = useScale((s) => s.status === 'on' || s.dropped);
  return open ? <Panel {...props} /> : null;
}
