import { Checkbox as Base } from '@base-ui/react/checkbox';
import * as m from 'motion/react-m';

// After animate-ui's Base UI checkbox: the fill grows and fades in, then the tick draws in; the box scales on hover and press.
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
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <m.path
            d="M5 14L8.5 17.5L19 6.5"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={false}
            animate={{ pathLength: checked ? 1 : 0, opacity: checked ? 1 : 0 }}
            transition={{ duration: 0.2, delay: checked ? 0.2 : 0 }}
          />
        </svg>
      </Base.Indicator>
    </Base.Root>
  );
}
