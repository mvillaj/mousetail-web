import { useState, type FormEvent } from 'react';
import type { Coffee, FreezerStint, SpareBag } from '@brewlab/shared';
import { api } from '../lib/api';
import { shortDate } from '../lib/format';
import { Banner, Field, Modal } from './ui';

const today = () => new Date().toLocaleDateString('en-CA');

// The API keeps any roast date string; only a plain date can bound a date input.
const asDay = (date: string | null) =>
  date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined;

// The coffee's open bag, or one of its spares when `spare` is set.
const freezerPath = (coffee: Coffee, spare: SpareBag | null) =>
  spare ? `/coffees/${coffee.id}/spares/${spare.id}/freezer` : `/coffees/${coffee.id}/freezer`;

// Puts a bag in the freezer, or takes it out, on a date that defaults to today. The open bag
// unless `spare` names one of the coffee's spares.
export function FreezerDialog({
  coffee,
  spare = null,
  mode,
  onClose,
  onChanged,
}: {
  coffee: Coffee;
  spare?: SpareBag | null;
  mode: 'freeze' | 'takeOut';
  onClose: () => void;
  onChanged: (c: Coffee) => void;
}) {
  const bag = spare ?? coffee;
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = bag.freezer.find((s) => s.thawedOn == null);
  const freezing = mode === 'freeze';
  // A bag can go back in no earlier than it last came out, or than it was roasted.
  // YYYY-MM-DD strings compare in date order.
  const earliest = [asDay(bag.roastDate), ...bag.freezer.map((s) => s.thawedOn)].reduce<
    string | undefined
  >((latest, d) => (d != null && (latest == null || d > latest) ? d : latest), undefined);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const path = freezerPath(coffee, spare);
      const saved = await api<Coffee>(
        freezing ? path : `${path}/out`,
        freezing
          ? { method: 'POST', body: { frozenOn: date } }
          : { method: 'PUT', body: { thawedOn: date } },
      );
      onChanged(saved);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={freezing ? 'Freeze this bag' : 'Take it out of the freezer'} onClose={onClose}>
      <form className="stack bag-finish" onSubmit={submit}>
        <p className="dim m-0">
          {freezing
            ? "Freezing slows staling, so Mousetail pauses the bag's age while it's frozen. The pause is a rule of thumb, not a measurement."
            : `In the freezer since ${open ? shortDate(open.frozenOn) : 'it went in'}. The bag's age picks up again from the day it comes out.`}
        </p>
        <Field label={freezing ? 'Frozen on' : 'Taken out on'}>
          <input
            type="date"
            required
            value={date}
            min={freezing ? earliest : open?.frozenOn}
            max={today()}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        {error ? <Banner kind="bad">{error}</Banner> : null}
        <div className="bag-finish-actions">
          <button className="btn btn-primary" type="submit" disabled={busy} aria-busy={busy}>
            {freezing ? 'Freeze bag' : 'Take out'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// Corrects or removes a bag's freezer dates, one stint at a time: the open bag's, or a spare's.
export function FreezerDatesDialog({
  coffee,
  spare = null,
  onClose,
  onChanged,
}: {
  coffee: Coffee;
  spare?: SpareBag | null;
  onClose: () => void;
  onChanged: (c: Coffee) => void;
}) {
  const bag = spare ?? coffee;
  return (
    <Modal title="Freezer dates" onClose={onClose}>
      <div className="stack bag-finish">
        <p className="dim m-0">
          Fix a date entered by mistake. Earlier bags keep the dates they were filed with.
        </p>
        {bag.freezer.map((stint) => (
          <StintForm
            key={stint.id}
            path={`${freezerPath(coffee, spare)}/${stint.id}`}
            roastDate={bag.roastDate}
            stint={stint}
            onChanged={onChanged}
          />
        ))}
      </div>
    </Modal>
  );
}

function StintForm({
  path,
  roastDate,
  stint,
  onChanged,
}: {
  path: string;
  roastDate: string | null;
  stint: FreezerStint;
  onChanged: (c: Coffee) => void;
}) {
  const [frozenOn, setFrozenOn] = useState(stint.frozenOn);
  const [thawedOn, setThawedOn] = useState(stint.thawedOn);
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const changed = frozenOn !== stint.frozenOn || thawedOn !== stint.thawedOn;

  async function run(kind: 'save' | 'remove') {
    setBusy(kind);
    setError(null);
    try {
      const saved = await api<Coffee>(
        path,
        kind === 'save' ? { method: 'PATCH', body: { frozenOn, thawedOn } } : { method: 'DELETE' },
      );
      onChanged(saved);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void run('save');
  }

  const name = stint.thawedOn
    ? `${shortDate(stint.frozenOn)} to ${shortDate(stint.thawedOn)}`
    : `Since ${shortDate(stint.frozenOn)}`;
  return (
    <form className="stack freezer-stint" onSubmit={submit} aria-label={name}>
      <div className="freezer-stint-dates">
        <Field label="Frozen on">
          <input
            type="date"
            required
            value={frozenOn}
            min={asDay(roastDate)}
            max={thawedOn ?? today()}
            onChange={(e) => setFrozenOn(e.target.value)}
          />
        </Field>
        {thawedOn != null ? (
          <Field label="Taken out on">
            <input
              type="date"
              required
              value={thawedOn}
              min={frozenOn}
              max={today()}
              onChange={(e) => setThawedOn(e.target.value)}
            />
          </Field>
        ) : (
          <p className="small faint m-0 freezer-stint-open">Still in the freezer</p>
        )}
      </div>
      {error ? <Banner kind="bad">{error}</Banner> : null}
      <div className="bag-finish-actions">
        <button
          className="btn btn-sm"
          type="submit"
          disabled={!changed || busy != null}
          aria-busy={busy === 'save'}
        >
          Save
        </button>
        <button
          className="btn btn-ghost btn-danger btn-sm"
          type="button"
          onClick={() => void run('remove')}
          disabled={busy != null}
          aria-busy={busy === 'remove'}
        >
          Remove
        </button>
      </div>
    </form>
  );
}
