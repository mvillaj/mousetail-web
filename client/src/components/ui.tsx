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

const LABELABLE = new Set(['input', 'select', 'textarea']);

/**
 * A labelled form row. A single native control child is tied to the label with
 * `htmlFor`/`id` (and to the hint with `aria-describedby`), so screen readers
 * announce it and `getByLabel` finds it. Anything else — a rating widget, a list
 * of rows — can't be the target of a `<label>`, so the row becomes a group
 * named by the label instead.
 */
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

/**
 * Bring a typed number onto the field's grid: rounded to `step` (counted from
 * `min`, as the browser does) and held within `min` and `max`. Like the
 * browser, a missing step means 1; only `step="any"` leaves it unrounded.
 */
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

/**
 * A number field bound to a number. While you type it keeps your text, so the
 * field can be empty or half-typed ("1.") without snapping back to 0, and only
 * a number within `min` and `max` reaches `onChange`; anything outside them,
 * typed or loaded, is marked invalid while it is there. On blur whatever was typed is brought onto
 * the field's grid (`fitNumber`: 7 on a 1-5 field becomes 5, 2.3 on a field
 * in half steps becomes 2.5), and `onAdjust` hears about any change from what
 * was typed, and whether a limit or the step made it. A field left empty goes
 * back to the last number it held.
 */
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
  // What's typed, or else what's held: a value saved before the limits it is
  // now checked against is marked too, so a failed save is never a surprise.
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

/** Where the burst's sparks fly, in degrees around the star. */
const SPARKS = [0, 60, 120, 180, 240, 300];
/**
 * How far from the star's centre they start and finish, in px. They're the
 * star's colour, so they start at its edge: from the centre they'd be lost
 * against it until they'd nearly faded.
 */
const SPARK_FROM = 17;
const SPARK_TO = 31;

export function RatingInput({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
}) {
  // Raising the rating with a click is worth a small celebration: the stars
  // that click lit pop in turn, and the one you clicked throws off a few
  // sparks. Lowering or clearing it, and any change not from a click, stays
  // still. `id` restarts the burst on every raise; `sparks` is decided at the
  // click, so they never turn up later (say, once motion's engine arrives).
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

/** How sure the coach is, as an icon and a few words. */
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

export function Banner({
  kind = 'info',
  icon: Icon,
  children,
}: {
  kind?: 'info' | 'good' | 'bad' | 'warn';
  /** A leading icon; the banner lays out as icon + text when one is given. */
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

/** Where a modal's header lets its content put controls, next to the close button. */
const ModalSlot = createContext<HTMLElement | null>(null);

/**
 * Controls that belong in the header of the modal around them, so they do not
 * cost the body a row of their own. Outside a modal they render in place.
 */
export function ModalHeaderSlot({ children }: { children: ReactNode }) {
  const slot = useContext(ModalSlot);
  return slot ? createPortal(children, slot) : <>{children}</>;
}

/** animate-ui's dialog curve: the backdrop and the popup's fade share it. */
const MODAL_EASE: Transition['ease'] = [0.215, 0.61, 0.355, 1];

const SCRIM: Variants = {
  closed: { opacity: 0, backdropFilter: 'blur(0px)' },
  open: {
    opacity: 1,
    backdropFilter: 'blur(3px)',
    transition: { duration: 0.4, ease: MODAL_EASE },
  },
};

/**
 * The popup tips forward into place, out of a blur: animate-ui's dialog. It
 * leaves the way it came, quicker, and is gone before the scrim clears. With
 * reduced motion it only fades and sharpens.
 *
 * At rest the modal has no transform or filter at all: either would make it
 * the containing block for anything fixed inside it, like a menu or a picker.
 * The filter ends as none; the transform would keep its perspective even
 * upright, so uprightIsNone drops it there.
 */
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

/** No transform at all once the popup is upright and full size. */
function uprightIsNone(
  { rotateX = 0, scale = 1 }: { rotateX?: unknown; scale?: unknown },
  generated: string,
) {
  return Number.parseFloat(String(rotateX)) === 0 && Number.parseFloat(String(scale)) === 1
    ? 'none'
    : generated;
}

/** Whether a press on a scroller landed on its own vertical scrollbar. */
function onScrollbar(e: ReactMouseEvent<HTMLElement>) {
  const el = e.currentTarget;
  if (el.offsetWidth === el.clientWidth) return false;
  const x = e.clientX - el.getBoundingClientRect().left - el.clientLeft;
  return x < 0 || x >= el.clientWidth;
}

/**
 * A dialog over the page. Render it inside an AnimatePresence to let it play
 * its way out; without one it still plays its way in and simply goes on close.
 */
export function Modal({
  title,
  onClose,
  wide,
  children,
}: {
  title: string;
  onClose: () => void;
  wide?: boolean;
  children: ReactNode;
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion() ?? false;
  // On its way out it is still drawn, but no longer there to talk to.
  const present = useIsPresent();
  // animate-ui's 500px suits its small dialog. Against a fixed 500px a tall
  // one tips its top edge far out at you as it comes in, so the eye stays as
  // far back for every size: 1.2 heights. Measured before the first paint, so
  // the way in already uses it, and again as it leaves, since it may have
  // grown since (Simple to Detailed in the shot form).
  const [perspective, setPerspective] = useState(500);
  useLayoutEffect(() => {
    const h = box.current?.offsetHeight;
    if (h) setPerspective(Math.max(500, Math.round(h * 1.2)));
  }, [present]);
  useEffect(() => {
    if (!present) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, present]);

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
      {/* The dialog scrolls in its own layer, beside the scrim rather than
          around it: with the blurred scrim inside the scroller, a scroll could
          flash the dialog's photo across the whole screen for a frame. */}
      <div
        className="overlay-scroll"
        // Only a press on the margin around the dialog closes it, and not one on
        // the scrollbar, which is this element's too. The layer covers the
        // scrim, so the scrim is never pressed. A containment test would also
        // close on anything React-portaled out of the dialog, since React
        // bubbles events through portals.
        onMouseDown={(e) => e.target === e.currentTarget && !onScrollbar(e) && onClose()}
      >
        <m.div
          ref={box}
          className={`modal${wide ? ' wide' : ''}`}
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
              <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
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

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={o.value === value ? 'on' : ''}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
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

/**
 * Busy indicator for the model-backed actions, which can sit for tens of seconds.
 * Built from the same bar vocabulary as the brand mark — an extraction rising and
 * falling — rather than a generic spinner. Colour is `currentColor`, so it reads
 * correctly on a ghost button, a primary button, and in both themes.
 *
 * `seconds` is real elapsed time, not a progress guess: it appears only once the
 * wait is long enough to be worth reassuring about.
 */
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
