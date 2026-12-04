import {
  FRESHNESS_LABEL,
  WINDOW_CLOSES,
  WINDOW_OPENS,
  freshness,
  type Freshness,
} from '../lib/bags';
import { shortDate } from '../lib/format';

const SPAN_DAYS = 42;
const START_DEG = 135;
const SWEEP_DEG = 270;
const C = 60;
const R = 49;

const angle = (day: number) =>
  START_DEG + (Math.min(Math.max(day, 0), SPAN_DAYS) / SPAN_DAYS) * SWEEP_DEG;

function point(deg: number) {
  const rad = (deg * Math.PI) / 180;
  return [C + R * Math.cos(rad), C + R * Math.sin(rad)] as const;
}

function arc(fromDay: number, toDay: number) {
  const a0 = angle(fromDay);
  const a1 = angle(toDay);
  const [x0, y0] = point(a0);
  const [x1, y1] = point(a1);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${R} ${R} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

const ZONES: { zone: Freshness; from: number; to: number }[] = [
  { zone: 'resting', from: 0, to: WINDOW_OPENS },
  { zone: 'window', from: WINDOW_OPENS, to: WINDOW_CLOSES },
  { zone: 'past', from: WINDOW_CLOSES, to: SPAN_DAYS },
];

export default function FreshnessDial({
  roastDate,
  days,
  finishedAt,
}: {
  roastDate: string | null;
  days: number | null;
  finishedAt: string | null;
}) {
  if (finishedAt) {
    return (
      <div
        className="fresh-dial is-finished"
        role="img"
        aria-label={`Bag finished ${shortDate(finishedAt)}`}
      >
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <path className="fresh-track" d={arc(0, SPAN_DAYS)} />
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
          <path className="fresh-track" d={arc(0, SPAN_DAYS)} />
        </svg>
        <span className="fresh-face" aria-hidden="true">
          <span className="fresh-word">No roast date</span>
        </span>
      </div>
    );
  }

  const zone = freshness(days);
  const [mx, my] = point(angle(days));
  return (
    <div
      className="fresh-dial"
      data-zone={zone}
      role="img"
      aria-label={`${days} ${days === 1 ? 'day' : 'days'} off roast, ${FRESHNESS_LABEL[zone].toLowerCase()}`}
    >
      <svg viewBox="0 0 120 120" aria-hidden="true">
        {ZONES.map((z) => (
          <path key={z.zone} className={`fresh-zone zone-${z.zone}`} d={arc(z.from, z.to)} />
        ))}
        <circle className="fresh-marker" cx={mx} cy={my} r="6.5" />
      </svg>
      <span className="fresh-face" aria-hidden="true">
        <span className="fresh-days">{days}</span>
        <span className="fresh-unit">{days === 1 ? 'day' : 'days'} off roast</span>
      </span>
    </div>
  );
}
