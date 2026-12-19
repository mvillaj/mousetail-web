import { useNavigate } from 'react-router-dom';
import { PackageCheck, PackageOpen, Pencil, Pin, Snowflake, Trash2 } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  LayoutGroup,
  useInstantLayoutTransition,
  useIsPresent,
} from 'motion/react';
import * as m from 'motion/react-m';
import { splitShelf, type Coffee } from '@brewlab/shared';
import { api, useApi } from '../lib/api';
import { Banner, Empty, Modal } from '../components/ui';
import { Placeholder } from '../components/Skeletons';
import CoffeeCard, { CoffeeRow, EAGER_CARDS } from '../components/CoffeeCard';
import CardMenu from '../components/CardMenu';
import CoffeeForm from '../components/CoffeeForm';
import { useCoffeesView } from '../hooks/useCoffeesView';
import { CoffeesHead, ShelfSkeleton } from './PageSkeleton';

// How a card moves when pinning shifts the shelf.
const SHELF_MOVE = { type: 'spring', stiffness: 320, damping: 30 } as const;

// After every existing pin regardless of this device's clock, so it stays on top once the server's time returns.
function pinStamp(shelf: readonly Coffee[]): string {
  const latest = Math.max(
    Date.now(),
    ...shelf.map((c) => (c.pinnedAt ? Date.parse(c.pinnedAt) + 1 : 0)),
  );
  return new Date(latest).toISOString();
}

