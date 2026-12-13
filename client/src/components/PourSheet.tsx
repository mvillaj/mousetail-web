import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { Camera, Coffee } from 'lucide-react';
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
import {
  CENTRED,
  maxCropZoom,
  prepareCropPreview,
  preparePhoto,
  type SquareCrop,
} from '../lib/photo';
import { Plus } from './NavIcons';
import FadeInPhoto from './FadeInPhoto';
import PhotoCrop from './PhotoCrop';
import { Banner, Working } from './ui';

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
  // Where the last press landed, so the fill pours out from (and drains back to) that spot.
  const [origin, setOrigin] = useState<{ option: T; x: number; y: number } | null>(null);

  function press(option: T, e: React.MouseEvent<HTMLButtonElement>) {
    const chip = e.currentTarget;
    const box = chip.getBoundingClientRect();
    // The box is shrunk by whileTap's scale; the fill is laid out on the chip's own size.
    const scale = chip.offsetWidth ? box.width / chip.offsetWidth : 1;
    // A key press reports no pointer (detail 0), so it pours from the centre.
    setOrigin(
      e.detail === 0
        ? { option, x: chip.offsetWidth / 2, y: chip.offsetHeight / 2 }
        : { option, x: (e.clientX - box.left) / scale, y: (e.clientY - box.top) / scale },
    );
    onChange(option === value ? null : option);
  }

  return (
    <div className="stack-sm">
      <span className="field-label" id={`${id}-label`}>
        {label}
      </span>
      <div className="pour-choices" role="group" aria-labelledby={`${id}-label`}>
        {options.map((option) => {
          const on = option === value;
          const style: (CSSProperties & Record<'--pour-x' | '--pour-y', string>) | undefined =
            origin?.option === option
              ? { '--pour-x': `${origin.x}px`, '--pour-y': `${origin.y}px` }
              : undefined;
          return (
            <m.button
              key={option}
              type="button"
              className="toggle pour-choice"
              aria-pressed={on}
              data-pressed={on || undefined}
              style={style}
              whileTap={{ scale: 0.97 }}
              onClick={(e) => press(option, e)}
            >
              <span className="pour-highlight" aria-hidden="true" />
              <span className="pour-choice-label">{labels[option]}</span>
            </m.button>
          );
        })}
      </div>
    </div>
  );
}

// What saving does to the photo: leave it, put up the square `crop` of this file, or take it down.
type PhotoChange =
  | { kind: 'keep' }
  | {
      kind: 'set';
      file: Blob;
      width: number;
      height: number;
      preview: string;
      crop: SquareCrop;
      // Set by the first crop change, so the drag hint goes however the photo was moved.
      moved: boolean;
    }
  | { kind: 'remove' };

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
  // The whole photo box, not just the small plus, plays the plus's turn.
  const [photoHovered, setPhotoHovered] = useState(false);
  const [photoFocused, setPhotoFocused] = useState(false);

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
      // The preview is shrunk and turned upright; the square is cut from the original on save.
      const { preview, width, height } = await prepareCropPreview(file);
      setPhoto({
        kind: 'set',
        file,
        width,
        height,
        preview: URL.createObjectURL(preview),
        crop: CENTRED,
        moved: false,
      });
      // The box under the pointer is about to give way to the crop window, so it never sees the
      // pointer leave; reset here, or the plus is already "hovered" when Remove brings it back.
      setPhotoHovered(false);
      setPhotoFocused(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPreparing(false);
    }
  }

  function changeCrop(update: (crop: SquareCrop) => SquareCrop) {
    setPhoto((p) => (p.kind === 'set' ? { ...p, crop: update(p.crop), moved: true } : p));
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
        const square = await preparePhoto(photo.file, photo.crop);
        onSaved(await api<Shot>(`${path}/photo`, { method: 'PUT', body: square }));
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
        {photo.kind === 'set' ? (
          <div className="pour-photo-target pour-photo-cropping">
            <PhotoCrop
              // A fresh window for each photo, so nothing from the last one carries over.
              key={photo.preview}
              className="pour-photo"
              src={photo.preview}
              width={photo.width}
              height={photo.height}
              crop={photo.crop}
              moved={photo.moved}
              onChange={changeCrop}
              // The square was read when the save began; moving it now would show one that isn't saved.
              disabled={saving}
            />
          </div>
        ) : (
          <button
            type="button"
            className="pour-photo-target"
            onClick={() => fileInput.current?.click()}
            disabled={preparing || saving}
            aria-busy={preparing}
            aria-label={shownPhoto ? 'Replace the photo of the cup' : 'Add a photo of the cup'}
            onPointerEnter={() => setPhotoHovered(true)}
            onPointerLeave={() => setPhotoHovered(false)}
            // Keyboard focus only, so a click doesn't replay the turn.
            onFocus={(e) => setPhotoFocused(e.currentTarget.matches(':focus-visible'))}
            onBlur={() => setPhotoFocused(false)}
          >
            {shownPhoto ? (
              <FadeInPhoto className="pour-photo" src={shownPhoto} alt="" />
            ) : (
              <span className="pour-photo pour-photo-empty">
                {preparing ? (
                  <Working label="Preparing" />
                ) : (
                  <span className="pour-photo-icons" aria-hidden="true">
                    <Coffee />
                    <Plus className="pour-photo-plus" animate={photoHovered || photoFocused} />
                    <Camera />
                  </span>
                )}
              </span>
            )}
          </button>
        )}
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
            <div className="row pour-photo-controls">
              {photo.kind === 'set' ? (
                <input
                  type="range"
                  className="pour-zoom"
                  aria-label="Zoom"
                  min={1}
                  max={maxCropZoom(photo.width, photo.height)}
                  step={0.01}
                  value={photo.crop.zoom}
                  onChange={(e) => {
                    const zoom = Number(e.target.value);
                    changeCrop((crop) => ({ ...crop, zoom }));
                  }}
                  // Too small to zoom at all: any closer and the square would come out blurry.
                  disabled={saving || maxCropZoom(photo.width, photo.height) <= 1}
                />
              ) : null}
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
