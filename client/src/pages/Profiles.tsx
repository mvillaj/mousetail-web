import { useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Check, CloudOff, Globe, RefreshCw, Trash2, type LucideIcon } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import {
  STOCK_PROFILES,
  formatRatio,
  totalDurationS,
  uniqueProfileName,
  yieldG,
  type BrewProfileRecord,
  type Coffee,
} from '@brewlab/shared';
import { api, useApi } from '../lib/api';
import { useAi } from '../lib/ai';
import { useSuggestProfile } from '../hooks/useSuggestProfile';
import { Banner, Empty, Modal, Skeleton, Working } from '../components/ui';
import { useElapsed } from '../hooks/useElapsed';
import { useWidth } from '../hooks/useWidth';
import CardMenu from '../components/CardMenu';
import { ProfileCurve, curveBarFraction, timeTicks } from '../components/charts';
import { roundF, tempF } from '../lib/format';

const SOURCE: Record<BrewProfileRecord['origin'], string> = {
  local: 'Custom profile',
  // 'custom' is the user's folder on Fellow, which a push also lands in, so it can't claim an import.
  custom: 'Custom profile',
  factory: 'Fellow original',
  drop: 'Fellow Drop',
};

const SYNC: Record<BrewProfileRecord['syncState'], { label: string; icon: LucideIcon }> = {
  local: { label: 'Not sent to Fellow', icon: CloudOff },
  pushed: { label: 'On machine', icon: Check },
  stale: { label: 'Edited since sending', icon: RefreshCw },
};

// The chart's drawn height against its 720 width; the axis labels are placed against it too.
// A narrow card (a phone, or three to a row) takes the taller shape so the curve stays readable.
const CURVE_H = 245;
const NARROW_CURVE_H = 340;
const NARROW_PLOT_PX = 400;

