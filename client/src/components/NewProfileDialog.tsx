import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Search,
  Sparkles,
  StickyNotePlus,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import {
  STOCK_PROFILES,
  formatTemp,
  totalDurationS,
  uniqueProfileName,
  type BrewProfileRecord,
  type Coffee,
} from '@brewlab/shared';
import { api, useApi } from '../lib/api';
import { useAi } from '../lib/ai';
import { useSuggestProfile } from '../hooks/useSuggestProfile';
import { useTempUnit } from '../hooks/useTempUnit';
import { Banner, BusyButton, Modal } from './ui';
import { RoundCheck } from './Checkbox';
import { FellowMark } from './NavIcons';
import { ProfileShape } from './charts';
import CoffeePhoto from './CoffeePhoto';
import { CoffeeOptionSkeleton, Placeholder } from './Skeletons';

type View = 'menu' | 'fellow' | 'coffee';

function coffeeMeta(c: Coffee) {
  return [c.roastLevel?.replace(/-/g, ' '), c.process, c.origin].filter(Boolean).join(' · ');
}

function matches(c: Coffee, query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [c.name, c.roaster, c.origin, c.process, c.roastLevel?.replace(/-/g, ' ')].some((part) =>
    part?.toLowerCase().includes(needle),
  );
}

// Both secondary views live here, so Back returns to the menu with the chosen coffee still chosen.
export default function NewProfileDialog({
  existingNames,
  onClose,
}: {
  existingNames: string[];
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const ai = useAi();
  const tempUnit = useTempUnit();
  const [view, setView] = useState<View>('menu');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [stockError, setStockError] = useState<string | null>(null);
  // Only fetched once the coffee view opens: most visits here never use it.
  const coffees = useApi<Coffee[]>(view === 'coffee' ? '/coffees' : null);
  const { suggest, suggesting, error: suggestError } = useSuggestProfile();

  const heading = useRef<HTMLHeadingElement>(null);
  const fellowTrigger = useRef<HTMLButtonElement>(null);
  const coffeeTrigger = useRef<HTMLButtonElement>(null);
  const origin = useRef<View>('menu');
  const mounted = useRef(false);

  // Focus follows the view: its heading on the way in, the row that opened it on the way back.
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    if (view === 'menu') {
      (origin.current === 'fellow' ? fellowTrigger : coffeeTrigger).current?.focus();
    } else {
      heading.current?.focus();
    }
  }, [view]);

  function open(next: View) {
    origin.current = next;
    setView(next);
  }

  async function createFromStock(name: string) {
    const stock = STOCK_PROFILES.find((p) => p.name === name)!;
    // A second start from the same stock profile takes the next free name, as a copy would.
    const free = uniqueProfileName(stock.name, existingNames);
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

  const all = coffees.data ?? [];
  const visible = all.filter((c) => matches(c, query));
  // Only a coffee on screen counts, so a search can't leave Generate pointing at a hidden one.
  const selected = visible.find((c) => c.id === selectedId) ?? null;
  // One stop in the tab order: the chosen row, else the first.
  const tabStop = (selected ?? visible[0])?.id;

  function onListKey(e: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step || suggesting != null || !visible.length) return;
    e.preventDefault();
    const at = visible.findIndex((c) => c.id === document.activeElement?.getAttribute('data-id'));
    const next = visible[(Math.max(at, 0) + step + visible.length) % visible.length];
    setSelectedId(next.id);
    e.currentTarget.querySelector<HTMLElement>(`[data-id="${next.id}"]`)?.focus();
  }

  const back = (
    <button
      type="button"
      className="btn btn-ghost btn-sm np-back"
      onClick={() => setView('menu')}
      disabled={suggesting != null}
    >
      <ArrowLeft aria-hidden="true" />
      Back
    </button>
  );

  return (
    // Closing drops the draft while its cost still counts, so a stray click can't while one is designing.
    <Modal title="New brew profile" onClose={onClose} dismissible={suggesting == null}>
      {view === 'menu' ? (
        <div className="np-menu">
          <button type="button" className="np-scratch" onClick={() => navigate('/profiles/new')}>
            <StickyNotePlus className="np-lead" aria-hidden="true" />
            <span className="np-text">
              <span className="np-title">Start from scratch</span>
              <span className="np-desc">Build your own extraction profile.</span>
            </span>
            <ArrowRight className="np-arrow" aria-hidden="true" />
          </button>

          <button
            type="button"
            ref={fellowTrigger}
            className="np-row"
            onClick={() => open('fellow')}
          >
            <FellowMark animate={false} className="np-lead" />
            <span className="np-text">
              <span className="np-title">Use a Fellow profile</span>
              <span className="np-desc">Customize an existing factory profile.</span>
            </span>
            <ChevronRight aria-hidden="true" />
          </button>

          <section className="np-ai" aria-labelledby="np-ai-title">
            <p className="note-eyebrow np-eyebrow">
              <Sparkles aria-hidden="true" />
              AI-assisted
            </p>
            <h3 id="np-ai-title">Design for a coffee</h3>
            <p className="np-desc">
              Generate an editable brew profile based on your coffee&apos;s characteristics.
            </p>
            {ai.enabled ? null : <p className="small faint mt-2">{ai.reason}</p>}
            <button
              type="button"
              ref={coffeeTrigger}
              className="np-link"
              onClick={() => open('coffee')}
              disabled={!ai.enabled}
            >
              Choose a coffee
              <ArrowRight className="np-arrow" aria-hidden="true" />
            </button>
          </section>
        </div>
      ) : null}

      {view === 'fellow' ? (
        <div className="np-view">
          {back}
          <h3 ref={heading} tabIndex={-1} className="np-heading">
            Use a Fellow profile
          </h3>
          {stockError ? (
            <div className="mb-2">
              <Banner kind="bad">{stockError}</Banner>
            </div>
          ) : null}
          <ul className="np-stock">
            {STOCK_PROFILES.map((s) => (
              <li key={s.name}>
                <button type="button" onClick={() => createFromStock(s.name)}>
                  <span className="np-stock-text">
                    <span className="np-title">{s.name}</span>
                    <span className="np-desc">{s.description}</span>
                    <span className="np-figures">
                      1:{s.ratio} · {totalDurationS(s)}s · {formatTemp(s.brewTempC, tempUnit)}
                    </span>
                  </span>
                  <ProfileShape profile={{ ...s, id: 'stock' }} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {view === 'coffee' ? (
        <div className="np-view">
          {back}
          <h3 ref={heading} tabIndex={-1} className="np-heading">
            Design for a coffee
          </h3>
          <p className="np-desc">
            Choose a coffee from your library. AI will suggest a pressure curve, temperature, ratio,
            and timing that you can refine before saving.
          </p>

          {coffees.data == null && coffees.error ? (
            <div className="mt-3">
              <Banner kind="bad">Couldn&apos;t load your coffees: {coffees.error}</Banner>
            </div>
          ) : coffees.data?.length === 0 ? (
            <p className="small dim mt-3">
              <Link className="link" to="/coffees">
                Add a coffee
              </Link>{' '}
              and a profile can be designed around its origin, process and roast.
            </p>
          ) : (
            <>
              <div className="np-search">
                <Search aria-hidden="true" />
                <input
                  type="search"
                  placeholder="Search coffees"
                  aria-label="Search coffees"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  // An empty or failed load removes it, which would drop its focus out of the dialog.
                  disabled={coffees.data == null || suggesting != null}
                />
              </div>
              {coffees.data == null ? (
                // At once, not after the usual delay: the dialog would grow when the rows appeared.
                <Placeholder label="Loading your coffees" immediate wholePage={false}>
                  <div className="np-coffees">
                    {Array.from({ length: 4 }, (_, i) => (
                      <CoffeeOptionSkeleton key={i} index={i} />
                    ))}
                  </div>
                </Placeholder>
              ) : visible.length ? (
                <div
                  className="np-coffees"
                  role="radiogroup"
                  aria-label="Coffees"
                  onKeyDown={onListKey}
                >
                  {visible.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      role="radio"
                      aria-checked={c.id === selectedId}
                      data-id={c.id}
                      tabIndex={c.id === tabStop ? 0 : -1}
                      onClick={() => setSelectedId(c.id)}
                      disabled={suggesting != null}
                    >
                      <span className="np-thumb">
                        <CoffeePhoto
                          src={c.photoUrl}
                          roaster={c.roaster}
                          roastLevel={c.roastLevel}
                        />
                      </span>
                      <span className="np-coffee-text">
                        <span className="np-title">{c.name}</span>
                        <span className="np-desc">{c.roaster}</span>
                        {coffeeMeta(c) ? <span className="np-meta">{coffeeMeta(c)}</span> : null}
                      </span>
                      <RoundCheck checked={c.id === selectedId} />
                    </button>
                  ))}
                </div>
              ) : (
                <p className="small dim mt-3">No coffee matches &ldquo;{query.trim()}&rdquo;.</p>
              )}

              {suggestError ? (
                <div className="mt-3">
                  <Banner kind="bad">{suggestError}</Banner>
                </div>
              ) : null}

              <p className="np-disclosure">
                The selected coffee&apos;s details are sent to Anthropic to generate the draft.
                Nothing is saved automatically or sent to Fellow.
              </p>
              <div className="np-foot">
                <BusyButton
                  label="Generate profile"
                  busyLabel="Designing…"
                  busy={suggesting != null}
                  disabled={!selected}
                  onClick={() => selected && suggest(selected.id)}
                />
              </div>
            </>
          )}
        </div>
      ) : null}
    </Modal>
  );
}
