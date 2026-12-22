import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { useToast } from '../Toast';

type Phase = 'idle' | 'saving' | 'saved';

// How long the check stays before the label returns.
const SAVED_MS = 1600;

// Steam dashes as [x1, x2, y, peak opacity], thinning towards the top. Drawn like the rest of the
// app's icons: a 24 unit grid, 1.5 unit round strokes.
const STEAM = [
  [11, 13.5, 2.5, 0.35],
  [7, 12.5, 5, 0.6],
  [10.5, 16.5, 7.5, 1],
];

const CUP_BODY = 'M4 10.5h13v6a5.5 5.5 0 0 1-5.5 5.5h-2A5.5 5.5 0 0 1 4 16.5z';

// Saving and saved are one drawing: the steam fades, the cup rises level with the text, fills in
// like the checkbox, then the check draws inside it.
function Cup() {
  return (
    <svg className="save-cup" viewBox="0 0 24 24" aria-hidden="true">
      <g className="save-steam-group">
        {STEAM.map(([x1, x2, y, o], i) => (
          <path
            key={y}
            className="save-steam"
            style={{ '--i': i, '--o': o } as CSSProperties}
            d={`M${x1} ${y}H${x2}`}
          />
        ))}
      </g>
      <g className="save-cup-mug">
        <path className="save-cup-fill" d={CUP_BODY} />
        <path className="save-cup-body" d={CUP_BODY} />
        <path d="M17 12.5h1.5a3 3 0 0 1 0 6H17" />
        <path className="save-tick" pathLength="1" d="M7.6 16l1.9 1.9 3.9-4.1" />
      </g>
    </svg>
  );
}

// Confirms inside the button, which keeps the width of its widest state so nothing around it moves.
// `onSave` rejects to fail: the message goes to an error toast and the button resets.
export function SaveButton({
  label,
  onSave,
  disabled,
  edited,
  initiallySaved,
}: {
  label: string;
  onSave: () => Promise<void>;
  disabled?: boolean;
  // "Saved" is only true until the next edit: the check never shows while this is true.
  edited?: boolean;
  // For a page that remounts once the save lands, so the check isn't lost with the old page.
  initiallySaved?: boolean;
}) {
  const toast = useToast();
  const [phase, setPhase] = useState<Phase>(initiallySaved ? 'saved' : 'idle');
  const reset = useRef<number>(undefined);
  const startedSaved = useRef(initiallySaved);
  useEffect(() => {
    if (startedSaved.current) reset.current = window.setTimeout(() => setPhase('idle'), SAVED_MS);
    return () => window.clearTimeout(reset.current);
  }, []);
  const shown: Phase = phase === 'saved' && edited ? 'idle' : phase;

  // A click, not the form's submit, so Enter in a field takes the same path and the page never reloads.
  async function save(e: MouseEvent) {
    e.preventDefault();
    if (phase === 'saving') return;
    window.clearTimeout(reset.current);
    setPhase('saving');
    try {
      await onSave();
      setPhase('saved');
      reset.current = window.setTimeout(() => setPhase('idle'), SAVED_MS);
    } catch (err) {
      setPhase('idle');
      toast({
        kind: 'error',
        title: 'Not saved',
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }

  return (
    <>
      <button
        type="submit"
        className="btn btn-primary save-button"
        data-phase={shown}
        disabled={disabled}
        // Not `disabled` while saving: that would drop keyboard focus from the button.
        aria-disabled={shown === 'saving' || undefined}
        aria-busy={shown === 'saving'}
        onClick={save}
      >
        <span className="save-layer" data-on={shown === 'idle'} aria-hidden={shown !== 'idle'}>
          {label}
        </span>
        <span
          className="save-layer save-layer-cup"
          data-on={shown !== 'idle'}
          aria-hidden={shown === 'idle'}
        >
          <Cup />
          <span className="save-text" aria-hidden="true">
            <span className="save-text-saving">Saving…</span>
            <span className="save-text-saved">Saved</span>
          </span>
          <span className="sr-only">{shown === 'saving' ? 'Saving…' : 'Saved'}</span>
        </span>
      </button>
      <span className="sr-only" aria-live="polite">
        {shown === 'saved' ? 'Saved' : ''}
      </span>
    </>
  );
}

// The same steaming cup for a wait that isn't a save. The caller owns `busy` and reports the outcome.
export function BusyButton({
  label,
  busyLabel,
  busy,
  disabled,
  onClick,
}: {
  label: string;
  busyLabel: string;
  busy: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="btn btn-primary save-button"
      data-phase={busy ? 'saving' : 'idle'}
      disabled={disabled}
      // Not `disabled` while busy: that would drop keyboard focus from the button.
      aria-disabled={busy || undefined}
      aria-busy={busy}
      onClick={busy ? undefined : onClick}
    >
      <span className="save-layer" data-on={!busy} aria-hidden={busy}>
        {label}
      </span>
      <span className="save-layer save-layer-cup" data-on={busy} aria-hidden={!busy}>
        <Cup />
        {busyLabel}
      </span>
    </button>
  );
}
