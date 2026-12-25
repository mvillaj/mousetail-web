import { totalDurationS, type Es1Profile } from '@brewlab/shared';
import { useEasedCurve } from '../hooks/useEasedCurve';
import { ProfileCurve, timeTicks } from './charts';

// The curve over the editor's phases, with its time axis. Its own component because an edit redraws it
// every frame, and the form MUST NOT render along with it.
export default function PhaseCurve({ profile }: { profile: Es1Profile }) {
  const drawn = useEasedCurve(profile);
  const total = Math.max(1, totalDurationS(drawn));
  return (
    <div className="phase-curve">
      <ProfileCurve profile={drawn} bare drawWhenSeen />
      <div className="phase-ticks" aria-hidden="true">
        {timeTicks(total).map((t) => (
          <span
            key={t}
            className="mono"
            style={{ left: `${(t / total) * 100}%` }}
            data-edge={t === 0 ? 'start' : t / total > 0.94 ? 'end' : undefined}
          >
            {t}s
          </span>
        ))}
      </div>
    </div>
  );
}
