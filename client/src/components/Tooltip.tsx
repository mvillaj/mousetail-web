import { useState, type ReactElement, type ReactNode } from 'react';
import { Tooltip as Base } from '@base-ui/react/tooltip';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { motionReady } from '../lib/motion';

// After animate-ui's Base UI tooltip. Hover and keyboard focus open it; a tap does not, so the trigger MUST carry its own label.
export default function Tooltip({
  content,
  children,
}: {
  content: ReactNode;
  children: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Base.Root open={open} onOpenChange={setOpen}>
      <Base.Trigger render={children} delay={150} />
      <AnimatePresence>
        {open ? (
          // Kept mounted so AnimatePresence, not Base UI, decides when it leaves.
          <Base.Portal keepMounted>
            <Base.Positioner sideOffset={8}>
              <Base.Popup
                render={
                  <m.div
                    className="tooltip"
                    // Without the engine nothing animates in, so it MUST start visible.
                    initial={motionReady() ? { opacity: 0, scale: 0.5 } : false}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.5 }}
                    transition={{ type: 'spring', stiffness: 300, damping: 25 }}
                  />
                }
              >
                {content}
              </Base.Popup>
            </Base.Positioner>
          </Base.Portal>
        ) : null}
      </AnimatePresence>
    </Base.Root>
  );
}
