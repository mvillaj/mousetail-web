import type { Shot } from '@brewlab/shared';
import ShotGlass, { QualityLegend, tasteLabel } from './ShotGlass';
import { fmt, relativeDate } from '../lib/format';

export const TARGET_S = 28;

function Delta({ shot, prev }: { shot: Shot; prev: Shot | undefined }) {
  if (!prev) return <>first</>;
  const n = (d: number) => (
    <span className="mono">{`${d > 0 ? '+' : '−'}${fmt(Math.abs(d))}`}</span>
  );
  if (
    shot.grindSetting != null &&
    prev.grindSetting != null &&
    shot.grindSetting !== prev.grindSetting
  ) {
    const d = shot.grindSetting - prev.grindSetting;
    return (
      <>
        {n(d)} step{Math.abs(d) === 1 ? '' : 's'}
      </>
    );
  }
  if (shot.yieldG !== prev.yieldG) return <>{n(shot.yieldG - prev.yieldG)} g</>;
  if (shot.doseG !== prev.doseG) return <>{n(shot.doseG - prev.doseG)} g dose</>;
  return <>same</>;
}

export default function DialInStrip({ shots }: { shots: readonly Shot[] }) {
  return (
    <>
      <div className="dialin-strip">
        {shots.map((s, i) => {
          const onTarget = Math.abs(s.shotTimeS - TARGET_S) <= 4;
          return (
            <div
              key={s.id}
              className={`dialin-shot${i === shots.length - 1 ? ' latest' : ''}`}
              title={`${relativeDate(s.brewedAt)} · ${fmt(s.doseG)} → ${fmt(s.yieldG)} g · ${tasteLabel(s.tasteBalance)}`}
            >
              <ShotGlass
                yieldG={s.yieldG}
                taste={s.tasteBalance}
                width={44}
                label={`${fmt(s.yieldG)} g, ${fmt(s.shotTimeS)} s, ${tasteLabel(s.tasteBalance).toLowerCase()}`}
              />
              <span className={`dialin-time${onTarget ? ' on-target' : ''}`}>
                {fmt(s.shotTimeS)}s
              </span>
              <span className="dialin-delta">
                <Delta shot={s} prev={shots[i - 1]} />
              </span>
            </div>
          );
        })}
      </div>
      <div className="dialin-legend" aria-hidden="true">
        <QualityLegend />
        <span>Green time is on target ({TARGET_S} ± 4 s)</span>
      </div>
    </>
  );
}
