import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { useToast } from '../Toast';
import { Working } from './Feedback';

type Phase = 'idle' | 'saving' | 'saved';

// How long the check stays before the label returns.
const SAVED_MS = 1600;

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
          <Working label="Saving…" />
        </span>
        <span className="save-layer" data-on={shown === 'saved'} aria-hidden={shown !== 'saved'}>
          <svg
            className="save-check"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle className="save-check-ring" cx="12" cy="12" r="9" pathLength="1" />
            <path className="save-check-tick" d="M8 12.5l2.7 2.7L16 9.5" pathLength="1" />
          </svg>
          Saved
        </span>
      </button>
      <span className="sr-only" aria-live="polite">
        {shown === 'saved' ? 'Saved' : ''}
      </span>
    </>
  );
}
