import { Checkbox as Base } from '@base-ui/react/checkbox';
import * as m from 'motion/react-m';
import { EASE_OUT, MOTION } from '../lib/motion';

function Tick({ checked }: { checked: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <m.path
        d="M5 14L8.5 17.5L19 6.5"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={false}
        animate={{ pathLength: checked ? 1 : 0, opacity: checked ? 1 : 0 }}
        transition={{ duration: MOTION.enter, ease: EASE_OUT }}
      />
    </svg>
  );
}

// The round variant, for a single choice. Only the mark: the row around it MUST be the control and carry the state.
export function RoundCheck({ checked }: { checked: boolean }) {
  return (
    <span className="check check-round" data-checked={checked ? '' : undefined} aria-hidden="true">
      <span className="check-indicator">
        <Tick checked={checked} />
      </span>
    </span>
  );
}

// After animate-ui's Base UI checkbox: the fill grows and fades in as the tick draws; the box scales on hover and press.
export default function Checkbox({
  checked,
  onCheckedChange,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <Base.Root
      checked={checked}
      onCheckedChange={(next) => onCheckedChange(next)}
      nativeButton
      render={
        <m.button
          type="button"
          className="check"
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
        />
      }
    >
      <Base.Indicator keepMounted className="check-indicator">
        <Tick checked={checked} />
      </Base.Indicator>
    </Base.Root>
  );
}
