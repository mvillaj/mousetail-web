import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import { Check, ChevronDown, Image, ImagePlus, Sparkles, ZoomIn, ZoomOut } from 'lucide-react';
import { asUrl, type Coffee, type CoffeeExtraction } from '@brewlab/shared';
import { api } from '../lib/api';
import { useAi } from '../lib/ai';
import { bagRead, fillFrom, stillMissing, toCheck, type BagRead } from '../lib/bagRead';
import { preparePhoto, prepareScan } from '../lib/photo';
import { useActive } from '../hooks/useActive';
import { useLeaveGuard } from '../hooks/useLeaveGuard';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { usePhotoEdit } from '../hooks/usePhotoEdit';
import { useTitleGone } from '../hooks/useTitleGone';
import { Banner, Field, Modal, Working } from './ui';
import Checkbox from './Checkbox';
import { Camera } from './NavIcons';
import FadeInPhoto from './FadeInPhoto';
import PhotoCrop, { CroppedPhoto, PhotoZoom } from './PhotoCrop';
import { PROCESSES, ROAST_LEVELS } from '../lib/format';

// The add and edit coffee page: the profile editor's strip and sheet, with the coffee's own fields.
export default function CoffeeForm({
  existing,
  back,
  onSaved,
}: {
  existing?: Coffee;
  back: { to: string; label: string };
  onSaved: (c: Coffee) => void;
}) {
  // What the server holds, as far as this form knows: what it opened on, then what it last saved.
  const [initial, setInitial] = useState(() => ({
    name: existing?.name ?? '',
    roaster: existing?.roaster ?? '',
    origin: existing?.origin ?? '',
    region: existing?.region ?? '',
    producer: existing?.producer ?? '',
    varietal: existing?.varietal ?? '',
    process: existing?.process ?? '',
    roastLevel: existing?.roastLevel ?? '',
    altitudeMasl: existing?.altitudeMasl ?? '',
    roastDate: existing?.roastDate ?? '',
    tastingNotes: (existing?.tastingNotes ?? []).join(', '),
    url: existing?.url ?? '',
    notes: existing?.notes ?? '',
    isPublic: existing?.isPublic ?? false,
  }));
  const [form, setForm] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const {
    photo,
    shown: shownPhoto,
    preparing,
    pick,
    changeCrop,
    remove,
  } = usePhotoEdit(existing?.photoUrl);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // Set when the photo upload failed, so saving again updates rather than duplicates.
  const [created, setCreated] = useState<Coffee | null>(null);

  const edited = photo.kind !== 'keep' || JSON.stringify(form) !== JSON.stringify(initial);
  useLeaveGuard(
    edited && !busy,
    existing || created
      ? 'Leave without saving? Your changes to this coffee will be lost.'
      : 'Leave without adding it? This coffee will be lost.',
  );

  const [titleRef, titleGone] = useTitleGone();
  // Save is always in reach but the message may not be, so bring it into view.
  const errorBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorBox.current?.scrollIntoView({ block: 'center' });
  }, [error]);

  // Picking or removing swaps the control that had keyboard focus for another; the next one takes it.
  const focusNext = useRef<'photo' | 'tile' | null>(null);
  const takeFocus = (as: 'photo' | 'tile', el: HTMLElement | null | undefined) => {
    if (!el || focusNext.current !== as) return;
    focusNext.current = null;
    el.focus({ preventScroll: true });
  };
  // On a phone the photo is a cover, and its controls open over the page.
  const phone = useMediaQuery('(max-width: 600px)');
  // The photo its dialog opened on, which was on screen already and needn't fade in again.
  const [editingPhoto, setEditingPhoto] = useState<string | null>(null);

  async function pickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Cleared so picking the same file again still fires a change.
    e.target.value = '';
    if (!file) return;
    setPhotoError(null);
    try {
      focusNext.current = photo.kind === 'set' ? null : 'photo';
      await pick(file);
    } catch (err) {
      focusNext.current = null;
      setPhotoError((err as Error).message);
    }
  }

  function removePhoto() {
    focusNext.current = 'tile';
    setEditingPhoto(null);
    setPhotoError(null);
    remove();
  }

  const ai = useAi();
  // Folded to start with on a phone, where it would push the coffee's own fields off the screen.
  const [aiOpen, setAiOpen] = useState(!phone);
  const [paste, setPaste] = useState('');
  const [reading, setReading] = useState<'paste' | 'photo' | null>(null);
  const [read, setRead] = useState<BagRead | null>(null);
  const scanInput = useRef<HTMLInputElement>(null);
  const [atScan, scanHandlers] = useActive();
  // Shown by the button: the form's own error sits below the fold.
  const [readError, setReadError] = useState<string | null>(null);

  const aiHeading = useRef<HTMLElement>(null);
  // Folding hides the button that was pressed. From a keyboard, focus moves to the heading; after a tap that would only draw a ring.
  const byKeyboard = useRef(false);
  const notePress = (e: React.MouseEvent) => (byKeyboard.current = e.detail === 0);
  // On a phone the first read folds the section down to its result. After that it stays as the person leaves it.
  function showRead() {
    if (!phone) return setAiOpen(true);
    if (read) return;
    if (byKeyboard.current) aiHeading.current?.focus({ preventScroll: true });
    setAiOpen(false);
  }

  // Fills the form rather than saving, so everything stays reviewable and gaps are named.
  async function readBag(e: React.MouseEvent) {
    notePress(e);
    setReading('paste');
    setError(null);
    setReadError(null);
    try {
      const x = await api<CoffeeExtraction>('/ai/extract-coffee', {
        method: 'POST',
        body: { text: paste },
      });
      setForm((f) => ({
        ...f,
        ...fillFrom(f, x),
        // A pasted link doubles as the coffee's link.
        url: asUrl(paste) ?? f.url,
      }));
      setRead((earlier) => bagRead(asUrl(paste) ? 'page' : 'text', x, earlier));
      showRead();
    } catch (err) {
      setReadError((err as Error).message);
      // Folded away, it would hide what went wrong.
      setAiOpen(true);
    } finally {
      setReading(null);
    }
  }

  // Fills only what's blank, so the back of the bag adds to the front and never overwrites typing.
  async function scanBag(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Cleared so picking the same file again still fires a change.
    e.target.value = '';
    if (!file) return;
    setReading('photo');
    setError(null);
    setPhotoError(null);
    setReadError(null);
    try {
      const x = await api<CoffeeExtraction>('/ai/extract-coffee-photo', {
        method: 'POST',
        body: await prepareScan(file),
      });
      setForm((f) => ({ ...f, ...fillFrom(f, x, { onlyBlanks: true }) }));
      setRead((earlier) => bagRead('photo', x, earlier));
      // Before the photo, which takes a moment: the result would open only to fold away.
      showRead();
      // The details are in by now, so a photo that can't be kept is the photo's problem, not the read's.
      if (photo.kind !== 'set') await pick(file).catch((err: Error) => setPhotoError(err.message));
    } catch (err) {
      setReadError((err as Error).message);
      // Folded away, it would hide what went wrong.
      setAiOpen(true);
    } finally {
      setReading(null);
    }
  }

  const check = read ? toCheck(form, read) : [];
  const missing = read ? stillMissing(form, read) : [];
  // Folded on a phone, the section's heading is the result itself.
  const summarised = phone && read !== null && !aiOpen && !readError;

  const set =
    (k: keyof typeof form) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = {
        ...form,
        origin: form.origin || null,
        region: form.region || null,
        producer: form.producer || null,
        varietal: form.varietal || null,
        process: form.process || null,
        roastLevel: form.roastLevel || null,
        altitudeMasl: form.altitudeMasl === '' ? null : Number(form.altitudeMasl),
        roastDate: form.roastDate || null,
        url: form.url || null,
        notes: form.notes || null,
        tastingNotes: form.tastingNotes
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      };
      const target = existing ?? created;
      // Only what was edited: the form may have opened on a copy older than the server's.
      const edits = existing
        ? Object.fromEntries(
            Object.entries(body).filter(([k]) => {
              const key = k as keyof typeof form;
              return form[key] !== initial[key];
            }),
          )
        : body;
      let saved = target
        ? await api<Coffee>(`/coffees/${target.id}`, { method: 'PATCH', body: edits })
        : await api<Coffee>('/coffees', { method: 'POST', body });
      if (!target) setCreated(saved);
      setInitial(form);
      try {
        if (photo.kind === 'set') {
          saved = await api<Coffee>(`/coffees/${saved.id}/photo`, {
            method: 'PUT',
            body: await preparePhoto(photo.file, photo.crop),
          });
        } else if (photo.kind === 'remove') {
          saved = await api<Coffee>(`/coffees/${saved.id}/photo`, { method: 'DELETE' });
        }
      } catch (err) {
        throw new Error(
          `The coffee is saved, but the photo didn't save: ${(err as Error).message}`,
        );
      }
      // Still busy, so the page this leaves doesn't ask about unsaved changes on the way out.
      onSaved(saved);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const title = existing ? 'Edit coffee' : 'Add coffee';

  const cropWindow =
    photo.kind === 'set' ? (
      <div
        className="bag-crop-place"
        // The empty tile it replaces is a little taller.
        data-settling={existing?.photoUrl ? undefined : ''}
        ref={(el) => takeFocus('photo', el?.querySelector<HTMLElement>('.photo-crop'))}
      >
        <PhotoCrop
          // A fresh window for each photo, so nothing from the last one carries over.
          key={photo.preview}
          className="bag-crop"
          src={photo.preview}
          width={photo.width}
          height={photo.height}
          crop={photo.crop}
          hint={false}
          fadeIn={photo.preview !== editingPhoto}
          onChange={changeCrop}
          // The square was read when the save began; moving it now would show one that isn't saved.
          disabled={busy}
        />
      </div>
    ) : null;
  // Each row is always here and opens when it has something in it, so a new photo doesn't push the page down in one jump.
  const zoom = (
    <div className="photo-row" data-open={photo.kind === 'set' || undefined}>
      {photo.kind === 'set' ? (
        <div className="bag-zoom">
          <ZoomOut aria-hidden="true" />
          <PhotoZoom
            width={photo.width}
            height={photo.height}
            crop={photo.crop}
            onChange={changeCrop}
            disabled={busy}
          />
          <ZoomIn aria-hidden="true" />
        </div>
      ) : null}
    </div>
  );
  const photoTile = (
    <button
      ref={(el) => takeFocus('tile', el)}
      type="button"
      className="photo-tile"
      data-filled={shownPhoto ? '' : undefined}
      onClick={() => fileInput.current?.click()}
      disabled={preparing || busy || reading === 'photo'}
      aria-busy={preparing}
      aria-describedby="photo-hint"
    >
      {shownPhoto ? (
        <FadeInPhoto className="coffee-photo" src={shownPhoto} alt="" decoding="async" />
      ) : null}
      <span className="photo-tile-label">
        {preparing ? (
          <Working label="Preparing" />
        ) : shownPhoto ? (
          'Replace photo'
        ) : (
          <>
            <ImagePlus aria-hidden="true" />
            Add photo
          </>
        )}
      </span>
    </button>
  );
  // A saved photo's tile replaces it when pressed; on a phone there's no tile once there's a photo.
  const photoActions = (
    <div className="photo-row" data-open={shownPhoto ? '' : undefined}>
      {shownPhoto ? (
        <div className="coffee-photo-actions">
          {cropWindow || phone ? (
            <button
              type="button"
              className="btn btn-sm btn-text"
              onClick={() => fileInput.current?.click()}
              disabled={preparing || busy || reading === 'photo'}
              aria-busy={preparing}
            >
              {preparing ? (
                <Working label="Preparing" />
              ) : (
                <>
                  <Image aria-hidden="true" />
                  Replace photo
                </>
              )}
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-sm btn-text btn-danger"
            onClick={removePhoto}
            // A replacement on its way would undo it.
            disabled={preparing || busy}
            aria-label="Remove photo"
          >
            Remove
          </button>
        </div>
      ) : null}
    </div>
  );
  const photoHint = (
    <>
      <div className="photo-row" data-open={cropWindow ? '' : undefined}>
        {cropWindow ? <span className="photo-hint">Drag the photo to reposition it.</span> : null}
      </div>
      <span className="photo-hint photo-hint-privacy" id="photo-hint">
        Location data is removed before uploading.
      </span>
    </>
  );
  const photoProblem = photoError ? <Banner kind="bad">{photoError}</Banner> : null;

  return (
    <>
      {/* The profile editor's own classes, so both pages keep one strip, one sheet and one phone bar. */}
      <form onSubmit={submit} className="profile-editor coffee-form" aria-labelledby="coffee-title">
        <div className="profile-strip" data-title-gone={titleGone || undefined}>
          <Link className="back small dim" to={back.to}>
            ← {back.label}
          </Link>
          <div className="profile-strip-what">
            <div className="profile-strip-text">
              <span className="profile-strip-name">{form.name || title}</span>
              <span className="profile-strip-figures">{form.roaster}</span>
            </div>
            <div className="profile-readout">
              <span className="profile-readout-yield">{form.name || 'New coffee'}</span>
              <span className="profile-readout-rest">{form.roaster}</span>
            </div>
          </div>
          <div className="row profile-actions">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || preparing || reading === 'photo'}
            >
              {busy ? 'Saving…' : existing ? 'Save changes' : 'Add coffee'}
            </button>
          </div>
        </div>

        <Link className="back small dim profile-phone-back" to={back.to}>
          ← {back.label}
        </Link>

        <div className="profile-sheet">
          <h1 id="coffee-title" ref={titleRef}>
            {title}
          </h1>
          {error ? (
            <div className="coffee-error" role="alert" ref={errorBox}>
              <Banner kind="bad">{error}</Banner>
            </div>
          ) : null}
          {!existing ? (
            <div className="ai-panel bag-read">
              <details open={aiOpen} onToggle={(e) => setAiOpen(e.currentTarget.open)}>
                <summary ref={aiHeading}>
                  {summarised ? (
                    <div className="bag-read-summary">
                      <h2>
                        <Check aria-hidden="true" />
                        Coffee details imported.
                      </h2>
                      <p>
                        {check.length
                          ? `Review before saving, especially ${check.join(', ')}.`
                          : 'Review them before saving.'}
                      </p>
                    </div>
                  ) : (
                    <div>
                      <p className="note-eyebrow ai-eyebrow">
                        <Sparkles aria-hidden="true" />
                        AI-assisted
                      </p>
                      <h2>Fill in from the bag</h2>
                    </div>
                  )}
                  <ChevronDown className="bag-read-chevron" aria-hidden="true" />
                </summary>
                <div className="bag-read-body">
                  <p className="bag-read-lead">
                    Scan your coffee bag or paste a link to the roaster&apos;s website to fill in
                    the details.
                  </p>
                  <textarea
                    value={paste}
                    onChange={(e) => setPaste(e.target.value)}
                    disabled={!ai.enabled}
                    rows={2}
                    aria-label="Link or bag copy"
                    aria-describedby="bag-read-note"
                    placeholder="Paste a link or text from the bag…"
                  />
                  <div className="bag-read-actions">
                    <input
                      ref={scanInput}
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={scanBag}
                      data-testid="scan-input"
                    />
                    <button
                      type="button"
                      className="btn btn-sm btn-text bag-read-scan"
                      {...scanHandlers}
                      onClick={(e) => {
                        notePress(e);
                        scanInput.current?.click();
                      }}
                      disabled={!ai.enabled || reading !== null || preparing}
                      aria-busy={reading === 'photo'}
                      aria-describedby="bag-read-note"
                    >
                      {reading === 'photo' ? (
                        <Working label="Scanning" />
                      ) : (
                        <>
                          <Camera animate={atScan} />
                          Scan bag
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={readBag}
                      disabled={!ai.enabled || reading !== null || paste.trim().length < 10}
                      aria-busy={reading === 'paste'}
                    >
                      {reading === 'paste' ? <Working label="Reading" /> : 'Fill in details'}
                    </button>
                  </div>
                  <p className="bag-read-note" id="bag-read-note">
                    {ai.enabled
                      ? 'Powered by Anthropic. Review the imported details before saving.'
                      : ai.reason}
                  </p>
                  {readError ? (
                    <div className="bag-read-reveal" role="alert">
                      <div>
                        <Banner kind="bad">{readError}</Banner>
                      </div>
                    </div>
                  ) : null}
                  {read ? (
                    <div className="bag-read-reveal">
                      <div>
                        <div className="bag-read-result">
                          <h3>
                            <Check aria-hidden="true" />
                            Coffee details imported.
                          </h3>
                          {check.length ? (
                            <p>
                              <strong>Check {check.join(', ')}</strong>: not on the{' '}
                              {read.from === 'page' ? 'page' : 'bag'}, so it&apos;s a best guess.
                            </p>
                          ) : null}
                          {missing.length ? <p>Still missing: {missing.join(', ')}.</p> : null}
                          {missing.length && read.from === 'photo' ? (
                            <button
                              type="button"
                              className="btn btn-sm btn-text"
                              onClick={() => scanInput.current?.click()}
                              disabled={!ai.enabled || reading !== null || preparing}
                            >
                              Scan another side of the bag to fill in more.
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
              </details>
              {/* Always here, and outside the fold, so a screen reader hears each read finish. */}
              <span className="sr-only" role="status">
                {read && !reading && !readError ? 'Coffee details imported.' : null}
              </span>
              {/* Drawn while it's away too, so it can open and close with the fold. */}
              {phone ? (
                <div
                  className="bag-read-again"
                  inert={!(summarised && missing.length > 0 && read.from === 'photo')}
                >
                  <div>
                    <button
                      type="button"
                      className="btn btn-sm btn-text"
                      onClick={() => scanInput.current?.click()}
                      disabled={!ai.enabled || reading !== null || preparing}
                      aria-busy={reading === 'photo'}
                    >
                      {reading === 'photo' ? <Working label="Scanning" /> : 'Scan another side'}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Outside both layouts, so turning the phone with the picker open doesn't lose the photo. */}
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            hidden
            onChange={pickPhoto}
            data-testid="photo-input"
          />
          {phone ? (
            <div className="coffee-cover">
              {shownPhoto ? (
                <button
                  ref={(el) => (editingPhoto ? undefined : takeFocus('photo', el))}
                  type="button"
                  className="coffee-cover-photo"
                  onClick={() => setEditingPhoto(shownPhoto)}
                  disabled={busy}
                >
                  <span className="coffee-cover-frame">
                    {photo.kind === 'set' ? (
                      <CroppedPhoto
                        src={photo.preview}
                        width={photo.width}
                        height={photo.height}
                        crop={photo.crop}
                      />
                    ) : (
                      <FadeInPhoto
                        className="coffee-photo"
                        src={shownPhoto}
                        alt=""
                        decoding="async"
                      />
                    )}
                  </span>
                  <span className="coffee-cover-edit">Edit photo</span>
                </button>
              ) : (
                <>
                  {photoTile}
                  <span className="photo-hint" id="photo-hint">
                    Location data is removed before uploading.
                  </span>
                </>
              )}
              {editingPhoto ? null : photoProblem}
            </div>
          ) : null}

          <section className="coffee-details" aria-labelledby="coffee-details">
            <div className="profile-section-head">
              <h2 id="coffee-details">Coffee details</h2>
            </div>
            <div className={phone ? undefined : 'coffee-identity'}>
              {phone ? null : (
                <div className="coffee-identity-photo">
                  {cropWindow ?? photoTile}
                  {zoom}
                  {photoActions}
                  {photoHint}
                  {photoProblem}
                </div>
              )}
              <div className="coffee-column">
                <Field label="Coffee name">
                  <input
                    value={form.name}
                    onChange={set('name')}
                    required
                    placeholder="Guji Uraga"
                  />
                </Field>
                <Field label="Roaster">
                  <input
                    value={form.roaster}
                    onChange={set('roaster')}
                    required
                    placeholder="Onyx Coffee Lab"
                  />
                </Field>
                <Field label="Roaster's product page">
                  <input
                    type="url"
                    value={form.url}
                    onChange={set('url')}
                    placeholder="https://roaster.com/..."
                  />
                </Field>
              </div>
            </div>
          </section>

          <section className="profile-section" aria-labelledby="coffee-from">
            <div className="profile-section-head">
              <h2 id="coffee-from">Where it&apos;s from</h2>
            </div>
            <div className="grid coffee-fields">
              <Field label="Origin">
                <input value={form.origin} onChange={set('origin')} placeholder="Ethiopia" />
              </Field>
              <Field label="Region">
                <input value={form.region} onChange={set('region')} placeholder="Guji" />
              </Field>
              <div className="coffee-field-long">
                <Field label="Producer">
                  <input value={form.producer} onChange={set('producer')} />
                </Field>
              </div>
              <div className="coffee-field-long">
                <Field label="Varietal">
                  <input value={form.varietal} onChange={set('varietal')} placeholder="Heirloom" />
                </Field>
              </div>
              <Field label="Process">
                <select value={form.process} onChange={set('process')}>
                  <option value="">—</option>
                  {PROCESSES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Altitude (masl)">
                <input type="number" value={form.altitudeMasl} onChange={set('altitudeMasl')} />
              </Field>
            </div>
          </section>

          <section className="profile-section" aria-labelledby="coffee-roast">
            <div className="profile-section-head">
              <h2 id="coffee-roast">The roast</h2>
            </div>
            <div className="grid coffee-fields">
              <Field label="Roast level">
                <select value={form.roastLevel} onChange={set('roastLevel')}>
                  <option value="">—</option>
                  {ROAST_LEVELS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Roast date" hint="Used to show days off roast.">
                <input
                  type="date"
                  value={form.roastDate ? form.roastDate.slice(0, 10) : ''}
                  max={new Date().toLocaleDateString('en-CA')}
                  onChange={set('roastDate')}
                />
              </Field>
            </div>
          </section>

          <section className="profile-section" aria-labelledby="coffee-cup">
            <div className="profile-section-head">
              <h2 id="coffee-cup">In the cup</h2>
            </div>
            <div className="coffee-column">
              <Field label="Tasting notes" hint="Comma separated.">
                <input
                  value={form.tastingNotes}
                  onChange={set('tastingNotes')}
                  placeholder="peach, jasmine, black tea"
                />
              </Field>
              <Field label="Notes">
                <textarea
                  value={form.notes}
                  onChange={set('notes')}
                  placeholder="How it behaves on the machine."
                />
              </Field>
            </div>
            <label className="checkbox profile-publish">
              <Checkbox
                checked={form.isPublic}
                onCheckedChange={(isPublic) => setForm((f) => ({ ...f, isPublic }))}
              />
              Publish to the shared library so other people can browse and clone it
            </label>
          </section>
        </div>
      </form>
      {/* Outside the form, whose Save a button in here would press. */}
      <AnimatePresence>
        {phone && editingPhoto && shownPhoto ? (
          <Modal title="Edit photo" onClose={() => setEditingPhoto(null)}>
            <div className="photo-editor">
              {cropWindow ?? (
                <span className="coffee-cover-frame">
                  <FadeInPhoto className="coffee-photo" src={shownPhoto} alt="" decoding="async" />
                </span>
              )}
              {zoom}
              {photoActions}
              {photoHint}
              {photoProblem}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setEditingPhoto(null)}
              >
                Done
              </button>
            </div>
          </Modal>
        ) : null}
      </AnimatePresence>
    </>
  );
}
