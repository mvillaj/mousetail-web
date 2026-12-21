import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { useToast } from '../Toast';

type Phase = 'idle' | 'saving' | 'saved';

// How long the check stays before the label returns.
const SAVED_MS = 1600;

// Steam dashes as [x, y, width]; the cup is drawn on a 32 unit grid and cropped to what it covers.
const STEAM = [
  [13, 3, 3.5],
  [8, 5.6, 5],
  [14, 8.2, 8],
  [8.5, 10.8, 8],
  [11, 13.4, 5],
];

// Flat cup, two-toned: the right half is the same fill under a faint wash.
function Cup({ saved }: { saved: boolean }) {
  return (
    // Saved has no steam, so the frame drops to centre the cup against the text.
    <svg className="save-cup" viewBox={`4 ${saved ? 8.5 : 1.5} 27 28`} aria-hidden="true">
      {saved
        ? null
        : STEAM.map(([x, y, w], i) => (
            <rect
              key={y}
              className="save-steam"
              style={{ '--i': i } as CSSProperties}
              x={x}
              y={y}
              width={w}
              height="1.8"
              rx=".9"
            />
          ))}
      <g className="save-cup-body">
        <path d="M6 16h16l-1.4 12q-.1 1-1.1 1H8.5q-1 0-1.1-1z" />
        <path className="save-cup-shade" d="M14 16h8l-1.4 12q-.1 1-1.1 1H14z" />
      </g>
      <path
        className="save-cup-handle"
        d="M21.6 18.4h1.5a3 3 0 0 1 0 6h-1.9"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      {saved ? (
        <path
          className="save-tick"
          pathLength="1"
          d="M10.6 22.4l2.6 2.6 5-5.2"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : null}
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
      toast({ kind: 'error', title: 'Not saved', description: (err as Error).message });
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
        <span className="save-layer" data-on={shown === 'saving'} aria-hidden={shown !== 'saving'}>
          <Cup saved={false} />
          Saving…
        </span>
        <span className="save-layer" data-on={shown === 'saved'} aria-hidden={shown !== 'saved'}>
          <Cup saved />
          Saved
        </span>
      </button>
      <span className="sr-only" aria-live="polite">
        {shown === 'saved' ? 'Saved' : ''}
      </span>
    </>
  );
}
