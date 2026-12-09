import type { ReactNode } from 'react';
import { Toggle as Base } from '@base-ui/react/toggle';
import * as m from 'motion/react-m';

// After animate-ui's Base UI toggle: an aria-pressed button that dips on press.
export default function Toggle({
  pressed,
  onPressedChange,
  children,
}: {
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Base
      pressed={pressed}
      onPressedChange={(next) => onPressedChange(next)}
      render={
        <m.button
          className="toggle"
          whileTap={{ scale: 0.97 }}
          transition={{ type: 'spring', stiffness: 550, damping: 30, restSpeed: 10 }}
        />
      }
    >
      {children}
    </Base>
  );
}
