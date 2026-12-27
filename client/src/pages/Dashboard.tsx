import { useEffect, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Coffee as CoffeeIcon, Plus } from 'lucide-react';
import {
  earlierShots,
  frozenSince,
  suggestNextShot,
  type Coffee,
  type Shot,
  type Suggestion,
} from '@brewlab/shared';
import { useApi } from '../lib/api';
import { DASHBOARD } from './dashboardRequests';
import { Placeholder } from '../components/Skeletons';
import { usePlaceholderDelay } from '../hooks/useDelayPassed';
import {
  DashboardBodySkeleton,
  DashboardHead,
  PendingSummary,
  RECENT_COLUMNS,
  RECENT_SHOTS,
  RecentShotsColumns,
  RecentShotsHeading,
} from './PageSkeleton';
import { baristaLine } from '../lib/coach';
import { Banner, Confidence, Empty, Modal, RatingScore } from '../components/ui';
import ShotGlass, { tasteLabel } from '../components/ShotGlass';
import DialInStrip from '../components/DialInStrip';
import Tooltip from '../components/Tooltip';
import { byLocalDay, clock } from '../lib/shotDays';
import { useNow } from '../hooks/useNow';
import { usePrefetchOnIntent } from '../hooks/usePrefetchOnIntent';
import { prefetchShot } from './shotRequests';
import { fmt, relativeDate } from '../lib/format';

interface Stats {
  total: number;
  avgRating: number | null;
  avgTimeS: number | null;
  avgRatio: number | null;
  goodShots: number;
  activeDaysLast30: number;
}

const STRIP_MAX = 8;

