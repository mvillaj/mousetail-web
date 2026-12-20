import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useIsPresent, useReducedMotion, type Transition, type Variants } from 'motion/react';
import * as m from 'motion/react-m';
import { X } from 'lucide-react';
import { usePageScrollLock } from '../../hooks/usePageScrollLock';

const ModalSlot = createContext<HTMLElement | null>(null);

// Outside a modal they render in place.
export function ModalHeaderSlot({ children }: { children: ReactNode }) {
  const slot = useContext(ModalSlot);
  return slot ? createPortal(children, slot) : <>{children}</>;
}

// animate-ui's dialog curve: the backdrop and the popup's fade share it.
const MODAL_EASE: Transition['ease'] = [0.215, 0.61, 0.355, 1];

const SCRIM: Variants = {
  closed: { opacity: 0, backdropFilter: 'blur(0px)' },
  open: {
    opacity: 1,
    backdropFilter: 'blur(3px)',
    transition: { duration: 0.4, ease: MODAL_EASE },
  },
};

// At rest there's no transform or filter, either of which would trap fixed descendants like menus.
const popup = (reduce: boolean): Variants => ({
  closed: {
    opacity: 0,
    filter: 'blur(4px)',
    ...(reduce ? {} : { rotateX: -20, scale: 0.8 }),
    transition: { duration: 0.2, ease: [0.33, 0.17, 0.67, 0.5] },
  },
  open: {
    opacity: 1,
    filter: 'blur(0px)',
    ...(reduce ? {} : { rotateX: 0, scale: 1 }),
    transition: {
      type: 'spring',
      stiffness: 150,
      damping: 25,
      opacity: { duration: 0.4, ease: MODAL_EASE },
      filter: { duration: 0.4, ease: MODAL_EASE },
    },
    transitionEnd: { filter: 'none' },
  },
});

function uprightIsNone(
  { rotateX = 0, scale = 1 }: { rotateX?: unknown; scale?: unknown },
  generated: string,
) {
  return Number.parseFloat(String(rotateX)) === 0 && Number.parseFloat(String(scale)) === 1
    ? 'none'
    : generated;
}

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
  children,
}: {
  title: string;
  onClose: () => void;
  wide?: boolean;
  // For a short confirmation: a sentence and a row of buttons.
  narrow?: boolean;
  dismissible?: boolean;
  children: ReactNode;
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion() ?? false;
  // While exiting it is still drawn but no longer interactive.
  const present = useIsPresent();
  usePageScrollLock();
  // Perspective at 1.2× height so tall dialogs don't tip out at you; re-measured on exit since it may have grown.
  const [perspective, setPerspective] = useState(500);
  useLayoutEffect(() => {
    const h = box.current?.offsetHeight;
    if (h) setPerspective(Math.max(500, Math.round(h * 1.2)));
  }, [present]);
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
        initial="closed"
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
          ref={box}
          className={`modal${wide ? ' wide' : ''}${narrow ? ' narrow' : ''}`}
          role="dialog"
          aria-modal="true"
          aria-label={title}
          variants={popup(reduce)}
          initial="closed"
          animate="open"
          exit="closed"
          style={{ transformPerspective: perspective }}
          transformTemplate={uprightIsNone}
        >
          <div className="spread mb-4">
            <h2>{title}</h2>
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
          <ModalSlot.Provider value={slot}>{children}</ModalSlot.Provider>
        </m.div>
      </div>
    </div>
  );
}
