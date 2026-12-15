import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import { Camera, RotateCcw } from 'lucide-react';
import ShotGlass, { tasteLabel } from '../components/ShotGlass';
import FadeInPhoto from '../components/FadeInPhoto';
import Tooltip from '../components/Tooltip';
import type { Coffee, Shot } from '@brewlab/shared';
import { useApi } from '../lib/api';
import { usePrefetchOnIntent } from '../hooks/usePrefetchOnIntent';
import { DASHBOARD, SHOT_LIST_LIMIT } from './dashboardRequests';
import { prefetchShot } from './shotRequests';
import { Banner, Empty, Modal, RatingScore, Skeleton } from '../components/ui';
import { fmt, pourCaption, ratio, relativeDate } from '../lib/format';

// Every column, the cup's included, so a day's heading spans the whole table.
const COLUMNS = 10;

// `near` is "Today" or "Yesterday", else null.
type Day = { key: string; date: string; near: string | null; shots: Shot[] };

const localDayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

function dayNames(d: Date, now: Date): Pick<Day, 'date' | 'near'> {
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const date = d.toLocaleDateString([], {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
  const near =
    localDayKey(d) === localDayKey(now)
      ? 'Today'
      : localDayKey(d) === localDayKey(yesterday)
        ? 'Yesterday'
        : null;
  return { date, near };
}

// The server sends newest first, so a day's shots are always next to each other.
function byLocalDay(shots: Shot[], now: Date): Day[] {
  const days: Day[] = [];
  for (const s of shots) {
    const brewed = new Date(s.brewedAt);
    const key = localDayKey(brewed);
    const last = days.at(-1);
    if (last?.key === key) last.shots.push(s);
    else days.push({ key, ...dayNames(brewed, now), shots: [s] });
  }
  return days;
}

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

const coffeeOf = (s: Shot) => s.coffeeName ?? 'Unnamed coffee';

// Today and Yesterday move at midnight: a log left open overnight relabels itself then.
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    const timer = setTimeout(() => setNow(new Date()), midnight.getTime() - Date.now());
    return () => clearTimeout(timer);
  }, [now]);
  return now;
}

// A whole number keeps an invisible ".0", so decimal points line up down a right-aligned column.
// Not before an arrow or a unit, where the gap would read as a missing digit.
function aligned(n: number) {
  const text = fmt(n);
  if (text.includes('.')) return text;
  return (
    <>
      {text}
      <span className="logbook-pad" aria-hidden="true">
        .0
      </span>
    </>
  );
}

