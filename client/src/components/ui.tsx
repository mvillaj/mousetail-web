import {
  cloneElement,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useIsPresent, useReducedMotion, type Transition, type Variants } from 'motion/react';
import * as m from 'motion/react-m';
import { CircleCheck, CircleDot, CircleHelp, Star, X, type LucideIcon } from 'lucide-react';
import type { Suggestion } from '@brewlab/shared';
import { CONFIDENCE_LABEL } from '../lib/coach';
import { motionReady } from '../lib/motion';
import { usePageScrollLock } from '../hooks/usePageScrollLock';
import { usePlaceholderShown } from '../hooks/useDelayPassed';

const LABELABLE = new Set(['input', 'select', 'textarea']);

// A single native child gets `htmlFor`/`id`; anything else can't be a `<label>` target, so the row becomes a named group.
export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  const uid = useId();
  const labelId = `${uid}-label`;
  const hintId = hint ? `${uid}-hint` : undefined;

  const control =
    isValidElement<{ id?: string; 'aria-describedby'?: string }>(children) &&
    (children.type === NumberInput ||
      (typeof children.type === 'string' && LABELABLE.has(children.type)))
      ? children
      : null;

  if (control) {
    const controlId = control.props.id ?? `${uid}-control`;
    const describedBy =
      [control.props['aria-describedby'], hintId].filter(Boolean).join(' ') || undefined;
    return (
      <div className="field">
        <label id={labelId} htmlFor={controlId}>
          {label}
        </label>
        {cloneElement(control, { id: controlId, 'aria-describedby': describedBy })}
        {hint ? (
          <span className="hint" id={hintId}>
            {hint}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <div className="field" role="group" aria-labelledby={labelId} aria-describedby={hintId}>
      <label id={labelId}>{label}</label>
      {children}
      {hint ? (
        <span className="hint" id={hintId}>
          {hint}
        </span>
      ) : null}
    </div>
  );
}

const parseNumber = (text: string) => {
  const n = Number(text);
  return text.trim() !== '' && Number.isFinite(n) ? n : null;
};

// Rounded to `step` counted from `min`, as the browser does; only `step="any"` skips rounding.
export function fitNumber(
  n: number,
  { min, max, step }: { min?: number | string; max?: number | string; step?: number | string },
): number {
  const lo = min === undefined ? null : Number(min);
  const hi = max === undefined ? null : Number(max);
  const by = step === 'any' ? null : Number(step ?? 1);
  let v = n;
  if (by && by > 0) {
    const base = lo ?? 0;
    const decimals = (String(by).split('.')[1] ?? '').length;
    v = Number((base + Math.round((v - base) / by) * by).toFixed(decimals));
  }
  if (hi !== null && v > hi) v = hi;
  if (lo !== null && v < lo) v = lo;
  return v;
}

// Keeps typed text so "1." doesn't snap back; fits onto the grid on blur and reports adjustments via `onAdjust`.
export function NumberInput({
  value,
  onChange,
  onAdjust,
  ...rest
}: Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type'> & {
  value: number;
  onChange: (value: number) => void;
  onAdjust?: (typed: number, fitted: number, why: 'range' | 'step') => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const inRange = (n: number) =>
    (rest.min === undefined || n >= Number(rest.min)) &&
    (rest.max === undefined || n <= Number(rest.max));
  const typed = draft === null ? null : parseNumber(draft);
  // Also mark a held value saved before these limits, so a failed save is never a surprise.
  const outOfRange = typed !== null ? !inRange(typed) : !inRange(value);
  return (
    <input
      {...rest}
      type="number"
      aria-invalid={outOfRange || rest['aria-invalid'] || undefined}
      data-out-of-range={outOfRange || undefined}
      value={draft ?? String(value)}
      onChange={(e) => {
        const text = e.target.value;
        setDraft(text);
        const n = parseNumber(text);
        if (n !== null && inRange(n)) onChange(n);
      }}
      onBlur={(e) => {
        if (typed !== null) {
          const fitted = fitNumber(typed, rest);
          if (fitted !== value) onChange(fitted);
          if (fitted !== typed) onAdjust?.(typed, fitted, outOfRange ? 'range' : 'step');
        }
        setDraft(null);
        rest.onBlur?.(e);
      }}
    />
  );
}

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

// A rating in a dense, read-only list of shots: one star and the number, or a dash. Forms and a
// shot's own page keep the five stars.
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

// Where the burst's sparks fly, in degrees around the star.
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

// How sure the coach is, as an icon and a few words.
export function Confidence({ level }: { level: Suggestion['confidence'] }) {
  const Icon = CONFIDENCE_ICON[level];
  return (
    <span className="confidence">
      <Icon aria-hidden="true" />
      {CONFIDENCE_LABEL[level]}
    </span>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children ? <div className="small">{children}</div> : null}
    </div>
  );
}

// Draws nothing until the loading delay passes, so a quick load never flashes a placeholder.
// The status region is there from the start: screen readers skip one that arrives already filled.
// `secondary` is for a list inside a page that is already drawn: it waits on its own, so it never
// takes over from the page's placeholder and flashes for a load that ends a moment later.
export function Skeleton({
  label,
  lines = 4,
  className,
  secondary = false,
}: {
  label: string;
  lines?: number;
  className?: string;
  secondary?: boolean;
}) {
  const show = usePlaceholderShown({ handOver: !secondary });
  // The launch screen waits for the page, not for a part of it.
  const pageLoading = secondary ? undefined : '';
  if (!show) return <div role="status" data-page-loading={pageLoading} />;
  return (
    <div
      className={className ? `skeleton ${className}` : 'skeleton'}
      role="status"
      data-page-loading={pageLoading}
    >
      <p className="sr-only">{label}</p>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="skeleton-line" aria-hidden="true" />
      ))}
    </div>
  );
}

