import type { RoastLevel } from '@brewlab/shared';
import { FRESHNESS_LABEL, freshness, peakWindow, type Freshness } from '../lib/bags';
import { addDays, shortDate } from '../lib/format';
import Tooltip from './Tooltip';

// The ring runs at least six weeks, and always far enough past the peak to show "past its best".
const MIN_SPAN_DAYS = 42;
const PAST_DAYS = 12;
const START_DEG = 135;
const SWEEP_DEG = 270;
const C = 60;
const R = 49;

const angle = (day: number, span: number) =>
  START_DEG + (Math.min(Math.max(day, 0), span) / span) * SWEEP_DEG;

function point(deg: number, r = R) {
  const rad = (deg * Math.PI) / 180;
  return [C + r * Math.cos(rad), C + r * Math.sin(rad)] as const;
}

function arc(fromDay: number, toDay: number, span: number) {
  const a0 = angle(fromDay, span);
  const a1 = angle(toDay, span);
  const [x0, y0] = point(a0);
  const [x1, y1] = point(a1);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${R} ${R} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

// Ticks span exactly the ring, which is 7 wide, at the edges of peak freshness.
const TICK_INNER = R - 3.5;
const TICK_OUTER = R + 3.5;

export default function FreshnessDial({
  roastDate,
  roastLevel,
  days,
  finishedAt,
}: {
  roastDate: string | null;
  roastLevel: RoastLevel | null;
  days: number | null;
  finishedAt: string | null;
}) {
  const peak = peakWindow(roastLevel);
  const span = Math.max(MIN_SPAN_DAYS, peak.closes + PAST_DAYS);

  if (finishedAt) {
    return (
      <div
        className="fresh-dial is-finished"
        role="img"
        aria-label={`Bag finished ${shortDate(finishedAt)}`}
      >
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <path className="fresh-track" d={arc(0, span, span)} />
        </svg>
        <span className="fresh-face" aria-hidden="true">
          <span className="fresh-word">Finished</span>
          <span className="fresh-unit">{shortDate(finishedAt)}</span>
        </span>
      </div>
    );
  }

  if (days == null || !roastDate) {
    return (
      <div className="fresh-dial is-unknown" role="img" aria-label="No roast date on this bag">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <path className="fresh-track" d={arc(0, span, span)} />
        </svg>
        <span className="fresh-face" aria-hidden="true">
          <span className="fresh-word">No roast date</span>
        </span>
      </div>
    );
  }

  const zones: { zone: Freshness; from: number; to: number }[] = [
    { zone: 'resting', from: 0, to: peak.opens },
    { zone: 'window', from: peak.opens, to: peak.closes },
    { zone: 'past', from: peak.closes, to: span },
  ];
  const ticks = [
    { day: peak.opens, label: 'Peak freshness from' },
    { day: peak.closes, label: 'Peak freshness until' },
  ];
  // Says where the dates come from; a bag with no roast level gets the general rule.
  const basis = roastLevel ? `for a ${roastLevel} roast` : null;
  const zone = freshness(days, peak);
  const [mx, my] = point(angle(days, span));
  // The triggers sit beside the img, not in it: an img's children are hidden from assistive tech.
  return (
    <div className="fresh-dial" data-zone={zone}>
      <div
        className="fresh-reading"
        role="img"
        aria-label={`${days} ${days === 1 ? 'day' : 'days'} off roast, ${FRESHNESS_LABEL[zone].toLowerCase()}`}
      >
        <svg viewBox="0 0 120 120" aria-hidden="true">
          {zones.map((z) => (
            <path
              key={z.zone}
              className={`fresh-zone zone-${z.zone}`}
              d={arc(z.from, z.to, span)}
            />
          ))}
          {ticks.map((t) => {
            const [x0, y0] = point(angle(t.day, span), TICK_INNER);
            const [x1, y1] = point(angle(t.day, span), TICK_OUTER);
            return <line key={t.day} className="fresh-tick" x1={x0} y1={y0} x2={x1} y2={y1} />;
          })}
          <circle className="fresh-marker" cx={mx} cy={my} r="6.5" />
        </svg>
        <span className="fresh-face" aria-hidden="true">
          <span className="fresh-days">{days}</span>
          <span className="fresh-unit">{days === 1 ? 'day' : 'days'} off roast</span>
        </span>
      </div>
      {ticks.map((t) => {
        const [x, y] = point(angle(t.day, span));
        const date = shortDate(addDays(roastDate, t.day));
        return (
          <Tooltip
            key={t.day}
            content={
              <>
                <b>{t.label}</b>
                <span className="tooltip-meta">
                  Day {t.day} · {date}
                </span>
                {basis ? <span className="tooltip-meta">{basis}</span> : null}
              </>
            }
          >
            <button
              type="button"
              className="fresh-tick-hit"
              style={{ left: `${(x / 120) * 100}%`, top: `${(y / 120) * 100}%` }}
              aria-label={`${t.label}: day ${t.day}, ${date}${basis ? `, ${basis}` : ''}`}
            />
          </Tooltip>
        );
      })}
    </div>
  );
}
