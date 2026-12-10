import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useReducedMotion, type Variants } from 'motion/react';
import * as m from 'motion/react-m';
import type { BrewProfileRecord, Coffee } from '@brewlab/shared';
import { api, useApi } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useMachines } from '../lib/machines';
import { Banner, Empty, Segmented, Skeleton } from '../components/ui';
import CoffeeCard from '../components/CoffeeCard';
import Toggle from '../components/Toggle';
import { ProfileCurve } from '../components/charts';
import { ROAST_LEVELS, tempF } from '../lib/format';
import { totalDurationS, yieldG } from '@brewlab/shared';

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

export default function Explore() {
  const { user } = useAuth();
  const { capabilities } = useMachines();
  // Shared profiles are only browsable if you own something that could run one.
  const canProfile = capabilities.profiling !== 'none';
  const [tab, setTab] = useState<'coffees' | 'profiles'>('coffees');
  // Losing the capability on the profiles tab falls back to coffees.
  const activeTab = canProfile ? tab : 'coffees';
  const [q, setQ] = useState('');
  const [roast, setRoast] = useState('');
  const [hideMine, setHideMine] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (roast) params.set('roast', roast);
  if (hideMine) params.set('hideMine', '1');
  const coffees = useApi<Coffee[]>(`/coffees/public?${params}`);
  const profiles = useApi<BrewProfileRecord[]>(canProfile ? '/profiles/public' : null);

  async function cloneCoffee(c: Coffee) {
    await api(`/coffees/${c.id}/clone`, { method: 'POST' });
    setFlash(`"${c.name}" is on your shelf.`);
  }

  async function cloneProfile(p: BrewProfileRecord) {
    await api(`/profiles/${p.id}/clone`, { method: 'POST' });
    setFlash(`"${p.name}" copied into your profiles.`);
  }

  return (
    <>
      <div className="page-head">
        <h1>Explore</h1>
        <p>
          {canProfile ? 'Coffees and profiles' : 'Coffees'} other people have published. Clone
          anything onto your own shelf.
        </p>
      </div>

      <div className="row-wrap mb-4">
        {canProfile ? (
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: 'coffees', label: 'Coffees' },
              { value: 'profiles', label: 'Profiles' },
            ]}
          />
        ) : null}
        {activeTab === 'coffees' ? (
          <>
            {user ? (
              <Toggle pressed={hideMine} onPressedChange={setHideMine}>
                <HideEye hidden={hideMine} />
                Hide mine
              </Toggle>
            ) : null}
            <input
              className="max-w-md"
              placeholder="Search roaster, origin, varietal…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <select className="max-w-sm" value={roast} onChange={(e) => setRoast(e.target.value)}>
              <option value="">Any roast level</option>
              {ROAST_LEVELS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </>
        ) : null}
      </div>

      {flash ? (
        <div className="mb-4">
          <Banner kind="good">{flash}</Banner>
        </div>
      ) : null}

      {activeTab === 'coffees' ? (
        coffees.data == null ? (
          coffees.error ? (
            <Banner kind="bad">Couldn't load published coffees: {coffees.error}</Banner>
          ) : (
            <Skeleton label="Loading coffees" className="card" />
          )
        ) : coffees.data.length ? (
          <div className="grid grid-2 shelf-grid">
            {coffees.data.map((c) => (
              <CoffeeCard
                key={c.id}
                coffee={c}
                byline
                action={
                  c.ownerId === user?.id ? null : (
                    <button className="btn btn-sm" onClick={() => cloneCoffee(c)}>
                      Clone
                    </button>
                  )
                }
              />
            ))}
          </div>
        ) : (
          <Empty title="Nothing published yet">
            Publish one of your own coffees to get this started.
          </Empty>
        )
      ) : profiles.data == null ? (
        profiles.error ? (
          <Banner kind="bad">Couldn't load shared profiles: {profiles.error}</Banner>
        ) : (
          <Skeleton label="Loading profiles" className="card" />
        )
      ) : profiles.data.length ? (
        <div className="grid grid-2">
          {profiles.data.map((p) => (
            <div key={p.id} className="card">
              <div className="spread align-start mb-2">
                <div>
                  <Link className="item-title" to={`/profiles/${p.id}`}>
                    {p.name}
                  </Link>
                  <div className="small faint">by {p.ownerName}</div>
                </div>
                {p.userId === user?.id ? null : (
                  <button className="btn btn-sm" onClick={() => cloneProfile(p)}>
                    Clone
                  </button>
                )}
              </div>
              <ProfileCurve profile={p.profile} height={150} />
              <div className="row-wrap small mt-2">
                <span className="tag mono">{tempF(p.profile.brewTempC)}</span>
                <span className="tag mono">
                  {p.profile.doseG} → {yieldG(p.profile)} g
                </span>
                <span className="tag mono">1:{p.profile.ratio}</span>
                <span className="tag mono">{totalDurationS(p.profile)}s</span>
                <span className="tag">{p.profile.stages.length} stages</span>
              </div>
              {p.description ? <p className="small dim mb-0">{p.description}</p> : null}
            </div>
          ))}
        </div>
      ) : (
        <Empty title="No shared profiles yet" />
      )}
    </>
  );
}
