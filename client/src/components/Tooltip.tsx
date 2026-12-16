import { useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Tooltip as Base } from '@base-ui/react/tooltip';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { motionReady } from '../lib/motion';

// After animate-ui's Base UI tooltip. Hover and keyboard focus open it; a tap does not, so the trigger MUST carry its own label.
// With openOnPress, a press toggles it, for a trigger that does nothing else; a press outside or Escape also closes it.
export default function Tooltip({
  content,
  children,
  openOnPress = false,
}: {
  content: ReactNode;
  children: ReactElement;
  openOnPress?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // A tap's focus opens it before the click lands, so the click MUST toggle from the state at press.
  const openAtPress = useRef(false);
  return (
    <Base.Root
      open={open}
      onOpenChange={(next, details) => {
        if (openOnPress && !next && details.reason === 'trigger-press') return;
        setOpen(next);
      }}
    >
      <Base.Trigger
        render={children}
        delay={150}
        onPointerDown={
          openOnPress
            ? () => {
                openAtPress.current = open;
              }
            : undefined
        }
        onClick={
          openOnPress
            ? () => {
                setOpen(!openAtPress.current);
                // A key press has no pointer down; it opens.
                openAtPress.current = false;
              }
            : undefined
        }
      />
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