export default function Shots() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const coffees = useApi<Coffee[]>('/coffees');
  // Prefetched with the dashboard; it says how many shots there are beyond the list's limit.
  const stats = useApi<{ total: number }>(DASHBOARD.stats);
  const now = useNow();
  const requested = params.get('coffee') ?? '';
  // A link to a coffee that is gone, or not this brewer's, shows the whole log rather than nothing.
  const filtered = coffees.data?.find((c) => c.id === requested);
  const coffeeFilter = coffees.data && !filtered ? '' : requested;
  // Unfiltered, it asks for exactly what the dashboard does, so a visit from there draws at once.
  const shots = useApi<Shot[]>(
    coffeeFilter
      ? `/shots?coffeeId=${encodeURIComponent(coffeeFilter)}&limit=${SHOT_LIST_LIMIT}`
      : DASHBOARD.shots,
  );
  const navigate = useNavigate();
  const prefetchOnIntent = usePrefetchOnIntent();
  const [viewing, setViewing] = useState<Shot | null>(null);
  const anyPhoto = shots.data?.some((s) => s.photoUrl) ?? false;
  const back = { back: `/shots${location.search}` };

  const setCoffeeFilter = (id: string) =>
    setParams(id ? { coffee: id } : {}, { replace: true, preventScrollReset: true });

  const count = shots.data?.length ?? 0;
  const total = coffeeFilter ? filtered?.shotCount : stats.data?.total;
  // With no total to check against, a full list can only say it may be cut short.
  const countText =
    total != null && total > count
      ? `Latest ${count} of ${total} shots`
      : total == null && count >= SHOT_LIST_LIMIT
        ? `Your latest ${SHOT_LIST_LIMIT} shots`
        : `${count} ${count === 1 ? 'shot' : 'shots'}`;

  return (
    <>
      <div className="page-head spread">
        <h1>Shot log</h1>
        {/* Phones have the tab bar's Log shot; head-log hides this one there. */}
        <Link className="btn btn-primary head-log" to="/log" state={back}>
          Log a shot
        </Link>
      </div>

      <div className="logbook-tools">
        <select
          aria-label="Filter by coffee"
          value={coffeeFilter}
          onChange={(e) => setCoffeeFilter(e.target.value)}
        >
          <option value="">All coffees</option>
          {/* Until the coffees arrive, or if they don't, the asked-for one still needs an option:
              without it the box reads All coffees, and choosing that would change nothing. */}
          {coffees.data == null && coffeeFilter ? (
            <option value={coffeeFilter}>Selected coffee</option>
          ) : null}
          {(coffees.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · {c.roaster}
            </option>
          ))}
        </select>
        {shots.data ? <span className="logbook-count">{countText}</span> : null}
      </div>

      <div className="logbook">
        {shots.data == null ? (
          shots.error ? (
            <Banner kind="bad">Couldn't load your shots: {shots.error}</Banner>
          ) : (
            <Skeleton label="Loading shots" lines={6} />
          )
        ) : shots.data.length ? (
          <table className="table logbook-table">
            <thead>
              <tr>
                <th className="logbook-col-taste">
                  <span className="sr-only">Taste</span>
                </th>
                <th>Pulled</th>
                <th>Coffee</th>
                <th>Grinder</th>
                <th className="num logbook-col-grind">Grind</th>
                <th className="num logbook-col-dose">Dose → Yield</th>
                <th className="num logbook-col-ratio">Ratio</th>
                <th className="num logbook-col-time">Time</th>
                <th className="logbook-col-rating">Rating</th>
                <th className="logbook-col-actions">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            {byLocalDay(shots.data, now).map((day) => (
              <tbody key={day.key}>
                <tr className="logbook-day">
                  <th colSpan={COLUMNS} scope="rowgroup">
                    <span className="logbook-date">{day.date}</span>
                    {day.near ? <span className="logbook-near"> {day.near}</span> : null}
                  </th>
                </tr>
                {day.shots.map((s) => {
                  const pulled = clock(s.brewedAt);
                  const which = `${coffeeOf(s)}, ${day.near ?? day.date} at ${pulled}`;
                  return (
                    <tr
                      className="clickable"
                      key={s.id}
                      // The coffee cell's link is the keyboard way in; the row is a bigger target for a pointer.
                      onClick={() => navigate(`/shots/${s.id}`, { state: back })}
                      {...prefetchOnIntent(() => prefetchShot(s))}
                    >
                      <td data-label="Taste" className="logbook-taste">
                        {/* The cup carries the taste for every reader; the table shows only the cup, so
                            it names it on hover and focus. The word is for the entries' eyes only. */}
                        <Tooltip content={tasteLabel(s.tasteBalance)}>
                          <span
                            className="logbook-cup"
                            tabIndex={0}
                            role="img"
                            aria-label={tasteLabel(s.tasteBalance)}
                            data-bitter={(s.tasteBalance ?? 0) > 0 || undefined}
                          >
                            <ShotGlass yieldG={s.yieldG} taste={s.tasteBalance} width={26} />
                          </span>
                        </Tooltip>
                        <span className="logbook-taste-word" aria-hidden="true">
                          {tasteLabel(s.tasteBalance)}
                        </span>
                      </td>
                      <td data-label="Pulled" className="logbook-pulled">
                        <time dateTime={s.brewedAt}>{pulled}</time>
                      </td>
                      <td data-label="Coffee" className="logbook-coffee">
                        <Link
                          className="row-link"
                          to={`/shots/${s.id}`}
                          state={back}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {coffeeOf(s)}
                        </Link>
                      </td>
                      <td
                        data-label="Grinder"
                        className="logbook-grinder"
                        data-empty={s.grinderName == null || undefined}
                      >
                        {s.grinderName ?? '—'}
                      </td>
                      <td data-label="Grind" className="num">
                        {s.grindSetting == null ? '—' : aligned(s.grindSetting)}
                        {/* Always drawn, empty or not, so settings line up above and below. */}
                        <span className="logbook-microns">
                          {s.grindMicrons ? `${s.grindMicrons}µm` : null}
                        </span>
                      </td>
                      <td data-label="Dose → Yield" className="num">
                        {fmt(s.doseG)}
                        <span className="logbook-arrow"> → </span>
                        {aligned(s.yieldG)}
                      </td>
                      <td data-label="Ratio" className="num">
                        {ratio(s.doseG, s.yieldG)}
                      </td>
                      <td data-label="Time" className="num">
                        {fmt(s.shotTimeS)}
                        <span className="logbook-unit">s</span>
                      </td>
                      <td data-label="Rating" className="logbook-rating">
                        <RatingScore value={s.rating} />
                      </td>
                      <td className="logbook-actions">
                        {s.photoUrl ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              setViewing(s);
                            }}
                            title="See the pour"
                            aria-label={`See the pour: ${which}`}
                          >
                            <Camera aria-hidden="true" strokeWidth={1.75} />
                          </button>
                        ) : anyPhoto ? (
                          // Holds the photo button's place so every row's actions and stars line up.
                          <span className="btn btn-ghost btn-sm shot-row-slot" aria-hidden="true">
                            <Camera />
                          </span>
                        ) : null}
                        <Link
                          className="btn btn-ghost btn-sm"
                          to={`/log?from=${s.id}`}
                          state={back}
                          onClick={(e) => e.stopPropagation()}
                          title="Log another like this"
                          aria-label={`Log another like this: ${which}`}
                        >
                          <RotateCcw aria-hidden="true" strokeWidth={1.75} />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        ) : filtered ? (
          <Empty title={`No shots of ${filtered.name} yet`}>
            <button type="button" className="btn btn-sm" onClick={() => setCoffeeFilter('')}>
              Show all coffees
            </button>
          </Empty>
        ) : (
          <Empty title="No shots here yet">
            Pull one and log it — the numbers only get useful in a row.
          </Empty>
        )}
      </div>

      <AnimatePresence>
        {viewing?.photoUrl ? (
          <Modal
            key="pour"
            title={pourCaption(viewing) ?? 'The pour'}
            narrow
            onClose={() => setViewing(null)}
          >
            <div className="stack pour-view">
              <FadeInPhoto
                className="pour-photo"
                src={viewing.photoUrl}
                alt={`The cup from ${relativeDate(viewing.brewedAt)}`}
              />
              <Link
                className="btn"
                to={`/shots/${viewing.id}`}
                {...prefetchOnIntent(() => prefetchShot(viewing))}
              >
                Open the shot
              </Link>
            </div>
          </Modal>
        ) : null}
      </AnimatePresence>
    </>
  );
}