export default function Coffees() {
  const navigate = useNavigate();
  const coffees = useApi<Coffee[]>('/coffees');
  // A leaving page is lifted while the window scrolls to the top, which reads to Motion as every card moving by the scroll.
  // Even an instant layout transition paints one frame at the old scroll, so the leaving render MUST skip layout animation.
  // Motion lifts the block once this commit's layout nodes have updated.
  const instantLayout = useInstantLayoutTransition();
  if (!useIsPresent()) instantLayout();
  const [view, setView] = useCoffeesView();
  const [editing, setEditing] = useState<Coffee | null | undefined>(undefined);
  const [pinError, setPinError] = useState<string | null>(null);
  // Said out loud by screen readers: a card moving groups isn't otherwise.
  const [said, setSaid] = useState('');

  // Older answers are ignored, so a quick pin-unpin ends where the last click left it.
  const latest = useRef(new Map<string, number>());
  // A card changing group is a new element, so focus follows the coffee.
  const pinButtons = useRef(new Map<string, HTMLButtonElement>());
  const [refocus, setRefocus] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (!refocus) return;
    pinButtons.current.get(refocus)?.focus();
    setRefocus(null);
  }, [refocus, coffees.data]);

  async function remove(c: Coffee) {
    await api(`/coffees/${c.id}`, { method: 'DELETE' });
    setPinError(null);
    setSaid('');
    void coffees.reload();
  }

  // Moves straight away, then saves; puts it back if the save fails.
  async function togglePin(c: Coffee, button: HTMLButtonElement) {
    const pin = c.pinnedAt == null;
    const turn = (latest.current.get(c.id) ?? 0) + 1;
    latest.current.set(c.id, turn);
    const current = () => latest.current.get(c.id) === turn;
    const replace = (next: Coffee) =>
      coffees.setData((list) => list?.map((x) => (x.id === next.id ? next : x)) ?? list);

    setPinError(null);
    if (document.activeElement === button) setRefocus(c.id);
    replace({ ...c, pinnedAt: pin ? pinStamp(coffees.data ?? []) : null });
    setSaid(pin ? `${c.name} pinned to the top` : `${c.name} back on the shelf`);
    try {
      const saved = await api<Coffee>(`/coffees/${c.id}/pin`, { method: pin ? 'PUT' : 'DELETE' });
      if (current()) replace(saved);
    } catch (e) {
      if (!current()) return;
      replace(c);
      const message = `Couldn't ${pin ? 'pin' : 'unpin'} ${c.name}: ${(e as Error).message}`;
      setPinError(message);
      setSaid(message);
    }
  }

  const { pinned, rest, frozen, finished } = splitShelf(coffees.data ?? []);
  const labelRest = pinned.length > 0 || frozen.length > 0 || finished.length > 0;
  const firstScreen = new Set(
    [...pinned, ...rest, ...frozen, ...finished].slice(0, EAGER_CARDS).map((c) => c.id),
  );
  // Pinning is for the shelf: a finished coffee with a sealed spare waiting is on it too.
  const shelved = new Set([...pinned, ...rest].map((c) => c.id));

  const Item = view === 'list' ? CoffeeRow : CoffeeCard;
  const groupClass = view === 'list' ? 'shelf-list' : 'grid grid-2 shelf-grid';

  const card = (c: Coffee) => (
    // Keyed by coffee so cards glide between groups rather than jump.
    <m.div key={c.id} layoutId={`shelf-${c.id}`} layout="position" transition={SHELF_MOVE}>
      <Item
        coffee={c}
        eager={firstScreen.has(c.id)}
        corner={
          <>
            {!shelved.has(c.id) ? null : (
              <button
                ref={(el) => {
                  if (el) pinButtons.current.set(c.id, el);
                  else pinButtons.current.delete(c.id);
                }}
                className="btn btn-ghost btn-icon pin-toggle"
                onClick={(e) => togglePin(c, e.currentTarget)}
                aria-label={`Pin ${c.name}`}
                aria-pressed={c.pinnedAt != null}
                title={c.pinnedAt ? 'Unpin' : 'Pin to the top'}
              >
                <Pin aria-hidden="true" />
              </button>
            )}
            <CardMenu
              label={`More for ${c.name}`}
              items={[
                { label: 'Edit', icon: Pencil, onSelect: () => setEditing(c) },
                { label: 'Delete', icon: Trash2, onSelect: () => void remove(c), danger: true },
              ]}
            />
          </>
        }
      />
    </m.div>
  );

  const groups = (
    <>
      {/* The group appears at once; a fading group would carry a ghost of the card that left. */}
      {pinned.length ? (
        <m.section
          className="shelf-group"
          aria-labelledby="shelf-pinned"
          layout="position"
          transition={SHELF_MOVE}
        >
          <h2 className="shelf-label shelf-label-pinned" id="shelf-pinned">
            <Pin aria-hidden="true" />
            Pinned
          </h2>
          <div className={groupClass}>{pinned.map(card)}</div>
        </m.section>
      ) : null}
      {rest.length ? (
        <m.section
          className="shelf-group"
          aria-labelledby={labelRest ? 'shelf-rest' : undefined}
          aria-label={labelRest ? undefined : 'Shelf'}
          layout="position"
          transition={SHELF_MOVE}
        >
          {labelRest ? (
            <h2 className="shelf-label shelf-label-rest" id="shelf-rest">
              <PackageOpen aria-hidden="true" />
              On the shelf
            </h2>
          ) : null}
          <div className={groupClass}>{rest.map(card)}</div>
        </m.section>
      ) : null}
      {frozen.length ? (
        <m.section
          className="shelf-group shelf-frozen"
          aria-labelledby="shelf-frozen"
          layout="position"
          transition={SHELF_MOVE}
        >
          <h2 className="shelf-label shelf-label-frozen" id="shelf-frozen">
            <Snowflake aria-hidden="true" />
            In the freezer
          </h2>
          <div className={groupClass}>{frozen.map(card)}</div>
        </m.section>
      ) : null}
      {finished.length ? (
        <m.section
          className="shelf-group shelf-finished"
          aria-labelledby="shelf-finished"
          layout="position"
          transition={SHELF_MOVE}
        >
          <h2 className="shelf-label shelf-label-finished" id="shelf-finished">
            <PackageCheck aria-hidden="true" />
            Finished
          </h2>
          <div className={groupClass}>{finished.map(card)}</div>
        </m.section>
      ) : null}
    </>
  );

  return (
    <>
      <CoffeesHead
        view={view}
        onView={(next) => {
          // The new layout appears at once, rather than every coffee gliding to its new place.
          instantLayout();
          setView(next);
        }}
        onAdd={() => setEditing(null)}
      />

      {pinError ? <Banner kind="bad">{pinError}</Banner> : null}
      <p className="sr-only" role="status">
        {said}
      </p>

      {coffees.data == null ? (
        coffees.error ? (
          <Banner kind="bad">Couldn't load your coffees: {coffees.error}</Banner>
        ) : (
          <Placeholder label="Loading coffees">
            <ShelfSkeleton view={view} />
          </Placeholder>
        )
      ) : coffees.data.length ? (
        <LayoutGroup>
          {/* The list is one ruled sheet; the cards stand on the page by themselves. */}
          {view === 'list' ? <div className="shelf-sheet">{groups}</div> : groups}
        </LayoutGroup>
      ) : (
        <Empty title="Nothing on the shelf">
          Add the bag you are drinking now — everything else hangs off it.
        </Empty>
      )}

      <AnimatePresence>
        {editing !== undefined ? (
          <Modal
            key="editing"
            title={editing ? 'Edit coffee' : 'Add coffee'}
            onClose={() => setEditing(undefined)}
            wide
          >
            <CoffeeForm
              existing={editing}
              onSaved={(saved) => {
                const wasNew = !editing;
                setEditing(undefined);
                setPinError(null);
                setSaid('');
                void coffees.reload();
                // Straight to the new coffee, where the profile suggestion is.
                if (wasNew) navigate(`/coffees/${saved.id}`);
              }}
            />
          </Modal>
        ) : null}
      </AnimatePresence>
    </>
  );
}
