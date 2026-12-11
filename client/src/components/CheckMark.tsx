import * as m from 'motion/react-m';
import { EASE_OUT_QUINT } from '../lib/motion';

// Lucide's circle-check, drawn in: the ring, then the tick. The mark for a success.
export default function CheckMark({ draw, className }: { draw: boolean; className?: string }) {
  return (
    <m.svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      initial={draw ? { scale: 0.8 } : false}
      animate={{ scale: 1 }}
      transition={{ duration: 0.5, ease: EASE_OUT_QUINT }}
    >
      <m.circle
        cx={12}
        cy={12}
        r={10}
        transform="rotate(-90 12 12)"
        initial={draw ? { pathLength: 0 } : false}
        animate={{ pathLength: 1 }}
        transition={{ delay: 0.1, duration: 0.45, ease: 'easeOut' }}
      />
      <m.path
        d="m9 12 2 2 4-4"
        initial={draw ? { pathLength: 0, opacity: 0 } : false}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ delay: 0.45, duration: 0.3, ease: 'easeOut' }}
      />
    </m.svg>
  );
}