export default function Dashboard() {
  const location = useLocation();
  const navigate = useNavigate();
  const now = useNow();
  const prefetchOnIntent = usePrefetchOnIntent();
  const shots = useApi<Shot[]>(DASHBOARD.shots);
  const stats = useApi<Stats>(DASHBOARD.stats);
  const coffees = useApi<Coffee[]>(DASHBOARD.coffees);

  const [justSaved, setJustSaved] = useState<{ shot: Shot; suggestion: Suggestion } | null>(null);

  // Read and clear { saved } state so a reload or Back doesn't reopen it.
  useEffect(() => {
    const state = location.state as { saved?: { shot: Shot; suggestion: Suggestion } } | null;
    if (state?.saved) {
      setJustSaved(state.saved);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, location.pathname, navigate]);

  const lastPull = shots.data?.[0] ?? null;
  // A finished or frozen bag has nothing to dial in now, so coach the latest open one.
  const putAwayIds = new Set(
    (coffees.data ?? [])
      .filter((c) => c.finishedAt != null || frozenSince(c) != null)
      .map((c) => c.id),
  );
  const latest = shots.data?.find((s) => s.coffeeId == null || !putAwayIds.has(s.coffeeId)) ?? null;
  const nothingOpen = lastPull != null && latest == null;
  const lastCoffee = coffees.data?.find((c) => c.id === lastPull?.coffeeId);
  const lastFrozen =
    lastCoffee != null && lastCoffee.finishedAt == null && frozenSince(lastCoffee) != null;
  const suggestion = latest
    ? suggestNextShot(latest, earlierShots(latest, shots.data ?? []))
    : null;
  const targetYieldG =
    latest && suggestion?.targetRatio != null ? latest.doseG * suggestion.targetRatio : null;
  const grindChange = suggestion?.direction === 'finer' || suggestion?.direction === 'coarser';

  const activeCoffeeShots =
    shots.data && latest?.coffeeId
      ? shots.data
          .filter((s) => s.coffeeId === latest.coffeeId)
          .slice(0, STRIP_MAX)
          .reverse()
      : [];

  // First load only: a reload after logging keeps the old data on screen.
  const loadingShots = shots.data == null && !shots.error;
  const loadingStats = stats.data == null && !stats.error;
  // A quick first load waits for the stats too, so the page lands in one piece; a slow one draws what's in.
  const slow = usePlaceholderDelay();
  // The coffees say which bags are put away: without them the coach could advise on a finished one, then switch.
  const loadingCoffees = Boolean(shots.data?.length) && coffees.data == null && !coffees.error;
  const waiting = loadingShots || loadingCoffees || (loadingStats && !slow);
  // Without the shots there is no page to speak of, so only that failure is named.
  const loadErrors: string[] = [];
  if (shots.error) {
    loadErrors.push(`Couldn't load your shots: ${shots.error}`);
  } else {
    if (coffees.error && shots.data?.length) {
      loadErrors.push(
        `Couldn't load your coffees, so the coach's advice may be for a finished or frozen bag: ${coffees.error}`,
      );
    }
    if (stats.error) loadErrors.push(`Couldn't load your totals: ${stats.error}`);
  }
  // Hold the strip's place unless the shots show there's nothing to total.
  const statsPending = loadingStats && Boolean(shots.data?.length);
  const unavailable = <p className="faint small">Unavailable until your shots load.</p>;

  return (
    <>
      <DashboardHead
        line={
          loadingShots || shots.error
            ? undefined
            : lastPull
              ? `Last pull ${relativeDate(lastPull.brewedAt)}: ${lastPull.coffeeName ?? 'unnamed coffee'}.`
              : 'Nothing logged yet. Pull a shot and write it down.'
        }
        // With a coach card showing, a second primary would split the action.
        log={!waiting && !(latest && suggestion)}
      />

      {waiting ? (
        <Placeholder label="Loading your shots">
          <DashboardBodySkeleton />
        </Placeholder>
      ) : (
        <>
          {loadErrors.map((message) => (
            <div className="dash-error" key={message}>
              <Banner kind="bad">{message}</Banner>
            </div>
          ))}

          <div className="dash-top">
            {latest && suggestion ? (
              <section className="coach" aria-label="What to change next" key={latest.id}>
                {/* The cup is the last shot's recorded taste; like the shot log's, it names it on hover,
                    focus or a tap. */}
                <Tooltip content={tasteLabel(latest.tasteBalance)} openOnPress>
                  <button
                    type="button"
                    className="coach-cup"
                    aria-label={tasteLabel(latest.tasteBalance)}
                  >
                    <ShotGlass
                      yieldG={latest.yieldG}
                      taste={latest.tasteBalance}
                      width={108}
                      className="coach-glass"
                      saucer
                    />
                  </button>
                </Tooltip>
                <div>
                  <h2 className="coach-headline">
                    {baristaLine(suggestion, {
                      grindKnown: latest.grindSetting != null,
                      withRatio: targetYieldG == null,
                    })}
                  </h2>
                  <p className="coach-reason">{suggestion.reason}</p>
                  {/* The recipe as last pulled; the reading the coach changes runs on to its next value. */}
                  <div className="coach-readings-fit">
                    <dl className="coach-readings" aria-label="Last shot, and what changes">
                      <div>
                        <dt>Dose</dt>
                        <dd>
                          {fmt(latest.doseG)}
                          <span className="coach-unit"> g</span>
                        </dd>
                      </div>
                      <div className={targetYieldG == null ? undefined : 'is-change'}>
                        <dt>Yield</dt>
                        <dd>
                          {targetYieldG == null ? (
                            fmt(latest.yieldG)
                          ) : (
                            <>
                              <span className="coach-was">{fmt(latest.yieldG)}</span>
                              <span className="coach-arrow" aria-hidden="true">
                                {' → '}
                              </span>
                              <span className="sr-only"> to </span>
                              {fmt(targetYieldG)}
                            </>
                          )}
                          <span className="coach-unit"> g</span>
                        </dd>
                      </div>
                      <div className={grindChange ? 'is-change' : undefined}>
                        <dt>Grind</dt>
                        <dd>
                          {grindChange ? (
                            <>
                              {latest.grindSetting != null ? (
                                <>
                                  <span className="coach-was">{latest.grindSetting}</span>
                                  <span className="coach-arrow" aria-hidden="true">
                                    {' → '}
                                  </span>
                                  <span className="sr-only"> then </span>
                                </>
                              ) : null}
                              {suggestion.steps}
                              {/* Steps, not a setting: the arrow MUST NOT read as a move to setting 2. */}
                              <span className="coach-unit">
                                {` step${suggestion.steps === 1 ? '' : 's'} ${suggestion.direction}`}
                              </span>
                            </>
                          ) : (
                            (latest.grindSetting ?? '—')
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt>Time</dt>
                        <dd>
                          {fmt(latest.shotTimeS)}
                          <span className="coach-unit"> s</span>
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>
                <div className="coach-actions">
                  <Link className="btn btn-primary" to="/log">
                    <Plus aria-hidden="true" />
                    Log the next shot
                  </Link>
                  {latest.coffeeId ? (
                    <Link className="btn btn-ghost coach-coffee" to={`/coffees/${latest.coffeeId}`}>
                      <CoffeeIcon aria-hidden="true" />
                      <span className="coach-coffee-name">{latest.coffeeName}</span>
                    </Link>
                  ) : null}
                  <Confidence level={suggestion.confidence} />
                </div>
              </section>
            ) : shots.error ? (
              <section className="coach is-empty">
                <ShotGlass yieldG={0} width={100} className="coach-glass" saucer />
                <div>
                  <p className="coach-reason">The coach needs your shots, and they didn't load.</p>
                </div>
                <div className="coach-actions">
                  <Link className="btn btn-primary" to="/log">
                    <Plus aria-hidden="true" />
                    Log a shot
                  </Link>
                </div>
              </section>
            ) : nothingOpen ? (
              <section className="coach is-empty" aria-label="What to change next">
                <ShotGlass yieldG={0} width={108} className="coach-glass" saucer />
                <div>
                  <h2 className="coach-headline">
                    {lastFrozen ? 'That bag is in the freezer' : 'That bag is finished'}
                  </h2>
                  <p className="coach-reason">
                    {lastFrozen
                      ? 'Take it out from its coffee page, or pull a shot of another coffee, and the coach picks up from there.'
                      : 'Start a new bag from its coffee page, or pull a shot of another coffee, and the coach picks up from there.'}
                  </p>
                </div>
                <div className="coach-actions">
                  <Link className="btn btn-primary" to="/log">
                    <Plus aria-hidden="true" />
                    Log a shot
                  </Link>
                </div>
              </section>
            ) : (
              <section className="coach is-empty" aria-label="What to change next">
                <ShotGlass yieldG={0} width={108} className="coach-glass" saucer />
                <div>
                  <h2 className="coach-headline">Pull your first shot</h2>
                  <p className="coach-reason">
                    Log it here and the coach tells you the one thing to change next: grind, ratio,
                    or nothing at all.
                  </p>
                  <p className="coach-reason">
                    New to espresso? <Link to="/getting-started">Start here</Link>.
                  </p>
                </div>
                <div className="coach-actions">
                  <Link className="btn btn-primary" to="/log">
                    <Plus aria-hidden="true" />
                    Log a shot
                  </Link>
                </div>
              </section>
            )}

            <section className="card dialin-card" aria-label="Dial-in progress">
              <div className="card-head">
                <h2>{latest?.coffeeName ? `Dialing in ${latest.coffeeName}` : 'Dial-in'}</h2>
                {latest?.coffeeId ? <Link to={`/coffees/${latest.coffeeId}`}>Details</Link> : null}
              </div>
              {activeCoffeeShots.length >= 2 ? (
                <DialInStrip shots={activeCoffeeShots} history={shots.data ?? []} />
              ) : shots.error ? (
                unavailable
              ) : (
                <Empty
                  title={activeCoffeeShots.length === 1 ? 'One shot down' : 'Start dialing in'}
                >
                  {activeCoffeeShots.length === 1
                    ? 'Log another shot to see how your adjustments affect taste and extraction time.'
                    : 'Log your first shot to start tracking this coffee.'}
                </Empty>
              )}
            </section>
          </div>

          {statsPending ? (
            <PendingSummary />
          ) : stats.data && stats.data.total > 0 ? (
            <p className="dash-summary">
              <span>
                <b>{stats.data.total}</b>
                {stats.data.total === 1 ? 'shot' : 'shots'} logged
              </span>
              <span>
                <b>{stats.data.goodShots}</b>rated 4 stars or better
              </span>
              {stats.data.avgTimeS != null ? (
                <span>
                  <b>
                    {fmt(stats.data.avgTimeS)}
                    <small>s</small>
                  </b>
                  average time
                </span>
              ) : null}
              {stats.data.avgRatio ? (
                <span>
                  <b>1:{fmt(stats.data.avgRatio)}</b>average ratio
                </span>
              ) : null}
              <span>
                <b>{stats.data.activeDaysLast30}</b>
                {stats.data.activeDaysLast30 === 1 ? 'day' : 'days'} brewing in the past month
              </span>
            </p>
          ) : null}

          <section className="recent-shots">
            <RecentShotsHeading />
            <div className="recent-log">
              {shots.data?.length ? (
                <table className="table recent-table">
                  <RecentShotsColumns />
                  {byLocalDay(shots.data.slice(0, RECENT_SHOTS), now).map((day) => (
                    <tbody key={day.key}>
                      <tr className="logbook-day">
                        <th colSpan={RECENT_COLUMNS} scope="rowgroup">
                          <span className="logbook-date">{day.near ?? day.short}</span>
                        </th>
                      </tr>
                      {day.shots.map((s) => (
                        <tr
                          key={s.id}
                          className="clickable"
                          // The coffee cell's link is the keyboard way in; the row is a bigger target for a pointer.
                          onClick={() => navigate(`/shots/${s.id}`)}
                          {...prefetchOnIntent(() => prefetchShot(s))}
                        >
                          <td className="glass-cell">
                            <ShotGlass yieldG={s.yieldG} taste={s.tasteBalance} width={26} />
                          </td>
                          <td data-label="Pulled" className="logbook-pulled">
                            <time dateTime={s.brewedAt}>{clock(s.brewedAt)}</time>
                          </td>
                          <td data-label="Coffee">
                            <Link
                              className="row-link"
                              to={`/shots/${s.id}`}
                              onClick={(e) => e.stopPropagation()}
                            >
                              {s.coffeeName ?? 'Shot'}
                            </Link>
                          </td>
                          <td
                            data-label="Grind"
                            className="num dim"
                            data-empty={s.grindSetting == null || undefined}
                          >
                            <span>
                              {s.grindSetting ?? '—'}
                              {s.grindMicrons ? (
                                <span className="faint"> · {s.grindMicrons}µm</span>
                              ) : null}
                            </span>
                          </td>
                          <td data-label="Dose → Yield" className="num">
                            {fmt(s.doseG)} → {fmt(s.yieldG)}
                          </td>
                          <td data-label="Time" className="num">
                            {fmt(s.shotTimeS)}s
                          </td>
                          <td data-label="Rating">
                            <RatingScore value={s.rating} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  ))}
                </table>
              ) : shots.error ? (
                unavailable
              ) : (
                <Empty title="No shots yet">Your pulls show up here, newest first.</Empty>
              )}
            </div>
          </section>
        </>
      )}

      <AnimatePresence>
        {justSaved ? (
          <Modal key="justSaved" title="Shot logged" onClose={() => setJustSaved(null)}>
            <div className="stack">
              <div className="row align-end gap-4">
                <ShotGlass
                  yieldG={justSaved.shot.yieldG}
                  taste={justSaved.shot.tasteBalance}
                  width={64}
                  className="coach-glass"
                />
                <div>
                  <h2 className="coach-line">
                    {baristaLine(justSaved.suggestion, {
                      grindKnown: justSaved.shot.grindSetting != null,
                    })}
                  </h2>
                  <p className="coach-reason">{justSaved.suggestion.reason}</p>
                </div>
              </div>
              <button className="btn btn-primary" onClick={() => setJustSaved(null)}>
                Got it
              </button>
            </div>
          </Modal>
        ) : null}
      </AnimatePresence>
    </>
  );
}
