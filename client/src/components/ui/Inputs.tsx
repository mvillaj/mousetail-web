import {
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from 'react';
import type { LucideIcon } from 'lucide-react';

const LABELABLE = new Set(['input', 'select', 'textarea']);

// A single native child gets `htmlFor`/`id`; anything else can't be a `<label>` target, so the row becomes a named group.
export function Field({
  label,
  hint,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
}) {
  const uid = useId();
  const labelId = `${uid}-label`;
  const hintId = hint ? `${uid}-hint` : undefined;

  const control =
    isValidElement<{ id?: string; 'aria-describedby'?: string }>(children) &&
    (children.type === NumberInput ||
      children.type === DecimalInput ||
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

// Digits with a decimal comma or point, finished or not: "18,", "-" and ".5" all get typed on the way to a number.
const DECIMAL_TEXT = /^-?\d*(?:[.,]\d*)?$/;

// Keyboards and IMEs can send full-width or Arabic digits and separators. NFKC covers the full-width ones.
const toAscii = (text: string) =>
  text
    .normalize('NFKC')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\u066B/g, '.')
    .replace(/\u2212/g, '-')
    .trim();

// "1,000" is a thousand to some people and one to others.
const THOUSANDS_LIKE = /^-?[1-9]\d{0,2},\d{3}$/;

// "18,3" as "18.3", which `Number` can read. Empty when there's no number in it yet.
const toDecimalText = (text: string) => {
  const plain = toAscii(text).replace(',', '.').replace(/\.$/, '');
  return DECIMAL_TEXT.test(plain) && /\d/.test(plain) ? plain : '';
};

export const parseDecimal = (text: string): number | null => {
  const plain = toDecimalText(text);
  return plain === '' ? null : Number(plain);
};

interface Limits {
  min?: number | string;
  max?: number | string;
  step?: number | string;
}

const decimalPlaces = (n: number) => (String(n).split('.')[1] ?? '').length;

// Rounded to `step` counted from `min`, as the browser does; only `step="any"` skips rounding.
export function fitNumber(n: number, { min, max, step }: Limits): number {
  const lo = min === undefined ? null : Number(min);
  const hi = max === undefined ? null : Number(max);
  const by = step === 'any' ? null : Number(step ?? 1);
  let v = n;
  if (by && by > 0) {
    const base = lo ?? 0;
    const decimals = Math.max(decimalPlaces(by), decimalPlaces(base));
    v = Number((base + Math.round((v - base) / by) * by).toFixed(decimals));
  }
  if (hi !== null && v > hi) v = hi;
  if (lo !== null && v < lo) v = lo;
  return v;
}

function limitProblem(n: number, { min, max }: Limits): string | null {
  if (min !== undefined && n < Number(min)) return `Must be ${min} or more.`;
  if (max !== undefined && n > Number(max)) return `Must be ${max} or less.`;
  return null;
}

// Without a `min` there's nothing to count from, so any decimal passes.
function stepProblem(n: number, { min, step }: Limits): string | null {
  if (step === 'any' || min === undefined) return null;
  const by = Number(step ?? 1);
  const steps = (n - Number(min)) / by;
  if (Math.abs(steps - Math.round(steps)) <= 1e-6) return null;
  return `Must be in steps of ${by}, counted from ${min}.`;
}

// A text field, because a number field drops the decimal comma when the browser's language isn't
// one that uses it, and "18,3" arrives as 183. `value` and `onChange` always use a decimal point.
// Limits, steps and arrow keys work as on a number field. It has no `spinbutton` role: VoiceOver on
// iOS then offers it as a slider-like control rather than a field to type in.
// `askThousands` is for numbers that can pass a thousand: "1,000" counts as empty until it's retyped.
export function DecimalInput({
  value,
  onChange,
  onBlur,
  onKeyDown,
  className,
  askThousands = false,
  ref,
  ...rest
}: Omit<ComponentProps<'input'>, 'value' | 'defaultValue' | 'onChange' | 'type' | 'ref'> & {
  value: string;
  onChange: (value: string) => void;
  askThousands?: boolean;
  ref?: RefObject<HTMLInputElement | null>;
}) {
  const ownRef = useRef<HTMLInputElement>(null);
  const input = ref ?? ownRef;
  const [draft, setDraft] = useState<string | null>(null);
  // An IME's unfinished text. Changing the field under it would cancel the composition.
  const [composing, setComposing] = useState<string | null>(null);
  const isUnclear = (typed: string) => askThousands && THOUSANDS_LIKE.test(toAscii(typed));
  const read = (typed: string) => (isUnclear(typed) ? '' : toDecimalText(typed));
  // The typed text only stands while it still means `value`, which a profile or button can change.
  const text = composing ?? (draft !== null && read(draft) === value ? draft : value);
  const n = parseDecimal(text);
  const plain = toAscii(text);
  const unclear = isUnclear(text)
    ? `Type ${plain.replace(',', '')} or ${plain.replace(',', '.')}, so it can't be misread.`
    : null;

  let problem: string | null = null;
  if (unclear) problem = unclear;
  else if (n === null) problem = text === '' ? null : 'Enter a number.';
  else problem = limitProblem(n, rest) ?? stepProblem(n, rest);

  useEffect(() => {
    input.current?.setCustomValidity(problem ?? '');
  }, [input, problem]);

  function change(next: string) {
    const typed = next.trim();
    if (!DECIMAL_TEXT.test(toAscii(typed))) return;
    setDraft(typed);
    onChange(read(typed));
  }

  function nudge(dir: 1 | -1) {
    const by = rest.step === 'any' ? 1 : Number(rest.step ?? 1);
    const onGrid = rest.min === undefined ? { ...rest, step: 'any' } : rest;
    // toFixed only drops float dust.
    const next = Number(fitNumber((n ?? 0) + dir * by, onGrid).toFixed(6));
    if (next === n || stepProblem(next, rest)) return;
    setDraft(null);
    onChange(String(next));
  }

  return (
    <>
      <input
        inputMode="decimal"
        autoComplete="off"
        {...rest}
        aria-invalid={unclear ? true : rest['aria-invalid']}
        ref={input}
        type="text"
        className={className ? `numeric ${className}` : 'numeric'}
        value={text}
        onChange={(e) => {
          if (composing !== null) setComposing(e.target.value);
          change(e.target.value);
        }}
        onCompositionStart={(e) => setComposing(e.currentTarget.value)}
        onCompositionEnd={(e) => {
          setComposing(null);
          change(e.currentTarget.value);
        }}
        onKeyDown={(e) => {
          if (composing === null && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
            e.preventDefault();
            nudge(e.key === 'ArrowUp' ? 1 : -1);
          }
          onKeyDown?.(e);
        }}
        onBlur={(e) => {
          setComposing(null);
          // Unclear text stays, so there's something to correct.
          if (!unclear) setDraft(null);
          onBlur?.(e);
        }}
      />
      {unclear ? (
        <span className="hint" role="status">
          {unclear}
        </span>
      ) : null}
    </>
  );
}

// Keeps typed text so "1." doesn't snap back; fits onto the grid on blur and reports adjustments via `onAdjust`.
export function NumberInput({
  value,
  onChange,
  onAdjust,
  ...rest
}: Omit<ComponentProps<typeof DecimalInput>, 'value' | 'onChange'> & {
  value: number;
  onChange: (value: number) => void;
  onAdjust?: (typed: number, fitted: number, why: 'range' | 'step') => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const inRange = (n: number) => limitProblem(n, rest) === null;
  const typed = draft === null ? null : parseDecimal(draft);
  // Also mark a held value saved before these limits, so a failed save is never a surprise.
  const outOfRange = typed !== null ? !inRange(typed) : !inRange(value);
  return (
    <DecimalInput
      {...rest}
      aria-invalid={outOfRange || rest['aria-invalid'] || undefined}
      data-out-of-range={outOfRange || undefined}
      value={draft ?? String(value)}
      onChange={(text) => {
        setDraft(text);
        const n = parseDecimal(text);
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
