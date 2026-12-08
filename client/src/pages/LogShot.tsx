import { useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Plus } from 'lucide-react';
import {
  suggestNextShot,
  type BrewProfileRecord,
  type Coffee,
  type Grinder,
  type Shot,
  type Suggestion,
} from '@brewlab/shared';
import { useApi } from '../lib/api';
import { baristaLine } from '../lib/coach';
import { fmt } from '../lib/format';
import { Banner, Confidence } from '../components/ui';
import ShotLogForm from '../components/ShotLogForm';
import ShotGlass, { tasteLabel } from '../components/ShotGlass';

// Where Done and the back link go. Only in-app paths are taken from link state.
function backTarget(
  state: unknown,
  coffee: { id: string; name: string } | null,
): { to: string; label: string } {
  const back = (state as { back?: unknown } | null)?.back;
  if (back === '/shots') return { to: '/shots', label: 'Shot log' };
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

  function logNext(shot: Shot) {
    setFollowing(shot);
    setSaved(null);
    window.scrollTo({ top: 0 });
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
  const lastAdvice = basedOn ? suggestNextShot(basedOn) : null;

  return (
    <>
      <header className="page-head">
        <Link className="back small dim" to={back.to}>
          <ArrowLeft aria-hidden="true" />
          {back.label}
        </Link>
        <h1>{saved ? 'Shot logged' : 'Log a shot'}</h1>
        <p>
          {saved
            ? saved.suggestion.direction === 'hold'
              ? 'Nothing to change this time.'
              : 'Here is the one thing to change.'
            : basedOn
              ? `Following your last shot${coffee ? ` of ${coffee.name}` : ''}. Change only what you changed.`
              : 'Pull it, then write down what happened.'}
        </p>
      </header>

      {loadError ? (
        <Banner kind="bad">Couldn't load what the form needs: {loadError}</Banner>
      ) : !ready ? (
        <p className="faint">Loading…</p>
      ) : saved ? (
        <section className="coach log-coach" aria-label="What to change next">
          <ShotGlass
            yieldG={saved.shot.yieldG}
            taste={saved.shot.tasteBalance}
            width={108}
            className="coach-glass"
            saucer
            label={`This shot: ${fmt(saved.shot.yieldG)} g out, ${tasteLabel(saved.shot.tasteBalance).toLowerCase()}`}
          />
          <div>
            <h2 className="coach-headline">{baristaLine(saved.suggestion)}</h2>
            <p className="coach-reason">{saved.suggestion.reason}</p>
            <div className="coach-meta">
              <ShotFigures shot={saved.shot} />
            </div>
          </div>
          <div className="coach-actions">
            <button className="btn btn-primary" onClick={() => logNext(saved.shot)}>
              <Plus aria-hidden="true" />
              Log the next shot
            </button>
            <Link className="btn btn-ghost" to={back.to}>
              Done
            </Link>
            <Confidence level={saved.suggestion.confidence} />
          </div>
        </section>
      ) : (
        <>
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
                    The coach said <strong>{baristaLine(lastAdvice).toLowerCase()}</strong>.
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
                // "Log another with these numbers" repeats the yield; the next shot weighs it again.
                copyYield={Boolean(fromParam) && !following}
                onSaved={(shot, suggestion) => {
                  setSaved({ shot, suggestion });
                  void shots.reload();
                  window.scrollTo({ top: 0 });
                }}
              />
            </div>
          </div>
        </>
      )}
    </>
  );
}
