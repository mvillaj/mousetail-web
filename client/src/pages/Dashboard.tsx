import { Fragment, useEffect, useState } from 'react';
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
import { useAuth } from '../lib/auth';
import { DASHBOARD } from './dashboardRequests';
import { CoachRoom } from '../components/Skeletons';
import WaitingCup from '../components/WaitingCup';
import { useDelayPassed } from '../hooks/useDelayPassed';
import { useEntrance } from '../hooks/useEntrance';
import {
  DashboardHead,
  RECENT_COLUMNS,
  RECENT_SHOTS,
  RecentShotsColumns,
  RecentShotsHeading,
  RecentShotsRoom,
  SummaryRoom,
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

// Longer than other pages wait, since this one shows nothing at all until it can show itself whole.
export const DASHBOARD_DELAY_MS = 300;
// Under the blink of a wait, and about how far apart answers asked for together land.
export const GATHER_MS = 120;

const PAGE_WAITING = 'Loading your dashboard…';
const COACH_WAITING = 'Reviewing your last shot…';

// What a section can draw: nothing yet, what was true before a change to the log, or the answer.
type Shown = 'outdated' | 'current' | null;
const shown = <T,>({ data, outdated, error }: ReturnType<typeof useApi<T>>): Shown =>
  data != null || error ? 'current' : outdated != null ? 'outdated' : null;

export default function Dashboard() {
  const location = useLocation();
  const navigate = useNavigate();
  const now = useNow();
  const prefetchOnIntent = usePrefetchOnIntent();
  // The page is up before sign-in has finished; it asks once it knows whose shots to ask for.
  const { user } = useAuth();
  const ask = (path: string) => (user ? path : null);
  const shots = useApi<Shot[]>(ask(DASHBOARD.shots));
  const stats = useApi<Stats>(ask(DASHBOARD.stats));
  const coffees = useApi<Coffee[]>(ask(DASHBOARD.coffees));
  const shotList = shots.data ?? shots.outdated;
  const coffeeList = coffees.data ?? coffees.outdated;
  const totals = stats.data ?? stats.outdated;

  const [justSaved, setJustSaved] = useState<{ shot: Shot; suggestion: Suggestion } | null>(null);

  // Read and clear { saved } state so a reload or Back doesn't reopen it.
  useEffect(() => {
    const state = location.state as { saved?: { shot: Shot; suggestion: Suggestion } } | null;
    if (state?.saved) {
      setJustSaved(state.saved);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, location.pathname, navigate]);

  const lastPull = shotList?.[0] ?? null;
  // A finished or frozen bag has nothing to dial in now, so coach the latest open one.
  const putAwayIds = new Set(
    (coffeeList ?? [])
      .filter((c) => c.finishedAt != null || frozenSince(c) != null)
      .map((c) => c.id),
  );
  const latest = shotList?.find((s) => s.coffeeId == null || !putAwayIds.has(s.coffeeId)) ?? null;
  const nothingOpen = lastPull != null && latest == null;
  const lastCoffee = coffeeList?.find((c) => c.id === lastPull?.coffeeId);
  const lastFrozen =
    lastCoffee != null && lastCoffee.finishedAt == null && frozenSince(lastCoffee) != null;
  const suggestion = latest ? suggestNextShot(latest, earlierShots(latest, shotList ?? [])) : null;
  const targetYieldG =
    latest && suggestion?.targetRatio != null ? latest.doseG * suggestion.targetRatio : null;
  const grindChange = suggestion?.direction === 'finer' || suggestion?.direction === 'coarser';

  const activeCoffeeShots =
    shotList && latest?.coffeeId
      ? shotList
          .filter((s) => s.coffeeId === latest.coffeeId)
          .slice(0, STRIP_MAX)
          .reverse()
      : [];

  // The shots are the page: nothing comes in before them. Once they are in, they wait a moment for the
  // rest, so answers that land close together arrive as one.
  const shotsIn = shown(shots) != null;
  const gathered = useDelayPassed(GATHER_MS, shotsIn);
  // The coffees say which bags are put away: without them the coach could advise on a finished one, then switch.
  const noShots = shots.data?.length === 0;
  const bags = noShots || shots.error ? 'current' : shown(coffees);
  const together = shotsIn && (gathered || (bags != null && shown(stats) != null));
  const recentShown = together ? shown(shots) : null;
  const totalsShown = together ? shown(stats) : null;
  let dialInShown: Shown = null;
  if (recentShown && bags) {
    dialInShown = recentShown === 'current' && bags === 'current' ? 'current' : 'outdated';
  }
  // Advice from before a change to the log MUST NOT pass for advice on it, so the coach waits.
  const coachReady = dialInShown === 'current';
  const assessment = !dialInShown
    ? null
    : latest && suggestion
      ? `${latest.id}: ${suggestion.reason}`
      : shots.error
        ? 'failed'
        : nothingOpen
          ? 'put away'
          : 'first shot';
  // The cup pours only for an assessment that differs from the one this visit opened on, which may be
  // the one a change to the log has just voided.
  const [openedOn, setOpenedOn] = useState(assessment);
  if (openedOn === null && assessment !== null) setOpenedOn(assessment);
  const pours = coachReady && assessment !== openedOn;

  // A section comes in whole, its surface with what is on it. Only what later changes on one that is
  // already there has an entrance of its own.
  const recentUp = recentShown != null;
  const topUp = dialInShown != null;
  const recentEntrance = useEntrance(recentUp ? 'up' : null);
  const topEntrance = useEntrance(topUp ? 'up' : null);
  const totalsEntrance = useEntrance(totalsShown);
  const coachChange = useEntrance(coachReady ? assessment : null, topUp);
  const dialInChange = useEntrance(dialInShown, topUp);
  const recentChange = useEntrance(recentShown, recentUp);

  const slow = useDelayPassed(DASHBOARD_DELAY_MS);
  // While the sections gather, the page is about to come in: no point starting to say it is loading.
  const loadingShown = slow && (!shotsIn || gathered);
  const waitingFor = !topUp ? loadingShown && PAGE_WAITING : slow && !coachReady && COACH_WAITING;

  // Without the shots there is no page to speak of, so only that failure is named. Until they are in,
  // there is no page to name one on.
  const loadErrors: string[] = [];
  if (recentUp && shots.error) {
    loadErrors.push(`Couldn't load your shots: ${shots.error}`);
  } else if (recentUp) {
    if (coffees.error && shots.data?.length) {
      loadErrors.push(
        `Couldn't load your coffees, so the coach's advice may be for a finished or frozen bag: ${coffees.error}`,
      );
    }
    if (stats.error) loadErrors.push(`Couldn't load your totals: ${stats.error}`);
  }
  const unavailable = <p className="faint small">Unavailable until your shots load.</p>;

  return (
    <>
      <DashboardHead
        shown={recentUp}
        line={
          !shotList
            ? undefined
            : lastPull
              ? `Last pull ${relativeDate(lastPull.brewedAt)}: ${lastPull.coffeeName ?? 'unnamed coffee'}.`
              : 'Nothing logged yet. Pull a shot and write it down.'
        }
        // With a coach card showing, a second primary would split the action.
        log={coachReady && !(latest && suggestion)}
      />

      {/* One announcement for the whole page, and only if the wait is noticeable. */}
      <p className="sr-only" role="status" data-page-loading={coachReady ? undefined : ''}>
        {waitingFor || null}
      </p>
      <WaitingCup className="dash-waiting" shown={loadingShown} done={topUp}>
        <ShotGlass yieldG={1} width={64} />
        <p>{PAGE_WAITING}</p>
      </WaitingCup>

      {loadErrors.map((message) => (
        <div className="dash-error" key={message}>
          <Banner kind="bad">{message}</Banner>
        </div>
      ))}

      {/* Its room is held from the first paint, and nothing of it is drawn until all of it can be. */}
      <div className={`dash-top${topUp ? '' : ' is-room'}`} data-enter={topEntrance}>
        <section
          className={`coach${coachReady && !(latest && suggestion) ? ' is-empty' : ''}`}
          aria-label="What to change next"
          aria-busy={!coachReady || undefined}
          data-change={coachChange}
          data-pours={pours || undefined}
        >
          {!coachReady ? (
            <CoachRoom />
          ) : latest && suggestion ? (
            <Fragment key={assessment}>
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
            </Fragment>
          ) : shots.error ? (
            <Fragment key={assessment}>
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
            </Fragment>
          ) : nothingOpen ? (
            <Fragment key={assessment}>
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
            </Fragment>
          ) : (
            <Fragment key={assessment}>
              <ShotGlass yieldG={0} width={108} className="coach-glass" saucer />
              <div>
                <h2 className="coach-headline">Pull your first shot</h2>
                <p className="coach-reason">
                  Log it here and the coach tells you the one thing to change next: grind, ratio, or
                  nothing at all.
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
            </Fragment>
          )}
          {topUp ? (
            // The cup is there at once, so the card is never bare; the words are for a real wait.
            <WaitingCup className="coach-waiting" shown done={coachReady}>
              <ShotGlass yieldG={1} width={108} saucer />
              <p data-shown={slow || undefined}>{COACH_WAITING}</p>
            </WaitingCup>
          ) : null}
        </section>

        <section
          className="card dialin-card"
          aria-label="Dial-in progress"
          aria-busy={dialInShown !== 'current' || undefined}
          data-change={dialInChange}
        >
          <div className="card-head">
            {!dialInShown ? (
              <h2>Dialing in</h2>
            ) : latest?.coffeeName ? (
              <h2>Dialing in {latest.coffeeName}</h2>
            ) : (
              <h2>Dial-in</h2>
            )}
            {dialInShown && latest?.coffeeId ? (
              <Link to={`/coffees/${latest.coffeeId}`}>Details</Link>
            ) : null}
          </div>
          {!dialInShown ? null : activeCoffeeShots.length >= 2 ? (
            <DialInStrip shots={activeCoffeeShots} history={shotList ?? []} />
          ) : shots.error ? (
            unavailable
          ) : (
            <Empty title={activeCoffeeShots.length === 1 ? 'One shot down' : 'Start dialing in'}>
              {activeCoffeeShots.length === 1
                ? 'Log another shot to see how your adjustments affect taste and extraction time.'
                : 'Log your first shot to start tracking this coffee.'}
            </Empty>
          )}
        </section>
      </div>

      {/* Their place is held unless the shots show there's nothing to total. */}
      {!totalsShown ? (
        noShots || shots.error ? null : (
          <SummaryRoom />
        )
      ) : totals && totals.total > 0 ? (
        <p className="dash-summary" data-enter={totalsEntrance}>
          <span>
            <b>{totals.total}</b>
            {totals.total === 1 ? 'shot' : 'shots'} logged
          </span>
          <span>
            <b>{totals.goodShots}</b>rated 4 stars or better
          </span>
          {totals.avgTimeS != null ? (
            <span>
              <b>
                {fmt(totals.avgTimeS)}
                <small>s</small>
              </b>
              average time
            </span>
          ) : null}
          {totals.avgRatio ? (
            <span>
              <b>1:{fmt(totals.avgRatio)}</b>average ratio
            </span>
          ) : null}
          <span>
            <b>{totals.activeDaysLast30}</b>
            {totals.activeDaysLast30 === 1 ? 'day' : 'days'} brewing in the past month
          </span>
        </p>
      ) : null}

      <section className={`recent-shots${recentUp ? '' : ' is-room'}`} data-enter={recentEntrance}>
        <RecentShotsHeading />
        <div className="recent-log" data-change={recentChange}>
          {!recentShown ? (
            <RecentShotsRoom />
          ) : shotList?.length ? (
            <table className="table recent-table">
              <RecentShotsColumns />
              {byLocalDay(shotList.slice(0, RECENT_SHOTS), now).map((day) => (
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
