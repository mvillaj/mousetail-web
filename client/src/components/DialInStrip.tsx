import { earlierShots, isOnTime, timeWindow, type Shot } from '@brewlab/shared';
import ShotGlass, { QualityLegend, tasteLabel } from './ShotGlass';
import { fmt, relativeDate } from '../lib/format';

// Phones show only the newest few; responsive.css hides the `.older` columns.
const PHONE_SHOTS = 6;

// Only a change gets a label, so a run on the same recipe reads quiet and the change stands out.
function delta(shot: Shot, prev: Shot | undefined) {
  if (!prev) return null;
  const n = (d: number, size = fmt(Math.abs(d))) => (
    <span className="mono">{`${d > 0 ? '+' : '−'}${size}`}</span>
  );
  if (
    shot.grinderId === prev.grinderId &&
    shot.grindSetting != null &&
    prev.grindSetting != null &&
    shot.grindSetting !== prev.grindSetting
  ) {
    const d = shot.grindSetting - prev.grindSetting;
    // Settings keep their decimals; toFixed only drops float dust.
    const size = String(Number(Math.abs(d).toFixed(6)));
    return (
      <>
        {n(d, size)} step{size === '1' ? '' : 's'}
      </>
    );
  }
  if (shot.yieldG !== prev.yieldG) return <>{n(shot.yieldG - prev.yieldG)} g</>;
  if (shot.doseG !== prev.doseG) return <>{n(shot.doseG - prev.doseG)} g dose</>;
  return null;
}

// `history` is every shot of the coffee the page has, so each window matches the coach's.
export default function DialInStrip({
  shots,
  history = shots,
}: {
  shots: readonly Shot[];
  history?: readonly Shot[];
}) {
  const deltas = shots.map((s, i) => delta(s, shots[i - 1]));
  const anyChange = deltas.some((d) => d != null);
  const firstOnPhone = Math.max(0, shots.length - PHONE_SHOTS);
  const phoneChange = deltas.slice(firstOnPhone).some((d) => d != null);
  const windows = shots.map((s) => timeWindow(s, earlierShots(s, history)));
  const label = ({ targetS, toleranceS }: (typeof windows)[number]) =>
    `${targetS} ± ${Math.round(toleranceS)} s`;
  const shared = new Set(windows.map(label));
  return (
    <>
      <div className={`dialin-strip${phoneChange ? '' : ' phone-quiet'}`}>
        {shots.map((s, i) => {
          const onTarget = isOnTime(s, windows[i]);
          return (
            <div
              key={s.id}
              className={`dialin-shot${i < firstOnPhone ? ' older' : ''}${i === shots.length - 1 ? ' latest' : ''}`}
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
              {anyChange ? <span className="dialin-delta">{deltas[i]}</span> : null}
            </div>
          );
        })}
      </div>
      <div className="dialin-legend" aria-hidden="true">
        <QualityLegend />
        <span>
          {shared.size === 1
            ? `Green time is on target (${[...shared][0]})`
            : 'Green time is on target for its recipe'}
        </span>
      </div>
    </>
  );
}
