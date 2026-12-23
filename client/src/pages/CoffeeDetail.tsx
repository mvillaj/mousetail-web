import { useState, type FormEvent } from 'react';
import { AnimatePresence } from 'motion/react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarDays,
  ExternalLink,
  PackageCheck,
  PackageOpen,
  PackagePlus,
  Pencil,
  Plus,
  Snowflake,
} from 'lucide-react';
import {
  earlierShots,
  frozenSince,
  suggestNextShot,
  type Coffee,
  type Shot,
  type SpareBag,
} from '@brewlab/shared';
import { api, useApi } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useAi } from '../lib/ai';
import { useMachines } from '../lib/machines';
import { useSuggestProfile } from '../hooks/useSuggestProfile';
import { Banner, Confidence, Empty, Field, Modal, RatingScore, Working } from '../components/ui';
import {
  BagDialInSkeleton,
  BagShotsSkeleton,
  BagSummarySkeleton,
  ConfidenceSkeleton,
  HeldPlace,
  Placeholder,
} from '../components/Skeletons';
import { CoffeeDetailSkeleton } from './PageSkeleton';
import { useElapsed } from '../hooks/useElapsed';
import CardMenu from '../components/CardMenu';
import CoffeeForm from '../components/CoffeeForm';
import CoffeePhoto from '../components/CoffeePhoto';
import DialInStrip from '../components/DialInStrip';
import { FreezerDatesDialog, FreezerDialog } from '../components/FreezerDialogs';
import FreshnessDial from '../components/FreshnessDial';
import { AddSpareDialog, SpareBagList, type SpareStorage } from '../components/SpareBags';
import ShotGlass, { tasteLabel } from '../components/ShotGlass';
import {
  FRESHNESS_LABEL,
  bagAge,
  bagsOf,
  freshness,
  peakWindow,
  shotDay,
  shotsByBag,
  type Bag,
} from '../lib/bags';
import { fmt, ratio, relativeDate, shortDate } from '../lib/format';
import { baristaLine } from '../lib/coach';
import { coffeeRequests } from './coffeeRequests';

const STRIP_MAX = 8;

function listOf(words: readonly string[]): string {
  const [first, ...rest] = words.map((w) => w.trim()).filter(Boolean);
  if (!first) return '';
  if (!rest.length) return first;
  return `${[first, ...rest.slice(0, -1)].join(', ')} and ${rest[rest.length - 1]}`;
}

