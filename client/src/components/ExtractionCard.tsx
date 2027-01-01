import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { ShotCurve } from '@brewlab/shared';
import { fmt } from '../lib/format';
import { scaleTraces, type ScaleTraces, type TracePoint } from '../lib/scaleCurve';
import Traces from './Traces';

const peak = (points: TracePoint[]) => Math.max(0, ...points.map((p) => p.v));

// How the scale's clock sits against the machine's, and how far to trust that.
function TimingNote({
  pourStart,
  pourFromS,
  pourS,
  shotTimeS,
  hasPlan,
}: Pick<ScaleTraces, 'pourStart' | 'pourFromS'> & {
  pourS: number;
  shotTimeS: number;
  hasPlan: boolean;
}) {
  const pour = <span className="mono">{fmt(pourS)}</span>;
  const time = <span className="mono">{fmt(shotTimeS)}</span>;
  if (pourStart === 'estimated')
    return (
      <>
        The dashed line is about when the pour began,{' '}
        <span className="mono">{fmt(pourFromS, 0)}</span> s in. Estimated from your {time} s shot
        time minus {pour} s of pour.
      </>
    );
  if (pourStart === 'too-close')
    return (
      <>
        Your {time} s shot time and {pour} s of pour are too close to estimate when the pour began,
        so the graph starts with the pour.
      </>
    );
  return (
    <>
      Your {time} s shot time is shorter than the {pour} s of pour, so the graph starts with the
      pour{hasPlan ? ' and can’t be lined up with the planned pressure' : ''}. If the shot time is
      wrong, edit the shot to correct it.
    </>
  );
}

// What the scale measured of a shot and, apart from it, the pressure its profile asked for.
export default function ExtractionCard({
  curve,
  shotTimeS,
}: {
  curve: ShotCurve;
  shotTimeS: number;
}) {
  const [at, setAt] = useState<number | null>(null);
  const [planAt, setPlanAt] = useState<number | null>(null);
  const { weight, flow, pressure, pourFromS, pourStart, spanS, planSpanS } = scaleTraces(
    curve,
    shotTimeS,
  );
  if (weight.length < 2) return null;

  const oneClock = pourStart !== 'not-aligned';
  const yieldG = weight[weight.length - 1].v;
  const planned = `peak ${fmt(peak(pressure))} bar`;
  return (
    <section className="card shot-extraction" aria-labelledby="shot-extraction">
      <h2 id="shot-extraction">Extraction</h2>
      <dl className="shot-readout">
        <div>
          <dt>Final yield</dt>
          <dd>
            {fmt(yieldG)}
            <span className="shot-unit">g</span>
          </dd>
        </div>
        <div>
          <dt>Peak flow</dt>
          <dd>
            {fmt(peak(flow))}
            <span className="shot-unit">g/s</span>
          </dd>
        </div>
        <div>
          <dt>Pour time</dt>
          <dd>
            {fmt(curve.pourS)}
            <span className="shot-unit">s</span>
          </dd>
        </div>
      </dl>
      <Traces
        traces={[
          {
            label: 'Weight',
            unit: 'g',
            summary: `${fmt(yieldG)} g`,
            colour: 'var(--text-dim)',
            points: weight,
            filled: true,
          },
          {
            label: 'Flow',
            unit: 'g/s',
            summary: `peak ${fmt(peak(flow))} g/s`,
            colour: 'var(--cool)',
            points: flow,
          },
        ]}
        spanS={spanS}
        markS={pourStart === 'estimated' ? pourFromS : undefined}
        at={at}
        onPoint={setAt}
      />
      <p className="shot-extraction-note">
        <TimingNote
          pourStart={pourStart}
          pourFromS={pourFromS}
          pourS={curve.pourS}
          shotTimeS={shotTimeS}
          hasPlan={pressure.length > 0}
        />
      </p>
      {pressure.length ? (
        <details className="shot-log-more">
          <summary>
            <span className="shot-log-more-title">Planned pressure</span>
            <span className="shot-log-more-summary">{planned}</span>
            <ChevronDown aria-hidden="true" />
          </summary>
          <div className="shot-extraction-plan">
            <Traces
              traces={[
                {
                  label: 'Planned pressure',
                  unit: 'bar',
                  summary: planned,
                  colour: 'var(--chart-pressure)',
                  points: pressure,
                  ticks: [3, 6, 9],
                  planned: true,
                },
              ]}
              spanS={planSpanS}
              at={oneClock ? at : planAt}
              onPoint={oneClock ? setAt : setPlanAt}
            />
            <p className="shot-extraction-note">
              Pressure is based on your brew profile, not measured by the machine.
              {oneClock ? null : ' It is timed from the start of the profile.'}
            </p>
          </div>
        </details>
      ) : null}
    </section>
  );
}
