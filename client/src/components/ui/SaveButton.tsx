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
}: {
  label: string;
  onSave: () => Promise<void>;
  disabled?: boolean;
}) {
  const toast = useToast();
  const [phase, setPhase] = useState<Phase>('idle');
  const reset = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(reset.current), []);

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
        data-phase={phase}
        disabled={disabled}
        // Not `disabled` while saving: that would drop keyboard focus from the button.
        aria-disabled={phase === 'saving' || undefined}
        aria-busy={phase === 'saving'}
        onClick={save}
      >
        <span className="save-layer" data-on={phase === 'idle'} aria-hidden={phase !== 'idle'}>
          {label}
        </span>
        <span className="save-layer" data-on={phase === 'saving'} aria-hidden={phase !== 'saving'}>
          <Working label="Saving…" />
        </span>
        <span className="save-layer" data-on={phase === 'saved'} aria-hidden={phase !== 'saved'}>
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
      <span className="sr-only" role="status">
        {phase === 'saved' ? 'Saved' : ''}
      </span>
    </>
  );
}