function SpecLabel({ c }: { c: Coffee }) {
  const rows: [string, React.ReactNode][] = [];
  const place = [c.origin, c.region].filter(Boolean).join(', ');
  if (place) rows.push(['Origin', place]);
  if (c.producer) rows.push(['Producer', c.producer]);
  if (c.process) rows.push(['Process', c.process]);
  if (c.varietal) rows.push(['Varietal', c.varietal]);
  if (c.altitudeMasl)
    rows.push([
      'Altitude',
      <>
        <span className="mono">{c.altitudeMasl.toLocaleString()}</span> m
      </>,
    ]);
  if (c.roastLevel) rows.push(['Roast', c.roastLevel]);
  if (!rows.length) return null;
  return (
    <dl className="spec-label">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const NEW_BAG = 'new';

function BagDialog({
  coffee,
  onClose,
  onChanged,
}: {
  coffee: Coffee;
  onClose: () => void;
  onChanged: (c: Coffee) => void;
}) {
  const today = new Date().toLocaleDateString('en-CA');
  const spares = coffee.spareBags;
  // A sealed spare first: it is ageing on the shelf, and a frozen one keeps.
  const [next, setNext] = useState(
    () => (spares.find((s) => frozenSince(s) == null) ?? spares[0])?.id ?? NEW_BAG,
  );
  const spare = spares.find((s) => s.id === next) ?? null;
  const spareFrozenOn = spare ? frozenSince(spare) : null;
  const [thawedOn, setThawedOn] = useState(today);
  const [roastDate, setRoastDate] = useState('');
  const [busy, setBusy] = useState<'start' | 'finish' | 'reopen' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Frozen at open: the coffee updates on success, before the exit animation ends.
  const [finished] = useState(coffee.finishedAt != null);

  async function run(kind: 'start' | 'finish' | 'reopen') {
    setBusy(kind);
    setError(null);
    try {
      const saved = await api<Coffee>(
        kind === 'start' ? `/coffees/${coffee.id}/bags` : `/coffees/${coffee.id}/finish`,
        kind === 'start'
          ? {
              method: 'POST',
              body: spare
                ? { spareId: spare.id, thawedOn: spareFrozenOn ? thawedOn : null }
                : { roastDate: roastDate || null },
            }
          : { method: kind === 'finish' ? 'PUT' : 'DELETE' },
      );
      setRoastDate('');
      onChanged(saved);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      // Reopening mid-exit revives this instance, so it MUST NOT stay busy.
      setBusy(null);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void run('start');
  }

  return (
    <Modal title={finished ? 'Start a new bag' : 'Finished the bag?'} onClose={onClose}>
      <form className="stack bag-finish" onSubmit={submit}>
        <p className="dim m-0">
          {finished
            ? 'Your shots stay with the coffee. The next bag counts from its own roast date.'
            : 'Your shots stay with the coffee. Open the next bag now, or put this one away until you buy more.'}
        </p>
        {spares.length ? (
          <fieldset className="bag-next">
            <legend>Next bag</legend>
            {spares.map((s) => (
              <label key={s.id} className="checkbox">
                <input
                  type="radio"
                  name="next-bag"
                  checked={next === s.id}
                  onChange={() => setNext(s.id)}
                />
                <span>
                  {s.roastDate ? `Bag roasted ${shortDate(s.roastDate)}` : 'Bag with no roast date'}
                  <span className="faint">
                    {frozenSince(s) != null ? ', in the freezer' : ', sealed on the shelf'}
                  </span>
                </span>
              </label>
            ))}
            <label className="checkbox">
              <input
                type="radio"
                name="next-bag"
                checked={spare == null}
                onChange={() => setNext(NEW_BAG)}
              />
              A new bag
            </label>
          </fieldset>
        ) : null}
        {spare == null ? (
          <Field label="Roast date on the new bag" hint="Leave it blank if the bag doesn't say.">
            <input
              type="date"
              value={roastDate}
              max={today}
              onChange={(e) => setRoastDate(e.target.value)}
            />
          </Field>
        ) : spareFrozenOn ? (
          <Field
            label="Taken out of the freezer on"
            hint={`In the freezer since ${shortDate(spareFrozenOn)}. Its age picks up from this day.`}
          >
            <input
              type="date"
              required
              value={thawedOn}
              min={spareFrozenOn}
              max={today}
              onChange={(e) => setThawedOn(e.target.value)}
            />
          </Field>
        ) : null}
        {error ? <Banner kind="bad">{error}</Banner> : null}
        <div className="bag-finish-actions">
          <button
            className="btn btn-primary"
            type="submit"
            disabled={busy != null}
            aria-busy={busy === 'start'}
          >
            {spare ? 'Open this bag' : 'Start the new bag'}
          </button>
          <button
            className="btn"
            type="button"
            onClick={() => void run(finished ? 'reopen' : 'finish')}
            disabled={busy != null}
            aria-busy={busy === 'finish' || busy === 'reopen'}
          >
            {finished ? 'Put it back on the shelf' : 'No new bag yet'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function bagTitle(bag: Bag): string {
  if (bag.current) return bag.finishedAt ? 'The last bag' : 'This bag';
  return bag.roastDate ? `Bag roasted ${shortDate(bag.roastDate)}` : 'An earlier bag';
}

function bagDates(bag: Bag): string {
  const parts = [];
  if (bag.current && bag.roastDate) parts.push(`roasted ${shortDate(bag.roastDate)}`);
  parts.push(`opened ${shortDate(bag.openedAt)}`);
  if (bag.finishedAt) parts.push(`finished ${shortDate(bag.finishedAt)}`);
  for (const s of bag.freezer) {
    parts.push(
      s.thawedOn
        ? `frozen ${shortDate(s.frozenOn)} to ${shortDate(s.thawedOn)}`
        : `frozen since ${shortDate(s.frozenOn)}`,
    );
  }
  return parts.join(' · ');
}

const daysSinceRoast = (n: number) => `${n} ${n === 1 ? 'day' : 'days'} since roast`;

function ShotRow({ shot, bag }: { shot: Shot; bag: Bag | null }) {
  const day = bag ? shotDay(bag, shot) : null;
  const age = bag ? bagAge(bag, Date.parse(shot.brewedAt)) : null;
  const frozenDays = day != null && age ? age.frozenDays : 0;
  return (
    <li className="bag-shot">
      <ShotGlass
        yieldG={shot.yieldG}
        taste={shot.tasteBalance}
        width={34}
        label={tasteLabel(shot.tasteBalance)}
      />
      <div className="bag-shot-when">
        <span>{relativeDate(shot.brewedAt)}</span>
        {day != null ? (
          <span className="faint">
            day <span className="mono">{day}</span>
            {frozenDays > 0 && age ? (
              <span className="bag-shot-frozen" title={daysSinceRoast(age.sinceRoast)}>
                <Snowflake aria-hidden="true" />
                <span className="sr-only">, {daysSinceRoast(age.sinceRoast)}</span>
              </span>
            ) : null}
          </span>
        ) : null}
      </div>
      <div className="bag-shot-figures">
        <span>
          <span className="mono">{fmt(shot.doseG)}</span> →{' '}
          <span className="mono">{fmt(shot.yieldG)}</span> g
        </span>
        <span className="faint">
          <span className="mono">{ratio(shot.doseG, shot.yieldG)}</span>
        </span>
        <span>
          <span className="mono">{fmt(shot.shotTimeS)}</span> s
        </span>
        {shot.grindSetting != null ? (
          <span>
            grind <span className="mono">{fmt(shot.grindSetting)}</span>
            {shot.grinderName ? <span className="faint"> on {shot.grinderName}</span> : null}
          </span>
        ) : null}
      </div>
      <div className="bag-shot-rating">
        <RatingScore value={shot.rating} />
      </div>
      {shot.notes ? <p className="bag-shot-notes">{shot.notes}</p> : null}
    </li>
  );
}

export default function CoffeeDetail() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const ai = useAi();
  const { capabilities } = useMachines();
  const { suggest, suggesting: suggestingFor, error: suggestError } = useSuggestProfile();
  const suggesting = suggestingFor != null;
  // The call can take tens of seconds; real elapsed time beats a fake progress bar.
  const designingFor = useElapsed(suggesting);
  const requests = coffeeRequests(id ?? '');
  const coffee = useApi<Coffee>(requests.coffee);
  const shots = useApi<Shot[]>(requests.shots);
  const coffees = useApi<Coffee[]>('/coffees');
  const [editing, setEditing] = useState(false);
  const [bagging, setBagging] = useState(false);
  // spareId null is the open bag.
  const [storing, setStoring] = useState<
    { kind: SpareStorage; spareId: string | null } | { kind: 'addSpare' } | null
  >(null);
  const [spareError, setSpareError] = useState<string | null>(null);

  if (coffee.error) return <Banner kind="bad">{coffee.error}</Banner>;
  if (!coffee.data) {
    return (
      <Placeholder label="Loading coffee">
        <CoffeeDetailSkeleton />
      </Placeholder>
    );
  }

  const c = coffee.data;
  const mine = c.ownerId === user?.id;
  const finished = c.finishedAt != null;
  const frozenOn = frozenSince(c);
  const frozen = frozenOn != null;
  const list = shots.data ?? [];
  const shotsPending = shots.data == null && !shots.error;
  const bags = bagsOf(c);
  // Bags are the owner's; a visitor's own shots of it are one list.
  const groups = mine ? shotsByBag(bags, list) : [{ bag: null, shots: list }];
  const bagShots = mine ? (groups[0]?.shots ?? []) : list;
  const latest = bagShots[0] ?? null;
  const suggestion =
    latest && !finished && !frozen ? suggestNextShot(latest, earlierShots(latest, list)) : null;
  const strip = bagShots.slice(0, STRIP_MAX).reverse();
  const best =
    [...list]
      .filter((s) => s.rating != null)
      .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))[0] ?? null;
  const age = bagAge(bags[0]);
  // A roast date ahead of today reads as roasted today.
  const days = age == null ? null : Math.max(0, age.days);
  const frozenAt = frozenOn ? bagAge(bags[0], new Date(`${frozenOn}T00:00`).getTime()) : null;
  const peak = peakWindow(c.roastLevel);
  const notes = listOf(c.tastingNotes);
  function changedStorage(saved: Coffee) {
    setStoring(null);
    coffee.setData(saved);
    void coffees.reload();
  }
  async function removeSpare(spare: SpareBag) {
    setSpareError(null);
    try {
      changedStorage(
        await api<Coffee>(`/coffees/${c.id}/spares/${spare.id}`, { method: 'DELETE' }),
      );
    } catch (e) {
      setSpareError((e as Error).message);
    }
  }
  // Undefined once the spare is gone, which closes its dialog.
  const storedSpare =
    storing && storing.kind !== 'addSpare' && storing.spareId
      ? c.spareBags.find((s) => s.id === storing.spareId)
      : null;
  const storingKey =
    storing && storing.kind !== 'addSpare' ? `${storing.kind}-${storing.spareId ?? 'open'}` : '';
  const profiling = capabilities.profiling !== 'none';

  return (
    <>
      <header className="page-head bag-head">
        <Link className="back small dim" to={mine ? '/coffees' : '/explore'}>
          <ArrowLeft aria-hidden="true" />
          {mine ? 'My coffees' : 'Explore'}
        </Link>
        <div className="bag-head-row">
          <div>
            <h1>{c.name}</h1>
            <p className="bag-roaster">
              {c.roaster}
              {c.url ? (
                <a href={c.url} target="_blank" rel="noopener noreferrer" className="link">
                  Roaster's page
                  <ExternalLink aria-hidden="true" />
                </a>
              ) : null}
            </p>
          </div>
          {mine ? (
            <div className="bag-head-actions">
              {frozen ? (
                <button
                  className="btn btn-primary"
                  onClick={() => setStoring({ kind: 'takeOut', spareId: null })}
                >
                  <Snowflake aria-hidden="true" />
                  Take out
                </button>
              ) : (
                <button className="btn btn-primary" onClick={() => setBagging(true)}>
                  {finished ? (
                    <PackageOpen aria-hidden="true" />
                  ) : (
                    <PackageCheck aria-hidden="true" />
                  )}
                  {finished ? 'Start a new bag' : 'Finished the bag'}
                </button>
              )}
              <CardMenu
                label="More for this coffee"
                items={[
                  { label: 'Edit coffee', icon: Pencil, onSelect: () => setEditing(true) },
                  {
                    label: 'Add a bag',
                    icon: PackagePlus,
                    onSelect: () => setStoring({ kind: 'addSpare' }),
                  },
                  ...(finished || frozen
                    ? []
                    : [
                        {
                          label: 'Freeze bag',
                          icon: Snowflake,
                          onSelect: () => setStoring({ kind: 'freeze', spareId: null }),
                        },
                      ]),
                  ...(c.freezer.length
                    ? [
                        {
                          label: 'Freezer dates',
                          icon: CalendarDays,
                          onSelect: () => setStoring({ kind: 'dates', spareId: null }),
                        },
                      ]
                    : []),
                ]}
              />
            </div>
          ) : null}
        </div>
      </header>

      <div className="bag-page">
        <section className="card bag-sheet" aria-label="The bag">
          <div className="bag-photo-stage">
            <div className="bag-photo">
              <CoffeePhoto src={c.photoUrl} roaster={c.roaster} roastLevel={c.roastLevel} eager />
            </div>
            {/* Freshness is the owner's bag, not a visitor's. */}
            {mine ? (
              <FreshnessDial
                roastDate={c.roastDate}
                roastLevel={c.roastLevel}
                days={days}
                finishedAt={c.finishedAt}
                frozenSince={frozenOn}
                freezerTime={(age?.frozenDays ?? 0) > 0}
              />
            ) : null}
          </div>

          <div className="bag-label">
            {mine && c.roastDate ? (
              <p className="bag-roasted small">
                Roasted <b>{shortDate(c.roastDate)}</b>
                {!finished && days != null ? (
                  <span className={`bag-zone zone-${freshness(days, peak)}`}>
                    {FRESHNESS_LABEL[freshness(days, peak)]}
                  </span>
                ) : null}
              </p>
            ) : null}
            {mine && frozenOn ? (
              <p className="bag-freezer small">
                <Snowflake aria-hidden="true" />
                <span>
                  In the freezer since <b>{shortDate(frozenOn)}</b>
                  {frozenAt && frozenAt.sinceRoast >= 0 ? (
                    <>
                      , frozen at day <span className="mono">{frozenAt.days}</span>
                    </>
                  ) : null}
                </span>
              </p>
            ) : null}
            {mine && !finished && !frozen && age && age.frozenDays > 0 ? (
              <p className="bag-freezer small">
                <Snowflake aria-hidden="true" />
                <span>
                  <span className="mono">{age.sinceRoast}</span>{' '}
                  {age.sinceRoast === 1 ? 'day' : 'days'} since roast,{' '}
                  <span className="mono">{age.frozenDays}</span> of them in the freezer
                </span>
              </p>
            ) : null}
            {mine && !finished && (frozen || (age?.frozenDays ?? 0) > 0) ? (
              <p className="bag-freezer-note small faint">
                Freezer time is left out of the day count. Freezing slows staling, so this is a rule
                of thumb, not a measurement.
              </p>
            ) : null}
            <SpecLabel c={c} />
            {notes ? <p className="bag-notes">Tastes of {notes}</p> : null}
            {c.notes ? <p className="bag-memo">{c.notes}</p> : null}
            {mine && c.pastBags?.length ? (
              <p className="bag-history small faint">
                {c.pastBags.length === 1
                  ? 'One earlier bag of this coffee, listed with its shots below.'
                  : `${c.pastBags.length} earlier bags of this coffee, listed with their shots below.`}
              </p>
            ) : null}
          </div>
        </section>

        {mine && c.spareBags.length ? (
          <section className="card bag-spares" aria-labelledby="bag-spares-title">
            <div className="card-head">
              <h2 id="bag-spares-title">Spare bags</h2>
            </div>
            <SpareBagList
              spares={c.spareBags}
              roastLevel={c.roastLevel}
              onStore={(kind, spare) => setStoring({ kind, spareId: spare.id })}
              onRemove={(spare) => void removeSpare(spare)}
            />
            {spareError ? <Banner kind="bad">{spareError}</Banner> : null}
          </section>
        ) : null}

        {mine ? (
          <section className="card bag-dialin" aria-labelledby="bag-dialin-title">
            <div className="card-head">
              <h2 id="bag-dialin-title">{finished ? 'How the last bag went' : 'Dialing in'}</h2>
              {suggestion ? (
                <Confidence level={suggestion.confidence} />
              ) : shotsPending && !finished && !frozen ? (
                <HeldPlace>
                  <ConfidenceSkeleton />
                </HeldPlace>
              ) : null}
            </div>

            {shotsPending ? (
              <HeldPlace>
                <BagDialInSkeleton advice={!finished && !frozen} />
              </HeldPlace>
            ) : suggestion ? (
              <>
                <p className="next-pull">
                  {baristaLine(suggestion, { grindKnown: latest?.grindSetting != null })}
                </p>
                <p className="dim small bag-reason">{suggestion.reason}</p>
              </>
            ) : finished || frozen || shots.data == null ? null : (
              <p className="dim bag-reason">
                Log a shot of this bag and the next change shows up here.
              </p>
            )}

            {strip.length >= 2 ? (
              <div className="bag-strip">
                <DialInStrip shots={strip} history={list} />
              </div>
            ) : null}

            {finished ? (
              <p className="small faint m-0">
                Finished {shortDate(c.finishedAt ?? '')}.{' '}
                {c.spareBags.length
                  ? 'Open a spare bag to keep dialing in.'
                  : 'Start a new bag to keep dialing in.'}
              </p>
            ) : frozenOn ? (
              <p className="small faint m-0">
                In the freezer since {shortDate(frozenOn)}. Take it out to keep dialing in.
              </p>
            ) : (
              <div className="bag-dialin-actions">
                <Link className="btn" to={`/log?coffee=${c.id}`}>
                  <Plus aria-hidden="true" />
                  Log a shot
                </Link>
                {profiling ? (
                  <button
                    className="btn"
                    onClick={() => id && suggest(id)}
                    disabled={!ai.enabled || suggesting}
                    aria-busy={suggesting}
                    title={ai.enabled ? 'Design a starting profile for this coffee' : ai.reason}
                  >
                    {suggesting ? (
                      <Working label="Designing" seconds={designingFor} />
                    ) : (
                      'Suggest a profile'
                    )}
                  </button>
                ) : null}
              </div>
            )}
            {suggestError ? <Banner kind="bad">{suggestError}</Banner> : null}
            {profiling && !ai.enabled && !finished && !frozen ? (
              <p className="small faint m-0">{ai.reason}</p>
            ) : null}
          </section>
        ) : null}

        <section className="card bag-shots-card" aria-labelledby="bag-shots-title">
          <div className="card-head">
            <h2 id="bag-shots-title">{mine ? 'Shots by bag' : 'Your shots of this coffee'}</h2>
            {shotsPending ? (
              <HeldPlace>
                <BagSummarySkeleton />
              </HeldPlace>
            ) : list.length ? (
              <p className="dash-summary bag-summary">
                <span>
                  <b>{list.length}</b>
                  {list.length === 1 ? 'shot' : 'shots'}
                </span>
                {c.avgRating ? (
                  <span>
                    <b>{fmt(c.avgRating)}</b>average rating
                  </span>
                ) : null}
                {best ? (
                  <span>
                    best at <b>{fmt(best.shotTimeS)}</b>s
                    {best.grindSetting != null ? (
                      <>
                        , grind <span className="mono">{fmt(best.grindSetting)}</span>
                      </>
                    ) : null}
                  </span>
                ) : null}
                {c.cloneCount ? (
                  <span>
                    cloned <b>{c.cloneCount}</b>
                    {c.cloneCount === 1 ? 'time' : 'times'}
                  </span>
                ) : null}
              </p>
            ) : null}
          </div>
          {shots.data == null ? (
            shots.error ? (
              <Banner kind="bad">Couldn't load shots of this coffee: {shots.error}</Banner>
            ) : (
              <HeldPlace label="Loading shots">
                <BagShotsSkeleton />
              </HeldPlace>
            )
          ) : list.length ? (
            groups
              .filter((g) => g.shots.length || g.bag?.current)
              .map((g) => (
                <section key={g.bag?.key ?? 'all'} className="bag-group">
                  {g.bag && groups.length > 1 ? (
                    <h3 className="bag-group-head">
                      {bagTitle(g.bag)}
                      <span className="small faint">{bagDates(g.bag)}</span>
                    </h3>
                  ) : null}
                  {g.shots.length ? (
                    <ol className="bag-shots">
                      {g.shots.map((s) => (
                        <ShotRow key={s.id} shot={s} bag={g.bag} />
                      ))}
                    </ol>
                  ) : (
                    <p className="small faint m-0">No shots of this bag yet.</p>
                  )}
                </section>
              ))
          ) : (
            <Empty title="No shots of this coffee yet">
              {mine && !finished && !frozen
                ? 'Log the first one and it lands here as a cup.'
                : null}
            </Empty>
          )}
        </section>
      </div>

      <AnimatePresence>
        {editing ? (
          <Modal key="editing" title="Edit coffee" onClose={() => setEditing(false)} wide>
            <CoffeeForm
              existing={c}
              onSaved={() => {
                setEditing(false);
                void coffee.reload();
                void coffees.reload();
              }}
            />
          </Modal>
        ) : null}
        {bagging ? (
          <BagDialog
            // Keyed by mode so reopening mid-exit in the other mode mounts a fresh dialog.
            key={finished ? 'bag-finished' : 'bag-open'}
            coffee={c}
            onClose={() => setBagging(false)}
            onChanged={(saved) => {
              setBagging(false);
              coffee.setData(saved);
              void coffees.reload();
            }}
          />
        ) : null}
        {(storing?.kind === 'freeze' || storing?.kind === 'takeOut') &&
        storedSpare !== undefined ? (
          <FreezerDialog
            key={storingKey}
            coffee={c}
            spare={storedSpare}
            mode={storing.kind}
            onClose={() => setStoring(null)}
            onChanged={changedStorage}
          />
        ) : null}
        {storing?.kind === 'dates' && storedSpare !== undefined ? (
          <FreezerDatesDialog
            key={storingKey}
            coffee={c}
            spare={storedSpare}
            onClose={() => setStoring(null)}
            onChanged={changedStorage}
          />
        ) : null}
        {storing?.kind === 'addSpare' ? (
          <AddSpareDialog
            key="addSpare"
            coffee={c}
            onClose={() => setStoring(null)}
            onChanged={changedStorage}
          />
        ) : null}
      </AnimatePresence>
    </>
  );
}