export function Banner({
  kind = 'info',
  icon: Icon,
  children,
}: {
  kind?: 'info' | 'good' | 'bad' | 'warn';
  // A leading icon; the banner lays out as icon + text when one is given.
  icon?: LucideIcon;
  children: ReactNode;
}) {
  if (!Icon) return <div className={`banner ${kind}`}>{children}</div>;
  return (
    <div className={`banner ${kind} with-icon`}>
      <Icon className="banner-icon" size={18} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

// Where a modal's header lets its content put controls, next to the close button.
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

// No transform at all once the popup is upright and full size.
function uprightIsNone(
  { rotateX = 0, scale = 1 }: { rotateX?: unknown; scale?: unknown },
  generated: string,
) {
  return Number.parseFloat(String(rotateX)) === 0 && Number.parseFloat(String(scale)) === 1
    ? 'none'
    : generated;
}

// Whether a press on a scroller landed on its own vertical scrollbar.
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

// An option with an icon shows only the icon; its label names the button instead.
// `label` names the whole set, for options that don't say what they choose between.
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly { value: T; label: string; icon?: LucideIcon }[];
  value: T;
  onChange: (v: T) => void;
  label?: string;
}) {
  return (
    <div className="segmented" role={label ? 'group' : undefined} aria-label={label}>
      {options.map(({ value: v, label: name, icon: Icon }) => (
        <button
          key={v}
          type="button"
          className={`${v === value ? 'on' : ''}${Icon ? ' segmented-icon' : ''}`}
          aria-pressed={v === value}
          aria-label={Icon ? name : undefined}
          title={Icon ? name : undefined}
          onClick={() => onChange(v)}
        >
          {Icon ? <Icon aria-hidden="true" /> : name}
        </button>
      ))}
    </div>
  );
}

export function Stat({
  label,
  value,
  unit,
  note,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  note?: ReactNode;
}) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">
        {value}
        {unit ? <span className="unit">{unit}</span> : null}
      </div>
      {note ? <div className="stat-note">{note}</div> : null}
    </div>
  );
}

// For waits of tens of seconds; `seconds` is real elapsed time, shown once it's worth reassuring about.
export function Working({ label, seconds }: { label: string; seconds?: number | null }) {
  return (
    <span className="working">
      <span className="working-bars" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
      {label}
      {seconds != null && seconds >= 4 ? <span className="working-clock">{seconds}s</span> : null}
    </span>
  );
}