export default function Profiles() {
  const profiles = useApi<BrewProfileRecord[]>('/profiles');
  const navigate = useNavigate();
  const [picking, setPicking] = useState(false);
  // Only fetched once the picker opens: most visits here never start a profile.
  const coffees = useApi<Coffee[]>(picking ? '/coffees' : null);
  const ai = useAi();
  const { suggest, suggesting, error: suggestError } = useSuggestProfile();
  const designingFor = useElapsed(suggesting != null);

  const [stockError, setStockError] = useState<string | null>(null);
  // Every card in the grid is as wide as the first, so one measurement sets the shape for all.
  const [plotRef, plotWidth] = useWidth();
  const curveH = plotWidth != null && plotWidth < NARROW_PLOT_PX ? NARROW_CURVE_H : CURVE_H;

  // One time axis for every card, so curves compare by length too. It ends on a tick.
  const longest = Math.max(1, ...(profiles.data ?? []).map((p) => totalDurationS(p.profile)));
  const step = timeTicks(longest)[1] ?? longest;
  const span = Math.ceil(longest / step) * step;

  async function createFromStock(name: string) {
    const stock = STOCK_PROFILES.find((p) => p.name === name)!;
    // A second start from the same stock profile takes the next free name, as a copy would.
    const free = uniqueProfileName(
      stock.name,
      (profiles.data ?? []).map((p) => p.name),
    );
    setStockError(null);
    try {
      const created = await api<BrewProfileRecord>('/profiles', {
        method: 'POST',
        body: {
          name: free,
          description: stock.description,
          isPublic: false,
          profile: { ...stock, id: 'pending', name: free },
        },
      });
      navigate(`/profiles/${created.id}`);
    } catch (err) {
      setStockError((err as Error).message);
    }
  }

  async function remove(p: BrewProfileRecord) {
    // Deleting here never touches the Fellow account, so a sent profile stays on the machine.
    const machine = p.syncState === 'local' ? '' : ' The copy on your machine stays.';
    if (!window.confirm(`Delete “${p.name}”? This cannot be undone.${machine}`)) return;
    await api(`/profiles/${p.id}`, { method: 'DELETE' });
    void profiles.reload();
  }

  return (
    <>
      <div className="page-head spread">
        <div>
          <h1>Brew profiles</h1>
          <p>Create and manage extraction profiles for your Fellow ES1.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setPicking(true)}>
          New profile
        </button>
      </div>

      {profiles.data == null ? (
        profiles.error ? (
          <Banner kind="bad">Couldn't load your profiles: {profiles.error}</Banner>
        ) : (
          <Skeleton label="Loading profiles" className="card" />
        )
      ) : profiles.data.length ? (
        <div className="grid profile-recipes">
          {profiles.data.map((p, i) => {
            const { label: syncLabel, icon: SyncMark } = SYNC[p.syncState];
            return (
              <article key={p.id} className="profile-recipe">
                <div className="profile-recipe-head">
                  <h2 className="profile-recipe-name">
                    <Link to={`/profiles/${p.id}`}>{p.name}</Link>
                  </h2>
                  <CardMenu
                    label={`More for ${p.name}`}
                    items={[
                      {
                        label: 'Delete',
                        icon: Trash2,
                        onSelect: () => void remove(p),
                        danger: true,
                      },
                    ]}
                  />
                </div>
                <p className="profile-recipe-source">{SOURCE[p.origin]}</p>

                <div className="profile-recipe-plot" ref={i === 0 ? plotRef : undefined}>
                  <div className="profile-recipe-axis" aria-hidden="true">
                    {[3, 6, 9].map((bar) => (
                      <span key={bar} style={{ top: `${curveBarFraction(bar, curveH) * 100}%` }}>
                        {bar}
                      </span>
                    ))}
                    <span
                      className="profile-recipe-unit"
                      style={{ top: `${curveBarFraction(0, curveH) * 100}%` }}
                    >
                      bar
                      {p.profile.stages[0]?.kind === 'preinfusion' ? <em>ml/s</em> : null}
                    </span>
                  </div>
                  <div>
                    <ProfileCurve profile={p.profile} height={curveH} spanS={span} bare />
                    <div className="profile-recipe-ticks" aria-hidden="true">
                      {timeTicks(span).map((t) => (
                        <span
                          key={t}
                          style={{ left: `${(t / span) * 100}%` }}
                          data-edge={t === 0 ? 'start' : t === span ? 'end' : undefined}
                        >
                          {t}s
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="profile-recipe-readout">
                  <dl>
                    <div>
                      <dt>Temperature</dt>
                      <dd>
                        {roundF(p.profile.brewTempC)}
                        <span className="unit">°F</span>
                      </dd>
                    </div>
                    <div>
                      <dt>Dose → yield</dt>
                      <dd>
                        {p.profile.doseG}
                        <span className="profile-recipe-arrow">→</span>
                        {yieldG(p.profile)}
                        <span className="unit">g</span>
                      </dd>
                    </div>
                    <div>
                      <dt>Duration</dt>
                      <dd>
                        {totalDurationS(p.profile)}
                        <span className="unit">s</span>
                      </dd>
                    </div>
                    <div>
                      <dt>Ratio</dt>
                      <dd>{formatRatio(p.profile.ratio)}</dd>
                    </div>
                  </dl>
                </div>

                {p.description ? <p className="profile-recipe-note">{p.description}</p> : null}

                <div className="profile-recipe-foot">
                  <span className="profile-recipe-sync" data-state={p.syncState}>
                    <SyncMark aria-hidden="true" />
                    {syncLabel}
                  </span>
                  {p.isPublic ? (
                    <span className="profile-recipe-shared">
                      <Globe aria-hidden="true" />
                      Shared
                    </span>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <Empty title="No profiles yet">
          Start from one of Fellow's factory profiles, or have one designed for a coffee you've
          added.
        </Empty>
      )}

      <AnimatePresence>
        {picking ? (
          <Modal key="picking" title="Start from" onClose={() => setPicking(false)} wide>
            <h3 className="mb-2">Designed for a coffee</h3>
            {!ai.enabled ? (
              <p className="small faint mt-1 mb-4">{ai.reason}</p>
            ) : coffees.data && !coffees.data.length ? (
              <p className="small dim mt-1 mb-4">
                <Link className="link" to="/coffees">
                  Add a coffee
                </Link>{' '}
                and a profile can be designed around its origin, process and roast.
              </p>
            ) : coffees.data ? (
              <>
                {suggestError ? (
                  <div className="mb-2">
                    <Banner kind="bad">{suggestError}</Banner>
                  </div>
                ) : null}
                <div className="grid grid-2 mb-5">
                  {coffees.data.map((c) => (
                    <button
                      key={c.id}
                      className="list-item"
                      onClick={() => suggest(c.id)}
                      disabled={suggesting != null}
                      aria-busy={suggesting === c.id}
                    >
                      <div className="spread">
                        <span className="item-title">{c.name}</span>
                        {suggesting === c.id ? (
                          <Working label="Designing" seconds={designingFor} />
                        ) : null}
                      </div>
                      <div className="small dim mt-1">{c.roaster}</div>
                      <div className="row-wrap small mt-2">
                        {c.roastLevel ? <span className="tag">{c.roastLevel}</span> : null}
                        {c.process ? <span className="tag cool">{c.process}</span> : null}
                        {c.origin ? <span className="tag">{c.origin}</span> : null}
                      </div>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p className="small faint mt-1 mb-4">Loading your coffees…</p>
            )}

            <h3 className="mb-2">Blank or factory</h3>
            {stockError ? (
              <div className="mb-2">
                <Banner kind="bad">{stockError}</Banner>
              </div>
            ) : null}
            <div className="grid grid-2">
              <button className="list-item" onClick={() => navigate('/profiles/new')}>
                <div className="item-title">Blank profile</div>
                <div className="small dim">
                  Pre-infusion, infusion, ramp down — then change everything.
                </div>
              </button>
              {STOCK_PROFILES.map((s) => (
                <button key={s.name} className="list-item" onClick={() => createFromStock(s.name)}>
                  <div className="spread">
                    <span className="item-title">{s.name}</span>
                    <span className="tag mono">{tempF(s.brewTempC)}</span>
                  </div>
                  <div className="small dim mt-1">{s.description}</div>
                  <div className="row-wrap small mt-2">
                    <span className="tag mono">1:{s.ratio}</span>
                    <span className="tag mono">{totalDurationS(s)}s</span>
                    <span className="tag">{s.stages.length} stages</span>
                  </div>
                </button>
              ))}
            </div>
          </Modal>
        ) : null}
      </AnimatePresence>
    </>
  );
}
