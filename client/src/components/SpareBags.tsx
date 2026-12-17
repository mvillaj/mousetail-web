import { useState, type FormEvent } from 'react';
import { CalendarDays, Snowflake, Trash2 } from 'lucide-react';
import type { Coffee, RoastLevel, SpareBag } from '@brewlab/shared';
import { api } from '../lib/api';
import { FRESHNESS_LABEL, bagAge, freshness, peakWindow } from '../lib/bags';
import { shortDate } from '../lib/format';
import CardMenu from './CardMenu';
import { CoffeeBagIcon } from './CoffeeBagIcon';
import { Banner, Field, Modal } from './ui';

const today = () => new Date().toLocaleDateString('en-CA');

export type SpareStorage = 'freeze' | 'takeOut' | 'dates';

// Names a spare in labels: two of them may share a coffee, but rarely a roast date.
const spareName = (spare: SpareBag) =>
  spare.roastDate ? `the bag roasted ${shortDate(spare.roastDate)}` : 'the bag with no roast date';

export function AddSpareDialog({
  coffee,
  onClose,
  onChanged,
}: {
  coffee: Coffee;
  onClose: () => void;
  onChanged: (c: Coffee) => void;
}) {
  const [roastDate, setRoastDate] = useState('');
  const [freezing, setFreezing] = useState(false);
  const [frozenOn, setFrozenOn] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const saved = await api<Coffee>(`/coffees/${coffee.id}/spares`, {
        method: 'POST',
        body: { roastDate: roastDate || null, frozenOn: freezing ? frozenOn : null },
      });
      onChanged(saved);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Add a bag" onClose={onClose}>
      <form className="stack bag-finish" onSubmit={submit}>
        <p className="dim m-0">
          Another bag of this coffee, sealed until its turn. It ages from its own roast date, and
          you can open it when the current bag runs out.
        </p>
        <Field label="Roast date" hint="Leave it blank if the bag doesn't say.">
          <input
            type="date"
            value={roastDate}
            max={today()}
            onChange={(e) => setRoastDate(e.target.value)}
          />
        </Field>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={freezing}
            onChange={(e) => setFreezing(e.target.checked)}
          />
          It's going straight into the freezer
        </label>
        {freezing ? (
          <Field label="Frozen on">
            <input
              type="date"
              required
              value={frozenOn}
              min={roastDate || undefined}
              max={today()}
              onChange={(e) => setFrozenOn(e.target.value)}
            />
          </Field>
        ) : null}
        {error ? <Banner kind="bad">{error}</Banner> : null}
        <div className="bag-finish-actions">
          <button className="btn btn-primary" type="submit" disabled={busy} aria-busy={busy}>
            Add bag
          </button>
        </div>
      </form>
    </Modal>
  );
}

// The coffee's sealed bags, each with its own age and freezer state.
export function SpareBagList({
  spares,
  roastLevel,
  onStore,
  onRemove,
}: {
  spares: SpareBag[];
  roastLevel: RoastLevel | null;
  onStore: (kind: SpareStorage, spare: SpareBag) => void;
  onRemove: (spare: SpareBag) => void;
}) {
  return (
    <ul className="spare-bags">
      {spares.map((spare) => (
        <SpareRow
          key={spare.id}
          spare={spare}
          roastLevel={roastLevel}
          onStore={onStore}
          onRemove={onRemove}
        />
      ))}
    </ul>
  );
}

function SpareRow({
  spare,
  roastLevel,
  onStore,
  onRemove,
}: {
  spare: SpareBag;
  roastLevel: RoastLevel | null;
  onStore: (kind: SpareStorage, spare: SpareBag) => void;
  onRemove: (spare: SpareBag) => void;
}) {
  const open = spare.freezer.find((s) => s.thawedOn == null);
  const age = bagAge(spare);
  // A roast date ahead of today reads as roasted today.
  const days = age == null ? null : Math.max(0, age.days);
  const zone = days == null ? null : freshness(days, peakWindow(roastLevel));
  const name = spareName(spare);
  return (
    <li className={`spare-bag${open ? ' is-frozen' : ''}`}>
      <span className="spare-bag-icon" aria-hidden="true">
        {open ? <Snowflake /> : <CoffeeBagIcon />}
      </span>
      <div className="spare-bag-text">
        <p className="spare-bag-name m-0">
          {spare.roastDate ? (
            <>
              Roasted <b>{shortDate(spare.roastDate)}</b>
            </>
          ) : (
            'No roast date'
          )}
        </p>
        <p className="small faint m-0">
          {open ? `In the freezer since ${shortDate(open.frozenOn)}` : 'Sealed on the shelf'}
        </p>
        {days != null && zone ? (
          <p className="small faint m-0">
            {open ? 'Paused at day' : 'Day'} <span className="mono">{days}</span>
            {', '}
            <span className={`zone-${zone}`}>{FRESHNESS_LABEL[zone].toLowerCase()}</span>
          </p>
        ) : null}
      </div>
      <div className="spare-bag-actions">
        <button
          className="btn btn-sm"
          aria-label={open ? `Take ${name} out of the freezer` : `Freeze ${name}`}
          onClick={() => onStore(open ? 'takeOut' : 'freeze', spare)}
        >
          <Snowflake aria-hidden="true" />
          {open ? 'Take out' : 'Freeze'}
        </button>
        <CardMenu
          label={`More for ${name}`}
          items={[
            ...(spare.freezer.length
              ? [
                  {
                    label: 'Freezer dates',
                    icon: CalendarDays,
                    onSelect: () => onStore('dates', spare),
                  },
                ]
              : []),
            { label: 'Remove bag', icon: Trash2, danger: true, onSelect: () => onRemove(spare) },
          ]}
        />
      </div>
    </li>
  );
}
