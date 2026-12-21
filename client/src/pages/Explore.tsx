import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AnimatePresence, useReducedMotion, type Variants } from 'motion/react';
import * as m from 'motion/react-m';
import { type BrewProfileRecord, type Coffee, type FellowConnectionStatus } from '@brewlab/shared';
import { api, useApi } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useMachines } from '../lib/machines';
import { Banner, Empty } from '../components/ui';
import { Placeholder } from '../components/Skeletons';
import {
  ExploreBar,
  ExploreCoffeesSkeleton,
  ExploreHead,
  ExploreProfilesSkeleton,
  ExploreSignInBanner,
} from './PageSkeleton';
import { Check } from 'lucide-react';
import { ArrowRight, Copy as CopyIcon } from '../components/NavIcons';
import GetProfileDialog, { espressoMachine } from '../components/GetProfileDialog';
import CoffeeCard, { EAGER_CARDS } from '../components/CoffeeCard';
import Toggle from '../components/Toggle';
import ProfileRecipeCard from '../components/ProfileRecipeCard';
import CheckMark from '../components/CheckMark';
import { useToast } from '../components/Toast';
import { useProfileCurves } from '../hooks/useProfileCurves';

// Lucide's eye. Turning it on, it blinks and a slash draws across; off, the slash draws back out.
const slash: Variants = {
  open: { pathLength: 0, opacity: 0, transition: { duration: 0.2, ease: 'easeIn' } },
  shut: { pathLength: 1, opacity: 1, transition: { duration: 0.25, ease: 'easeOut', delay: 0.15 } },
};
// Reduced motion: the slash snaps. The blink's CSS stops itself.
const slashSnap: Variants = {
  open: { pathLength: 0, opacity: 0, transition: { duration: 0 } },
  shut: { pathLength: 1, opacity: 1, transition: { duration: 0 } },
};

function HideEye({ hidden }: { hidden: boolean }) {
  const reduce = useReducedMotion();
  // Counts changes since mount, so it blinks on a toggle but not when it comes back from another tab.
  // Motion's initial={false} still plays keyframes on mount, hence CSS.
  const [seen, setSeen] = useState(hidden);
  const [blinks, setBlinks] = useState(0);
  if (hidden !== seen) {
    setSeen(hidden);
    setBlinks(blinks + 1);
  }
  return (
    <m.svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      initial={false}
      animate={hidden ? 'shut' : 'open'}
    >
      {/* A new key restarts the animation. */}
      <g key={blinks} className={blinks ? 'eye-blink' : undefined}>
        <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
        <circle cx="12" cy="12" r="3" />
      </g>
      <m.path d="m2 2 20 20" variants={reduce ? slashSnap : slash} />
    </m.svg>
  );
}

// Hovered or keyboard-focused, for an icon that plays then. Keyboard focus only, so a click doesn't hold it.
function useActive() {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  return [
    hovered || focused,
    {
      onPointerEnter: () => setHovered(true),
      onPointerLeave: () => setHovered(false),
      onFocus: (e: FocusEvent<HTMLElement>) =>
        setFocused(e.currentTarget.matches(':focus-visible')),
      onBlur: () => setFocused(false),
    },
  ] as const;
}

// The card's main action, on a lighter wash: its arrow slides ahead while hovered, as Sign in's does.
function SendAction({ label, onClick }: { label: string; onClick: () => void }) {
  const [active, handlers] = useActive();
  return (
    <button className="btn btn-sm send-action" onClick={onClick} {...handlers}>
      {label}
      <ArrowRight className="send-action-arrow" animate={active} />
    </button>
  );
}

// How long the tick stays on the button, before it gives way to a link to the copy.
const CLONED_MS = 2000;

