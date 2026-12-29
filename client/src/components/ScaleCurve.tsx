import type { ShotCurve } from '@brewlab/shared';
import { fmt } from '../lib/format';
import { scaleTraces, type TracePoint } from '../lib/scaleCurve';
import Traces, { type Trace } from './Traces';

const peak = (points: TracePoint[]) => Math.max(0, ...points.map((p) => p.v));

// What the scale saw of a shot, under the pressure its profile asked for.
export default function ScaleCurve({ curve, shotTimeS }: { curve: ShotCurve; shotTimeS: number }) {
  const { weight, flow, pressure, pourFromS, linedUp, spanS } = scaleTraces(curve, shotTimeS);
  if (weight.length < 2) return null;

  const traces: Trace[] = [
    {
      label: 'Weight',
      unit: 'g',
      summary: `${fmt(weight[weight.length - 1].v)} g`,
      colour: 'var(--text-dim)',
      points: weight,
    },
    {
      label: 'Flow',
      unit: 'g/s',
      summary: `peak ${fmt(peak(flow))} g/s`,
      colour: 'var(--cool)',
      points: flow,
    },
  ];
  if (pressure.length)
    traces.push({
      label: 'Planned pressure',
      unit: 'bar',
      summary: `peak ${fmt(peak(pressure))} bar`,
      colour: 'var(--chart-pressure)',
      points: pressure,
      ticks: [3, 6, 9],
      planned: true,
    });

  const pour = <span className="mono">{fmt(curve.pourS, 0)}</span>;
  const time = <span className="mono">{fmt(shotTimeS)}</span>;
  return (
    <section className="card shot-scale" aria-labelledby="shot-scale">
      <h2 id="shot-scale">On the scale</h2>
      <Traces traces={traces} spanS={spanS} markS={linedUp ? pourFromS : undefined} />
      <p className="shot-scale-note">
        {linedUp ? (
          <>
            The scale timed {pour} s of pour in this {time} s shot, so it began about{' '}
            <span className="mono">{fmt(pourFromS, 0)}</span> s in.
            {pressure.length
              ? ' The pressure is what the profile asked for, not a measurement.'
              : null}
          </>
        ) : (
          <>
            The scale timed {pour} s of pour, longer than this shot’s {time} s, so the chart starts
            where the pour did.
            {curve.plan
              ? ' Correct the time to your machine’s and the planned pressure lines up too.'
              : null}
          </>
        )}
      </p>
    </section>
  );
}
