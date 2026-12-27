import {
  AnimatePresence,
  useMotionValue,
  useTransform,
  type PanInfo,
  type TargetAndTransition,
} from 'motion/react';
import * as m from 'motion/react-m';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  CircleAlert,
  CircleCheck,
  Info,
  Megaphone,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react';
import { PHONE_LAYOUT, useMediaQuery } from '../hooks/useMediaQuery';
import { EASE_OUT, MOTION, motionReady } from '../lib/motion';

// Hovering or focusing the stack fans it out and pauses every timer; swipe right to dismiss.

// An announcement invites rather than reports: quieter motion and no visible countdown.
export type ToastKind = 'info' | 'success' | 'warn' | 'error' | 'announcement';

interface ToastWords {
  title: string;
  description?: string;
}

interface ToastAction {
  label: string;
  // Runs once the toast has been put away and has given focus back.
  onSelect: () => void;
}

export interface ToastInput {
  kind?: ToastKind;
  title: string;
  description?: string;
  action?: ToastAction;
  // How long it stays, in ms, while nothing holds it.
  duration?: number;
  // With an action: on a phone, one small row in these words, all of it the action's button.
  compact?: ToastWords;
}

interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  description?: string;
  action?: ToastAction;
  duration: number;
  compact?: ToastWords;
  // Set when swiped away: the release speed, so it leaves at the finger's pace.
  swipeVelocity?: number;
}

const DEFAULT_DURATION = 6000;
// A failure, or something to act on, is worth more reading time than a confirmation.
const LONG_DURATION = 12000;
// Older toasts past this many are kept in the list but not shown.
const MAX_VISIBLE = 3;
// How far each tucked toast peeks out, and the gap once fanned out (0.75rem).
const PEEK = 12;
const GAP = 12;
// Past this, or flicked faster than SWIPE_SPEED, a swipe dismisses.
const SWIPE_DISTANCE = 80;
const SWIPE_SPEED = 500;
// How far a dismissed toast is thrown before it's gone.
const THROW = 420;

// Rises from its edge, overshoots a touch, settles in about half a second.
const SPRING = { type: 'spring', stiffness: 280, damping: 24 } as const;
// Leaving starts quick: it is being put away, not presented.
const EXIT = { duration: 0.2, ease: [0.33, 0.17, 0.67, 0.5] } as const;

const ICONS: Record<ToastKind, LucideIcon> = {
  info: Info,
  success: CircleCheck,
  warn: TriangleAlert,
  error: CircleAlert,
  announcement: Megaphone,
};

interface Toasts {
  show: (toast: ToastInput) => number;
  dismiss: (id: number, swipeVelocity?: number) => void;
}

const ToastContext = createContext<Toasts | null>(null);

function useToasts() {
  const toasts = useContext(ToastContext);
  if (!toasts) throw new Error('useToast must be used inside ToastProvider');
  return toasts;
}

// Show a toast. Returns its id.
export const useToast = () => useToasts().show;

// Put one away early, by its id. Does nothing once it has gone.
export const useDismissToast = () => useToasts().dismiss;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(0);

  const show = useCallback((t: ToastInput) => {
    nextId.current += 1;
    const id = nextId.current;
    const kind = t.kind ?? 'info';
    setToasts((prev) => [
      {
        id,
        kind,
        title: t.title,
        description: t.description,
        action: t.action,
        compact: t.action && t.compact,
        duration:
          t.duration ??
          (kind === 'error' || kind === 'announcement' ? LONG_DURATION : DEFAULT_DURATION),
      },
      ...prev,
    ]);
    return id;
  }, []);

  const dismiss = useCallback((id: number, swipeVelocity?: number) => {
    if (swipeVelocity === undefined) {
      setToasts((prev) => prev.filter((t) => t.id !== id));
      return;
    }
    // Mark it first, so its exit is drawn as a throw, then let it go.
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, swipeVelocity } : t)));
    requestAnimationFrame(() => setToasts((prev) => prev.filter((t) => t.id !== id)));
  }, []);

  const value = useMemo(() => ({ show, dismiss }), [show, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <Toaster toasts={toasts} dismiss={dismiss} />
    </ToastContext.Provider>
  );
}