// Clones once, and answers on the button itself, where the user is looking: it is held while the
// request runs, then shows a tick in the copy icon's place. A failure is a toast, since the button resets.
// With `shelf`, the tick then gives way to a link to the copy, and a copy made before (`copyId`) shows
// that link from the start. Without it, the button keeps its tick and stays off.
function CloneButton({
  name,
  clone,
  copyId,
  shelf,
}: {
  name: string;
  clone: () => Promise<{ id: string }>;
  copyId?: string | null;
  shelf?: { label: string; to: (id: string) => string };
}) {
  const toast = useToast();
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [madeId, setMadeId] = useState<string>();
  const [active, handlers] = useActive();

  useEffect(() => {
    if (state !== 'done' || !shelf) return;
    const timer = setTimeout(() => setState('idle'), CLONED_MS);
    return () => clearTimeout(timer);
  }, [state, shelf]);

  async function onClick() {
    setState('busy');
    try {
      const made = await clone();
      setMadeId(made.id);
      setState('done');
    } catch (err) {
      setState('idle');
      toast({
        kind: 'error',
        title: `Couldn't clone "${name}"`,
        description: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const done = state === 'done';
  // The button is sized to the label showing, so it grows to fit "Cloned" and shrinks back.
  const idleLabel = useRef<HTMLSpanElement>(null);
  const doneLabel = useRef<HTMLSpanElement>(null);
  const [widths, setWidths] = useState<{ idle: number; done: number }>();
  useLayoutEffect(() => {
    const idle = idleLabel.current;
    const done = doneLabel.current;
    if (!idle || !done) return;
    const measure = () => {
      if (idle.offsetWidth && done.offsetWidth) {
        setWidths({ idle: idle.offsetWidth, done: done.offsetWidth });
      }
    };
    measure();
    // The web font arriving, or a text size change, moves the labels' widths after this first reading.
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(idle);
    ro.observe(done);
    return () => ro.disconnect();
  }, []);
  // Plus the button's padding (13px a side) and border (1px a side).
  const width = widths ? (done ? widths.done : widths.idle) + 28 : undefined;
  const shelfId = madeId ?? copyId;

  return (
    <>
      {shelf && shelfId && !done ? (
        <Link className="btn btn-sm btn-ghost clone-btn" to={shelf.to(shelfId)}>
          <Check aria-hidden="true" className="clone-shelf-check" />
          {shelf.label}
        </Link>
      ) : (
        <button
          className="btn btn-sm btn-ghost clone-btn"
          data-done={done || undefined}
          disabled={state !== 'idle'}
          onClick={onClick}
          style={{ width }}
          {...handlers}
        >
          <span ref={idleLabel} aria-hidden={done || undefined} className="clone-label">
            <CopyIcon animate={active} />
            Clone
          </span>
          <span
            ref={doneLabel}
            aria-hidden={!done || undefined}
            className="clone-label clone-label-done"
          >
            {/* Remounted on success so the tick draws in; otherwise it only holds the label's width. */}
            <CheckMark key={String(done)} className="clone-mark" draw={done} />
            Cloned
          </span>
        </button>
      )}
      <span className="sr-only" aria-live="polite">
        {done ? `Cloned "${name}"` : ''}
      </span>
    </>
  );
}

export default function Explore() {
  const { user } = useAuth();
  const { capabilities } = useMachines();
  // Signed in, shared profiles are only browsable if you own something that could run one.
  // Signed out, they are on show, read only, as a reason to sign up.
  const canProfile = !user || capabilities.profiling !== 'none';
  // In the address, so coming back from a profile's page lands on Profiles again.
  const [address, setAddress] = useSearchParams();
  const tab = address.get('tab') === 'profiles' ? 'profiles' : 'coffees';
  const setTab = (next: 'coffees' | 'profiles') =>
    setAddress(next === 'profiles' ? { tab: next } : {}, {
      replace: true,
      preventScrollReset: true,
    });
  // Losing the capability on the profiles tab falls back to coffees.
  const activeTab = canProfile ? tab : 'coffees';
  const [q, setQ] = useState('');
  const [roast, setRoast] = useState('');
  const [hideMine, setHideMine] = useState(false);
  const [getting, setGetting] = useState<BrewProfileRecord | null>(null);
  // Copies made from the dialog, by shared profile, so a retry sends the same copy.
  const [copies, setCopies] = useState<Record<string, string>>({});

  // Search and filters on: an empty list is a miss, not an empty library.
  const filtered = Boolean(q || roast || hideMine);
  const clearAll = () => {
    setQ('');
    setRoast('');
    setHideMine(false);
  };

  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (roast) params.set('roast', roast);
  if (hideMine) params.set('hideMine', '1');
  const coffees = useApi<Coffee[]>(`/coffees/public?${params}`);
  const profiles = useApi<BrewProfileRecord[]>(canProfile ? '/profiles/public' : null);
  const fellow = useApi<FellowConnectionStatus>(user && canProfile ? '/fellow/status' : null);
  const machine = espressoMachine(fellow.data);

  const { plotRef, curveH, span } = useProfileCurves(profiles.data);

  return (
    <>
      <ExploreHead canProfile={canProfile} />

      <ExploreBar
        tab={activeTab}
        onTab={setTab}
        showTabs={canProfile}
        q={q}
        onQ={setQ}
        roast={roast}
        onRoast={setRoast}
        hideMine={hideMine}
        onHideMine={setHideMine}
        mine={
          user ? (
            <Toggle pressed={hideMine} onPressedChange={setHideMine}>
              <HideEye hidden={hideMine} />
              Hide mine
            </Toggle>
          ) : null
        }
      />

      {user ? null : <ExploreSignInBanner tab={activeTab} />}

      {activeTab === 'coffees' ? (
        coffees.data == null ? (
          coffees.error ? (
            <Banner kind="bad">Couldn't load published coffees: {coffees.error}</Banner>
          ) : (
            <Placeholder label="Loading coffees">
              <ExploreCoffeesSkeleton />
            </Placeholder>
          )
        ) : coffees.data.length ? (
          <div className="grid grid-2 shelf-grid">
            {coffees.data.map((c, i) => (
              <CoffeeCard
                key={c.id}
                coffee={c}
                eager={i < EAGER_CARDS}
                byline
                linked={Boolean(user)}
                action={
                  !user || c.ownerId === user.id ? null : (
                    <CloneButton
                      name={c.name}
                      copyId={c.myCloneId}
                      shelf={{ label: 'On your shelf', to: (copy) => `/coffees/${copy}` }}
                      clone={() =>
                        api<{ id: string }>(`/coffees/${c.id}/clone`, { method: 'POST' }).catch(
                          (err: unknown) => {
                            // A refusal can mean this list is stale, such as a copy made in another tab.
                            void coffees.reload();
                            throw err;
                          },
                        )
                      }
                    />
                  )
                }
              />
            ))}
          </div>
        ) : filtered ? (
          <Empty title="No matching coffees">
            Nothing fits{' '}
            {q && (roast || hideMine)
              ? 'that search and these filters'
              : q
                ? 'that search'
                : 'these filters'}
            . Try something broader.
            <div className="mt-2">
              <button className="btn btn-sm btn-ghost" onClick={clearAll}>
                Clear all
              </button>
            </div>
          </Empty>
        ) : (
          <Empty title="Nothing published yet">
            Publish one of your own coffees to get this started.
          </Empty>
        )
      ) : profiles.data == null ? (
        profiles.error ? (
          <Banner kind="bad">Couldn't load shared profiles: {profiles.error}</Banner>
        ) : (
          <Placeholder label="Loading profiles">
            <ExploreProfilesSkeleton actions={user != null} />
          </Placeholder>
        )
      ) : profiles.data.length ? (
        <div className="grid profile-recipes">
          {profiles.data.map((p, i) => (
            <ProfileRecipeCard
              key={p.id}
              record={p}
              to={p.userId === user?.id ? `/profiles/${p.id}` : `/explore/profiles/${p.id}`}
              subtitle={`by ${p.ownerName}`}
              plotRef={i === 0 ? plotRef : undefined}
              curveH={curveH}
              span={span}
              foot={
                !user || p.userId === user.id ? null : (
                  <div className="profile-recipe-actions">
                    <CloneButton
                      name={p.name}
                      clone={() =>
                        api<{ id: string }>(`/profiles/${p.id}/clone`, { method: 'POST' })
                      }
                    />
                    {machine || p.shareLink ? (
                      <SendAction label="Send to Fellow" onClick={() => setGetting(p)} />
                    ) : null}
                  </div>
                )
              }
            />
          ))}
        </div>
      ) : (
        <Empty title="No shared profiles yet" />
      )}

      <AnimatePresence>
        {getting ? (
          <GetProfileDialog
            key={getting.id}
            profile={getting}
            machine={machine}
            savedCopy={copies[getting.id] ?? null}
            onCopied={(copyId) => setCopies((c) => ({ ...c, [getting.id]: copyId }))}
            onClose={() => setGetting(null)}
          />
        ) : null}
      </AnimatePresence>
    </>
  );
}
