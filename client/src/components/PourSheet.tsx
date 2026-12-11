import { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, type Transition } from 'motion/react';
import * as m from 'motion/react-m';
import {
  LATTE_ART_PATTERNS,
  MILK_DRINKS,
  type LatteArtPattern,
  type MilkDrink,
  type Shot,
} from '@brewlab/shared';
import { api } from '../lib/api';
import { LATTE_ART_LABELS, MILK_DRINK_LABELS } from '../lib/format';
import { preparePhoto } from '../lib/photo';
import { Banner, Working } from './ui';

// After animate-ui's Highlight: one surface springs to the chosen chip and fades when none is.
const HIGHLIGHT: Transition = { type: 'spring', stiffness: 500, damping: 40 };
// The pattern row grows in under the drinks rather than pushing Save down in one jump.
const REVEAL: Transition = { duration: 0.28, ease: [0.25, 0.1, 0.35, 1] };

// A row of single-choice chips. Pressing the chosen one again clears it.
function Choices<T extends string>({
  label,
  options,
  labels,
  value,
  onChange,
}: {
  label: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: T | null;
  onChange: (next: T | null) => void;
}) {
  const id = useId();
  return (
    <div className="stack-sm">
      <span className="field-label" id={`${id}-label`}>
        {label}
      </span>
      <div className="pour-choices" role="group" aria-labelledby={`${id}-label`}>
        {options.map((option) => {
          const on = option === value;
          return (
            <m.button
              key={option}
              type="button"
              className="toggle pour-choice"
              aria-pressed={on}
              data-pressed={on || undefined}
              whileTap={{ scale: 0.97 }}
              onClick={() => onChange(on ? null : option)}
            >
              <AnimatePresence initial={false}>
                {on ? (
                  <m.span
                    className="pour-highlight"
                    layoutId={`${id}-highlight`}
                    transition={HIGHLIGHT}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0.15 } }}
                    aria-hidden="true"
                  />
                ) : null}
              </AnimatePresence>
              <span className="pour-choice-label">{labels[option]}</span>
            </m.button>
          );
        })}
      </div>
    </div>
  );
}

// What saving does to the photo: leave it, put this one up, or take it down.
type PhotoChange =
  { kind: 'keep' } | { kind: 'set'; blob: Blob; preview: string } | { kind: 'remove' };

// The milk drink, pattern and cup photo that followed a shot. Shown inside a Modal.
export default function PourSheet({
  shot,
  onSaved,
  onSavingChange,
  onDone,
}: {
  shot: Shot;
  onSaved: (shot: Shot) => void;
  // The Modal MUST NOT close mid-save, or a failed upload's error goes with it.
  onSavingChange: (saving: boolean) => void;
  onDone: () => void;
}) {
  const [drink, setDrink] = useState<MilkDrink | null>(shot.milkDrink);
  const [pattern, setPattern] = useState<LatteArtPattern | null>(shot.latteArt);
  const [photo, setPhoto] = useState<PhotoChange>({ kind: 'keep' });
  const [preparing, setPreparing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const preview = photo.kind === 'set' ? photo.preview : null;
  useEffect(() => () => (preview ? URL.revokeObjectURL(preview) : undefined), [preview]);
  const shownPhoto =
    photo.kind === 'set' ? photo.preview : photo.kind === 'remove' ? null : shot.photoUrl;

  async function pickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Cleared so picking the same file again still fires a change.
    e.target.value = '';
    if (!file) return;
    setPreparing(true);
    setError(null);
    try {
      const blob = await preparePhoto(file);
      setPhoto({ kind: 'set', blob, preview: URL.createObjectURL(blob) });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPreparing(false);
    }
  }

  function pickDrink(next: MilkDrink | null) {
    setDrink(next);
    if (!next) setPattern(null);
  }

  // The pour and the photo save separately; each one that lands is shown at once,
  // so a failed photo upload can be retried without losing the drink and pattern.
  async function save() {
    setSaving(true);
    onSavingChange(true);
    setError(null);
    const path = `/shots/${encodeURIComponent(shot.id)}`;
    try {
      if (drink !== shot.milkDrink || pattern !== shot.latteArt) {
        onSaved(
          await api<Shot>(`${path}/pour`, {
            method: 'PUT',
            body: { milkDrink: drink, latteArt: pattern },
          }),
        );
      }
      if (photo.kind === 'set') {
        onSaved(await api<Shot>(`${path}/photo`, { method: 'PUT', body: photo.blob }));
      } else if (photo.kind === 'remove') {
        onSaved(await api<Shot>(`${path}/photo`, { method: 'DELETE' }));
      }
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    } finally {
      onSavingChange(false);
    }
  }

  return (
    <div className="pour-sheet">
      <div className="pour-sheet-photo">
        <button
          type="button"
          className="pour-photo-target"
          onClick={() => fileInput.current?.click()}
          disabled={preparing || saving}
          aria-busy={preparing}
          aria-label={shownPhoto ? 'Replace the photo of the cup' : 'Add a photo of the cup'}
        >
          {shownPhoto ? (
            <img className="pour-photo" src={shownPhoto} alt="" />
          ) : (
            <span className="pour-photo pour-photo-empty">
              {preparing ? <Working label="Preparing" /> : 'Add a photo of the cup'}
            </span>
          )}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          hidden
          onChange={pickPhoto}
          data-testid="pour-photo-input"
        />
        <div className="pour-photo-actions">
          {shownPhoto ? (
            <div className="row">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => fileInput.current?.click()}
                disabled={preparing || saving}
              >
                {preparing ? <Working label="Preparing" /> : 'Replace photo'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setPhoto(shot.photoUrl ? { kind: 'remove' } : { kind: 'keep' })}
                disabled={saving}
              >
                Remove
              </button>
            </div>
          ) : (
            <span className="hint">Taken from above works best. Location data is stripped.</span>
          )}
        </div>
      </div>

      <Choices
        label="Drink"
        options={MILK_DRINKS}
        labels={MILK_DRINK_LABELS}
        value={drink}
        onChange={pickDrink}
      />

      <AnimatePresence initial={false}>
        {drink ? (
          <m.div
            key="pattern"
            className="pour-reveal"
            // The sheet's 22px gap opens with it; -4px is .pour-reveal's resting margin.
            initial={{ height: 0, marginTop: -26, opacity: 0, filter: 'blur(4px)' }}
            animate={{
              height: 'auto',
              marginTop: -4,
              opacity: 1,
              filter: 'blur(0px)',
              transitionEnd: { filter: 'none' },
            }}
            exit={{ height: 0, marginTop: -26, opacity: 0, filter: 'blur(4px)' }}
            transition={REVEAL}
          >
            <Choices
              label="Pattern"
              options={LATTE_ART_PATTERNS}
              labels={LATTE_ART_LABELS}
              value={pattern}
              onChange={setPattern}
            />
          </m.div>
        ) : null}
      </AnimatePresence>

      {error ? <Banner kind="bad">{error}</Banner> : null}

      <div className="row">
        <button
          type="button"
          className="btn btn-primary"
          onClick={save}
          disabled={saving || preparing}
        >
          {saving ? <Working label="Saving" /> : 'Save pour'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onDone} disabled={saving}>
          Cancel
        </button>
      </div>
    </div>
  );
}
