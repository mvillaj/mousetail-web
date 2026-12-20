import {
  cloneElement,
  isValidElement,
  useId,
  useState,
  type ComponentProps,
  type ReactNode,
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
