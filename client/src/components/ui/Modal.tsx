import {
  createContext,
  useContext,
  useEffect,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useIsPresent, useReducedMotion, type Transition, type Variants } from 'motion/react';
import * as m from 'motion/react-m';
import { X } from 'lucide-react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { usePageScrollLock } from '../../hooks/usePageScrollLock';
import { EASE_OUT, MOTION, motionReady } from '../../lib/motion';

const ModalSlot = createContext<HTMLElement | null>(null);

// Outside a modal they render in place.
export function ModalHeaderSlot({ children }: { children: ReactNode }) {
  const slot = useContext(ModalSlot);
  return slot ? createPortal(children, slot) : <>{children}</>;
}

const ENTER: Transition = { duration: MOTION.enter, ease: EASE_OUT };
const EXIT: Transition = { duration: MOTION.exit, ease: EASE_OUT };

const SCRIM: Variants = {
  closed: { opacity: 0, transition: EXIT },
  open: { opacity: 1, transition: ENTER },
};
// At scale 1 Motion leaves no transform, which would trap fixed descendants like menus.
// With reduced motion there MUST be no movement: MotionConfig alone would snap to it on the way out.
const popup = (reduce: boolean): Variants => ({
  closed: { opacity: 0, ...(reduce ? {} : { scale: 0.95, y: 12 }), transition: EXIT },
  open: { opacity: 1, ...(reduce ? {} : { scale: 1, y: 0 }), transition: ENTER },
});

function onScrollbar(e: ReactMouseEvent<HTMLElement>) {
  const el = e.currentTarget;
  if (el.offsetWidth === el.clientWidth) return false;
  const x = e.clientX - el.getBoundingClientRect().left - el.clientLeft;
  return x < 0 || x >= el.clientWidth;
}

// Wrap in AnimatePresence for an exit animation. With `dismissible` false it has no close button and ignores Escape and the margin.
export function Modal({
  title,
  onClose,
  wide,
  narrow,
  dismissible = true,
  overline,
  footer,
  children,
}: {
  title: string;
  onClose: () => void;
  wide?: boolean;
  // For a short confirmation: a sentence and a row of buttons.
  narrow?: boolean;
  dismissible?: boolean;
  // A quiet line above the title.
  overline?: ReactNode;
  // Stays in reach: the dialog fits the screen and its content scrolls above this.
  footer?: ReactNode;
  children: ReactNode;
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const reduce = useReducedMotion() ?? false;
  // While exiting it is still drawn but no longer interactive.
  const present = useIsPresent();
  usePageScrollLock();
  const dialog = useDialogFocus<HTMLDivElement>(present);
  // Without the engine nothing animates in, so it MUST start visible.
  const initial = motionReady() ? 'closed' : false;
  useEffect(() => {
    if (!present || !dismissible) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, present, dismissible]);

  return (
    <div className="overlay" style={present ? undefined : { pointerEvents: 'none' }}>
      <m.div
        className="overlay-scrim"
        aria-hidden="true"
        variants={SCRIM}
        initial={initial}
        animate="open"
        exit="closed"
      />
      {/* Scrolls in its own layer beside the scrim: inside it, a scroll could flash the photo across the screen. */}
      <div
        className="overlay-scroll"
        // Only the margin closes it, not the scrollbar; a containment test would close on React portals too.
        onMouseDown={(e) =>
          dismissible && e.target === e.currentTarget && !onScrollbar(e) && onClose()
        }
      >
        <m.div
          ref={dialog}
          tabIndex={-1}
          className={`modal${wide ? ' wide' : ''}${narrow ? ' narrow' : ''}${footer ? ' fitted' : ''}`}
          role="dialog"
          aria-modal="true"
          aria-label={title}
          variants={popup(reduce)}
          initial={initial}
          animate="open"
          exit="closed"
        >
          <div className="spread mb-4">
            {overline ? (
              <div>
                <div className="modal-overline">{overline}</div>
                <h2>{title}</h2>
              </div>
            ) : (
              <h2>{title}</h2>
            )}
            <div className="modal-actions">
              <div className="modal-slot" ref={setSlot} />
              {/* Hidden rather than removed, so the header keeps its height. */}
              <button
                className="btn btn-ghost btn-icon"
                onClick={onClose}
                aria-label="Close"
                disabled={!dismissible}
                style={dismissible ? undefined : { visibility: 'hidden' }}
              >
                <X aria-hidden="true" />
              </button>
            </div>
          </div>
          <ModalSlot.Provider value={slot}>
            {footer ? <div className="modal-body">{children}</div> : children}
          </ModalSlot.Provider>
          {footer ? <div className="modal-foot">{footer}</div> : null}
        </m.div>
      </div>
    </div>
  );
}
