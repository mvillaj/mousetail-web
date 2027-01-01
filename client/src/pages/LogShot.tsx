import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { AnimatePresence, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { ArrowLeft, Milk, Plus } from 'lucide-react';
import {
  earlierShots,
  suggestNextShot,
  type BrewProfileRecord,
  type Coffee,
  type Grinder,
  type Shot,
  type Suggestion,
} from '@brewlab/shared';
import { useApi } from '../lib/api';
import { baristaLine } from '../lib/coach';
import { fmt, pourCaption } from '../lib/format';
import { EASE_OUT_QUINT, motionReady } from '../lib/motion';
import { clearScaleShot, disconnectScale, scaleShotLogged } from '../lib/scale';
import { holdUnsaved } from '../lib/unsaved';
import { useScale } from '../hooks/useScale';
import { useWakeLock } from '../hooks/useWakeLock';
import CheckMark from '../components/CheckMark';
import { Banner, Confidence, Modal } from '../components/ui';
import PourSheet from '../components/PourSheet';
import ScaleControl from '../components/ScaleControl';
import ScalePanel from '../components/ScalePanel';
import ShotLogForm from '../components/ShotLogForm';
import ShotGlass, { tasteLabel } from '../components/ShotGlass';
import { prefetchShotLog, shotLogFrom } from './shotRequests';

// Where Done and the back link go. Only in-app paths are taken from link state.
function backTarget(
  state: unknown,
  coffee: { id: string; name: string } | null,
): { to: string; label: string } {
  const log = shotLogFrom(state);
  if (log) return { to: log, label: 'Shot log' };
  if (coffee) return { to: `/coffees/${coffee.id}`, label: coffee.name };
  return { to: '/', label: 'Home' };
}

function ShotFigures({ shot }: { shot: Shot }) {
  return (
    <>
      {shot.grindSetting != null ? (
        <span>
          grind <span className="mono">{shot.grindSetting}</span>
        </span>
      ) : null}
      <span>
        <span className="mono">{fmt(shot.shotTimeS)}</span> s
      </span>
      <span>
        <span className="mono">
          {fmt(shot.doseG)} → {fmt(shot.yieldG)}
        </span>{' '}
        g
      </span>
      <span>{tasteLabel(shot.tasteBalance)}</span>
    </>
  );
}

const REVEAL_EASE = [0.33, 1, 0.68, 1] as const;
// Rises in after the card opens, one line after another.
const rise = (move: boolean, delay: number) =>
  ({
    initial: move ? { opacity: 0, y: 8 } : false,
    animate: { opacity: 1, y: 0 },
    transition: { delay, duration: 0.45, ease: EASE_OUT_QUINT },
  }) as const;

// The success, after the Fellow send's: the card opens as a circle from the cup, which pours,
// then the coach's lines rise. --cx and --cy are the cup's centre, measured before paint.
function LoggedCoach({
  move,
  shot,
  suggestion,
  onNext,
  onPour,
  doneTo,
}: {
  move: boolean;
  shot: Shot;
  suggestion: Suggestion;
  onNext: () => void;
  onPour: () => void;
  doneTo: string;
}) {
  const card = useRef<HTMLElement>(null);
  const [revealing, setRevealing] = useState(move);
  useLayoutEffect(() => {
    const el = card.current;
    const cup = el?.querySelector('.coach-glass');
    if (!el || !cup) return;
    const box = el.getBoundingClientRect();
    const at = cup.getBoundingClientRect();
    el.style.setProperty('--cx', `${at.left - box.left + at.width / 2}px`);
    el.style.setProperty('--cy', `${at.top - box.top + at.height / 2}px`);
  }, []);
  const caption = pourCaption(shot);

  return (
    <m.section
      ref={card}
      className="coach log-coach"
      aria-label="What to change next"
      data-revealing={revealing || undefined}
      initial={move ? { '--reveal': '40px' } : false}
      animate={{ '--reveal': '1000px' }}
      exit={{ opacity: 0, transition: { duration: 0.15 } }}
      transition={{ duration: 0.65, ease: REVEAL_EASE }}
      onAnimationComplete={() => setRevealing(false)}
    >
      <ShotGlass
        yieldG={shot.yieldG}
        taste={shot.tasteBalance}
        width={108}
        className="coach-glass"
        saucer
        label={`This shot: ${fmt(shot.yieldG)} g out, ${tasteLabel(shot.tasteBalance).toLowerCase()}`}
      />
      <div>
        <m.h2 className="coach-headline" {...rise(move, 0.2)}>
          {baristaLine(suggestion, { grindKnown: shot.grindSetting != null })}
        </m.h2>
        <m.p className="coach-reason" {...rise(move, 0.28)}>
          {suggestion.reason}
        </m.p>
        <m.div className="coach-meta" {...rise(move, 0.34)}>
          <ShotFigures shot={shot} />
          {caption ? <span>{caption}</span> : null}
        </m.div>
      </div>
      <m.div
        className="coach-actions"
        initial={move ? { opacity: 0 } : false}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.45, duration: 0.35 }}
      >
        <button className="btn btn-primary" onClick={onNext}>
          <Plus aria-hidden="true" />
          Log the next shot
        </button>
        <button className="btn btn-ghost coach-pour" onClick={onPour}>
          <Milk aria-hidden="true" />
          {caption || shot.photoUrl ? 'Edit the pour' : 'Add your pour'}
        </button>
        <Link className="btn btn-ghost" to={doneTo}>
          Done
        </Link>
        <Confidence level={suggestion.confidence} />
      </m.div>
    </m.section>
  );
}