function Toaster({ toasts, dismiss }: { toasts: ToastItem[]; dismiss: Toasts['dismiss'] }) {
  const phone = useMediaQuery(PHONE_LAYOUT);
  const [heights, setHeights] = useState<Record<number, number>>({});
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(() => document.hidden);
  const viewport = useRef<HTMLOListElement>(null);
  // Where focus was before it came into the stack, to hand it back to.
  const returnTo = useRef<HTMLElement | null>(null);

  // Derived during render: https://react.dev/learn/you-might-not-need-an-effect
  const [seen, setSeen] = useState(toasts);
  // Kept as worded when shown, so turning the phone doesn't read it out again.
  const [said, setSaid] = useState<{ id: number; urgent: boolean; text: string } | null>(null);
  if (seen !== toasts) {
    setSeen(toasts);
    // An emptied stack releases hover and focus, since its last toast can leave without a leave or blur event.
    if (toasts.length === 0) {
      setHovered(false);
      setFocused(false);
    }
    // Forget the heights of toasts that have gone.
    const ids = new Set(toasts.map((t) => t.id));
    if (Object.keys(heights).some((k) => !ids.has(Number(k)))) {
      setHeights(Object.fromEntries(Object.entries(heights).filter(([k]) => ids.has(Number(k)))));
    }
    // Ids only grow, so a front toast newer than the last one said is new.
    const newest = toasts[0];
    if (newest && newest.id > (said?.id ?? 0)) {
      setSaid({
        id: newest.id,
        urgent: newest.kind === 'error',
        text: announcement((phone && newest.compact) || newest),
      });
    }
  }

  useEffect(() => {
    const onVisibility = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const empty = toasts.length === 0;
  const expanded = !empty && (hovered || focused);
  const paused = expanded || hidden;

  const measure = useCallback((id: number, h: number) => {
    setHeights((prev) => (prev[id] === h ? prev : { ...prev, [id]: h }));
  }, []);

  // Keyboard close moves focus to the next toast or back to where it was; a click just releases it.
  const close = (id: number, viaKeyboard: boolean) => {
    const active = document.activeElement as HTMLElement | null;
    const inStack = !!active && !!viewport.current?.contains(active);
    if (inStack) {
      const i = toasts.findIndex((t) => t.id === id);
      const next = viaKeyboard ? (toasts[i + 1] ?? toasts[i - 1]) : undefined;
      const nextButton = next
        ? viewport.current?.querySelector<HTMLButtonElement>(`[data-toast-close="${next.id}"]`)
        : null;
      if (nextButton) nextButton.focus();
      else if (viaKeyboard && returnTo.current?.isConnected) returnTo.current.focus();
      else active.blur();
    }
    dismiss(id);
  };

  const visible = toasts.slice(0, MAX_VISIBLE);
  const last = visible.at(-1);
  const frontH = heights[toasts[0]?.id] ?? 0;
  // Each toast's offset up from the bottom once fanned out.
  const offsets: number[] = [];
  let run = 0;
  for (const t of toasts) {
    offsets.push(run);
    run += (heights[t.id] ?? 0) + GAP;
  }
  const stackH = !last
    ? 0
    : expanded
      ? offsets[visible.length - 1] + (heights[last.id] ?? 0)
      : frontH + PEEK * (visible.length - 1);

  return createPortal(
    <section className="toast-region" aria-label="Notifications">
      {/* Screen readers only announce changes to a live region already on the page, so these stay put. */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {said && !said.urgent ? <span key={said.id}>{said.text}</span> : null}
      </div>
      <div className="sr-only" role="alert" aria-live="assertive" aria-atomic="true">
        {said?.urgent ? <span key={said.id}>{said.text}</span> : null}
      </div>
      <ol
        ref={viewport}
        className="toast-viewport"
        data-expanded={expanded || undefined}
        data-paused={paused || undefined}
        style={{ height: stackH }}
        onPointerEnter={(e) => e.pointerType === 'mouse' && setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onFocus={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            returnTo.current = e.relatedTarget as HTMLElement | null;
          }
          setFocused(true);
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
        }}
      >
        <AnimatePresence initial={false}>
          {toasts.map((t, i) => {
            const h = heights[t.id] ?? 0;
            const shown = i < MAX_VISIBLE;
            const behind = i > 0 && !expanded;
            const y = expanded ? -offsets[i] : -i * PEEK;
            return (
              <m.li
                key={t.id}
                className="toast-slot"
                data-behind={behind || undefined}
                aria-hidden={!shown || undefined}
                custom={{ swipe: t.swipeVelocity, y, h, quiet: t.kind === 'announcement' }}
                initial={false}
                animate={{
                  y,
                  scale: expanded ? 1 : Math.max(0.9, 1 - 0.05 * i),
                  opacity: shown ? 1 : 0,
                }}
                exit="exit"
                variants={{ exit: exitFor }}
                transition={{ ...SPRING, delay: expanded ? i * 0.03 : 0 }}
                style={{ zIndex: toasts.length - i, pointerEvents: shown ? undefined : 'none' }}
              >
                <ToastCard
                  toast={t}
                  // Tucked toasts take the front one's height, so only an edge shows.
                  clipTo={behind && frontH ? frontH : undefined}
                  onMeasure={measure}
                  onDismiss={dismiss}
                  onClose={close}
                  compact={phone ? t.compact : undefined}
                />
              </m.li>
            );
          })}
        </AnimatePresence>
      </ol>
    </section>,
    document.body,
  );
}

const announcement = ({ title, description }: ToastWords) => {
  if (!description) return title;
  return `${title}${title.endsWith('.') ? '' : '.'} ${description}`;
};

function exitFor({
  swipe,
  y,
  h,
  quiet,
}: {
  swipe?: number;
  y: number;
  h: number;
  quiet: boolean;
}): TargetAndTransition {
  if (swipe !== undefined) {
    // Thrown the way it was swiped, at the finger's speed: 80-360 ms.
    const duration = Math.min(0.36, Math.max(0.08, THROW / Math.max(swipe, 1)));
    return { x: THROW, opacity: 0, transition: { duration, ease: 'easeOut' as const } };
  }
  if (quiet) return { opacity: 0, transition: { duration: MOTION.exit, ease: EASE_OUT } };
  return {
    y: y + h,
    scale: 0.96,
    opacity: 0,
    filter: 'blur(4px)',
    transition: EXIT,
  };
}

const RISE = {
  initial: { y: '100%', scale: 0.96, opacity: 0, filter: 'blur(4px)' },
  animate: { y: '0%', scale: 1, opacity: 1, filter: 'blur(0px)' },
  transition: SPRING,
};

// An announcement only fades in, with a short rise.
const drift = (rise: number) => ({
  // It can come before the engine has loaded, and MUST be visible then.
  initial: motionReady() ? { y: rise, opacity: 0 } : false,
  animate: { y: 0, opacity: 1 },
  transition: { duration: MOTION.enter, ease: 'easeOut' as const },
});

function ToastCard({
  toast,
  compact,
  clipTo,
  onMeasure,
  onDismiss,
  onClose,
}: {
  toast: ToastItem;
  compact?: ToastWords;
  clipTo?: number;
  onMeasure: (id: number, h: number) => void;
  onDismiss: (id: number, swipeVelocity?: number) => void;
  onClose: (id: number, viaKeyboard: boolean) => void;
}) {
  const body = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);
  const fade = useTransform(x, [0, 200], [1, 0]);
  const Icon = ICONS[toast.kind];
  const { id, action } = toast;
  const quiet = toast.kind === 'announcement';
  // Null when nothing pressed it: a keyboard or a screen reader clicks without a pointer.
  const pressedAt = useRef<number | null>(null);

  useEffect(() => {
    const el = body.current;
    if (!el) return;
    onMeasure(id, el.offsetHeight);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => onMeasure(id, el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [id, onMeasure]);

  function onDragEnd(_: PointerEvent | MouseEvent | TouchEvent, info: PanInfo) {
    if (info.offset.x > SWIPE_DISTANCE || info.velocity.x > SWIPE_SPEED) {
      // Stop Motion's spring-back so it leaves from where it was released.
      x.stop();
      onDismiss(id, Math.max(info.velocity.x, 1));
    }
  }

  function onActionDown(e: ReactPointerEvent) {
    pressedAt.current = e.clientX;
  }

  function onAction(e: ReactMouseEvent, { onSelect }: ToastAction) {
    const from = pressedAt.current;
    pressedAt.current = null;
    // A click from Enter or Space has no click count; one from a pointer does.
    const viaKeyboard = e.detail === 0;
    // A mouse let go at the end of a swipe also clicks.
    if (!viaKeyboard && from !== null && Math.abs(e.clientX - from) > 8) return;
    onClose(id, viaKeyboard);
    onSelect();
  }

  return (
    // Rises in from its edge; the slot around it handles the stack and the exit.
    <m.div className="toast-rise" {...(quiet ? drift(compact ? 5 : 8) : RISE)}>
      <m.div
        className={`toast toast-${toast.kind}${compact ? ' toast-compact' : ''}`}
        drag="x"
        dragDirectionLock
        // Right throws it away; left gives a little and springs back.
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={{ left: 0.1, right: 1 }}
        onDragEnd={onDragEnd}
        initial={false}
        animate={{ height: clipTo ?? 'auto' }}
        transition={SPRING}
        style={{ x, opacity: fade }}
      >
        <div className="toast-body" ref={body}>
          <m.span
            className="toast-icon"
            aria-hidden="true"
            initial={quiet ? false : { scale: 0.5, opacity: 0, filter: 'blur(2px)' }}
            animate={{ scale: 1, opacity: 1, filter: 'blur(0px)' }}
            transition={{ type: 'spring', stiffness: 500, damping: 24, delay: 0.2 }}
          >
            <Icon />
          </m.span>
          {compact && action ? (
            <button
              type="button"
              className="toast-open"
              onPointerDown={onActionDown}
              onClick={(e) => onAction(e, action)}
            >
              <span className="toast-text">
                <span className="toast-title">{compact.title}</span>{' '}
                <span className="toast-description">{compact.description}</span>
              </span>{' '}
              <span className="sr-only">{action.label}</span>
              <ArrowRight aria-hidden="true" />
            </button>
          ) : (
            <div className="toast-text">
              <p className="toast-title">{toast.title}</p>
              {toast.description ? <p className="toast-description">{toast.description}</p> : null}
              {action ? (
                <button
                  type="button"
                  className="text-action"
                  onPointerDown={onActionDown}
                  onClick={(e) => onAction(e, action)}
                >
                  {action.label}
                  <ArrowRight aria-hidden="true" />
                </button>
              ) : null}
            </div>
          )}
          <button
            type="button"
            className="toast-close"
            aria-label="Dismiss notification"
            data-toast-close={id}
            onClick={(e) => onClose(id, e.detail === 0)}
          >
            <X aria-hidden="true" />
          </button>
        </div>
        {/* Stops while the stack is held: hover, focus, or a background tab. */}
        <span
          className="toast-progress"
          data-testid="toast-progress"
          style={{ animationDuration: `${toast.duration}ms` }}
          onAnimationEnd={() => onDismiss(id)}
        />
      </m.div>
    </m.div>
  );
}
