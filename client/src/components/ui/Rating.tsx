import { useState } from 'react';
import { AnimatePresence, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { CircleCheck, CircleDot, CircleHelp, Star, type LucideIcon } from 'lucide-react';
import type { Suggestion } from '@brewlab/shared';
import { CONFIDENCE_LABEL } from '../../lib/coach';
import { motionReady } from '../../lib/motion';

export function Stars({ value }: { value: number | null }) {
  if (value == null) return <span className="faint small">unrated</span>;
  return (
    <span className="stars" title={`${value} of 5`} role="img" aria-label={`${value} of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={n <= value ? '' : 'off'} aria-hidden="true" />
      ))}
    </span>
  );
}

// Compact form for dense read-only lists; forms and a shot's own page use the five stars.
export function RatingScore({ value }: { value: number | null }) {
  if (value == null) {
    return (
      <span className="rating-score unrated" title="Unrated" role="img" aria-label="Unrated">
        —
      </span>
    );
  }
  return (
    <span
      className="rating-score"
      title={`${value} of 5`}
      role="img"
      aria-label={`${value} of 5 stars`}
    >
      <Star aria-hidden="true" />
      {value}
    </span>
  );
}

const SPARKS = [0, 60, 120, 180, 240, 300];
// Starts at the star's edge: they share its colour and would be lost against it from the centre.
const SPARK_FROM = 17;
const SPARK_TO = 31;

export function RatingInput({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
}) {
  // Only a click that raises the rating bursts; `sparks` is fixed at the click so they never arrive late.
  const [raise, setRaise] = useState<{
    star: number;
    from: number;
    id: number;
    sparks: boolean;
  } | null>(null);
  const calm = useReducedMotion();

  return (
    <div className="rating-input">
      {[1, 2, 3, 4, 5].map((n) => {
        const on = value != null && n <= value;
        // Lit by the latest click, and still showing what that click chose.
        const popping = raise != null && value === raise.star && n > raise.from && n <= raise.star;
        return (
          <button
            key={n}
            type="button"
            className={on ? 'on' : ''}
            onClick={() => {
              const next = value === n ? null : n;
              if (next != null && next > (value ?? 0)) {
                // No sparks without the engine: they'd sit frozen where they start.
                const sparks = !calm && motionReady();
                setRaise((r) => ({ star: n, from: value ?? 0, id: (r?.id ?? 0) + 1, sparks }));
              }
              onChange(next);
            }}
            aria-label={`${n} stars`}
            aria-pressed={on}
          >
            <m.span
              className="rating-star"
              data-pop={popping || undefined}
              initial={false}
              animate={{ scale: popping ? [1, 1.3, 1] : 1 }}
              transition={{
                duration: 0.32,
                ease: 'easeOut',
                delay: popping ? (n - raise.from - 1) * 0.045 : 0,
              }}
            >
              <Star aria-hidden="true" />
            </m.span>
            {raise?.star === n && raise.sparks ? (
              <span key={raise.id} className="rating-sparks" aria-hidden="true">
                {/* Its own presence: a page's `initial={false}` would start the sparks at their faded end. */}
                <AnimatePresence>
                  {SPARKS.map((deg) => {
                    const [dx, dy] = [
                      Math.cos((deg * Math.PI) / 180),
                      Math.sin((deg * Math.PI) / 180),
                    ];
                    return (
                      <m.span
                        key={deg}
                        className="rating-spark"
                        initial={{ opacity: 1, x: dx * SPARK_FROM, y: dy * SPARK_FROM, scale: 1 }}
                        animate={{ opacity: 0, x: dx * SPARK_TO, y: dy * SPARK_TO, scale: 0.5 }}
                        transition={{ duration: 0.45, ease: 'easeOut' }}
                      />
                    );
                  })}
                </AnimatePresence>
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

const CONFIDENCE_ICON: Record<Suggestion['confidence'], LucideIcon> = {
  high: CircleCheck,
  medium: CircleDot,
  low: CircleHelp,
};

export function Confidence({ level }: { level: Suggestion['confidence'] }) {
  const Icon = CONFIDENCE_ICON[level];
  return (
    <span className="confidence">
      <Icon aria-hidden="true" />
      {CONFIDENCE_LABEL[level]}
    </span>
  );
}