export default function LogShot() {
  const [params] = useSearchParams();
  const location = useLocation();
  const coffeeParam = params.get('coffee');
  const fromParam = params.get('from');

  const coffees = useApi<Coffee[]>('/coffees');
  const grinders = useApi<Grinder[]>('/grinders');
  const profiles = useApi<BrewProfileRecord[]>('/profiles');
  const shots = useApi<Shot[]>('/shots');
  // Asked for directly: the shot list is only the latest few hundred.
  const fromShot = useApi<Shot>(fromParam ? `/shots/${encodeURIComponent(fromParam)}` : null);
  const coffeeShots = useApi<Shot[]>(
    !fromParam && coffeeParam ? `/shots?coffeeId=${encodeURIComponent(coffeeParam)}&limit=1` : null,
  );

  // After a save: the coach's answer, then the next shot follows the saved one.
  const [saved, setSaved] = useState<{ shot: Shot; suggestion: Suggestion } | null>(null);
  const [following, setFollowing] = useState<Shot | null>(null);
  // The coach's answer lives only here: an update that reloaded to a blank form would make the shot look unlogged.
  const showingCoach = saved !== null;
  const scaleShot = useScale((s) => s.shot);
  const scaleOn = useScale((s) => s.status === 'on');
  useWakeLock(scaleOn);
  // A reload would drop the scale too, maybe mid-pour.
  const keepOpen = showingCoach || scaleOn;
  useEffect(() => (keepOpen ? holdUnsaved() : undefined), [keepOpen]);
  // A scale talks to one device at a time, so it's let go when the page is left.
  useEffect(
    () => () => {
      disconnectScale();
      clearScaleShot();
    },
    [],
  );
  const reduce = useReducedMotion() ?? false;
  // Still, or with no engine yet, everything simply appears.
  const move = motionReady() && !reduce;
  // The pour is made right after the shot is logged, so it can be added here too.
  // The sheet's title, set when it opens: it MUST NOT change while a save is under way.
  const [pourTitle, setPourTitle] = useState<string | null>(null);
  const [pourSaving, setPourSaving] = useState(false);

  function logNext(shot: Shot) {
    setFollowing(shot);
    setSaved(null);
  }

  // The Log shot tab, tapped on this page, is a new location on the same route. After a save it
  // means the next shot; mid-shot it changes nothing, so the form keeps what was typed.
  const [seenKey, setSeenKey] = useState(location.key);
  if (seenKey !== location.key) {
    setSeenKey(location.key);
    if (saved) {
      setFollowing(saved.shot);
      setSaved(null);
    }
  }

  const loadError =
    coffees.error ?? grinders.error ?? profiles.error ?? shots.error ?? coffeeShots.error;
  const ready =
    coffees.data &&
    grinders.data &&
    profiles.data &&
    shots.data &&
    !fromShot.loading &&
    !coffeeShots.loading;

  const finishedIds = new Set(
    (coffees.data ?? []).filter((c) => c.finishedAt != null).map((c) => c.id),
  );
  const basedOn =
    following ??
    (fromParam
      ? // A shot that's gone (deleted, or not this user's) leaves nothing to follow.
        (fromShot.data ?? null)
      : coffeeParam
        ? (coffeeShots.data?.[0] ?? null)
        : // A finished bag has nothing left to dial in, so follow the latest open one.
          ((shots.data ?? []).find((s) => s.coffeeId == null || !finishedIds.has(s.coffeeId)) ??
          null));
  const coffeeById = (id: string | null | undefined) =>
    (coffees.data ?? []).find((c) => c.id === id) ?? null;
  // Once following a saved shot, its coffee is the one being dialled in, whatever the link said.
  const coffee = coffeeById(following ? following.coffeeId : (coffeeParam ?? basedOn?.coffeeId));
  const back = backTarget(location.state, coffeeParam ? coffeeById(coffeeParam) : null);
  const lastAdvice = basedOn
    ? suggestNextShot(basedOn, earlierShots(basedOn, coffeeShots.data ?? shots.data ?? []))
    : null;

  return (
    <>
      <header className="page-head">
        <Link className="back small dim" to={back.to}>
          <ArrowLeft aria-hidden="true" />
          {back.label}
        </Link>
        <AnimatePresence mode="wait" initial={false}>
          <m.div
            key={saved ? 'logged' : 'log'}
            initial={move ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            transition={{ duration: 0.4, ease: EASE_OUT_QUINT }}
          >
            <h1 className={saved ? 'logged-title' : undefined}>
              {saved ? (
                <>
                  <CheckMark className="logged-mark" draw={move} />
                  Shot logged
                </>
              ) : (
                'Log a shot'
              )}
            </h1>
            <p>
              {saved
                ? saved.suggestion.direction === 'hold'
                  ? 'Nothing to change this time.'
                  : 'Here is the one thing to change.'
                : basedOn
                  ? `Following your last shot${coffee ? ` of ${coffee.name}` : ''}. Change only what you changed.`
                  : 'Pull it, then write down what happened.'}
            </p>
          </m.div>
        </AnimatePresence>
      </header>

      {loadError ? (
        <Banner kind="bad">Couldn't load what the form needs: {loadError}</Banner>
      ) : !ready ? (
        <p className="faint">Loading…</p>
      ) : (
        <AnimatePresence
          mode="wait"
          initial={false}
          // Up to the top only once the old view has faded, so the jump is never seen.
          onExitComplete={() => window.scrollTo({ top: 0 })}
        >
          {saved ? (
            <LoggedCoach
              key={saved.shot.id}
              move={move}
              shot={saved.shot}
              suggestion={saved.suggestion}
              onNext={() => logNext(saved.shot)}
              onPour={() =>
                setPourTitle(
                  pourCaption(saved.shot) || saved.shot.photoUrl
                    ? 'Edit the pour'
                    : 'Add your pour',
                )
              }
              doneTo={back.to}
            />
          ) : (
            <m.div
              key="form"
              initial={move ? { opacity: 0 } : false}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, y: -6, transition: { duration: 0.15, ease: 'easeIn' } }}
              transition={{ duration: 0.25 }}
            >
              {fromParam && !following && fromShot.error ? (
                <div className="log-missing">
                  <Banner kind="warn">
                    Couldn't open the shot to repeat ({fromShot.error}), so this one starts fresh.
                  </Banner>
                </div>
              ) : null}
              <div className="log-layout">
                {basedOn && lastAdvice ? (
                  <aside className="log-last" aria-label="Your last shot">
                    <ShotGlass
                      yieldG={basedOn.yieldG}
                      taste={basedOn.tasteBalance}
                      width={56}
                      className="log-last-cup"
                    />
                    <div className="log-last-body">
                      <h2>Last shot</h2>
                      <div className="log-last-figures">
                        <ShotFigures shot={basedOn} />
                      </div>
                      <p className="log-last-advice">
                        The coach said{' '}
                        <strong>
                          {baristaLine(lastAdvice, {
                            grindKnown: basedOn.grindSetting != null,
                          }).toLowerCase()}
                        </strong>
                        .
                      </p>
                    </div>
                  </aside>
                ) : null}
                <div className="card log-form">
                  <ShotLogForm
                    // A fresh form for each shot, so nothing measured carries over.
                    key={basedOn?.id ?? 'first'}
                    coffees={coffees.data ?? []}
                    grinders={grinders.data ?? []}
                    profiles={profiles.data ?? []}
                    // The link's coffee picks the first shot only; after that the followed shot's coffee leads.
                    defaultCoffeeId={following ? undefined : (coffeeParam ?? undefined)}
                    basedOn={basedOn}
                    scaleControl={<ScaleControl />}
                    scalePanel={(targetG, captured) => (
                      <ScalePanel targetG={targetG} captured={captured} />
                    )}
                    scaleShot={scaleShot}
                    onSaved={(shot, suggestion, weighed) => {
                      scaleShotLogged(weighed);
                      setSaved({ shot, suggestion });
                      void shots.reload();
                      // The save voided what the dashboard draws from; Done usually goes there.
                      void prefetchShotLog('/shots');
                    }}
                  />
                </div>
              </div>
            </m.div>
          )}
        </AnimatePresence>
      )}
      <AnimatePresence>
        {saved && pourTitle ? (
          <Modal
            key="pour"
            title={pourTitle}
            dismissible={!pourSaving}
            onClose={() => setPourTitle(null)}
          >
            <PourSheet
              shot={saved.shot}
              onSaved={(shot) => setSaved((prev) => prev && { ...prev, shot })}
              onSavingChange={setPourSaving}
              onDone={() => setPourTitle(null)}
            />
          </Modal>
        ) : null}
      </AnimatePresence>
    </>
  );
}
