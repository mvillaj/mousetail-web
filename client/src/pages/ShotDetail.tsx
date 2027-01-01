import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import { ArrowLeft, Milk, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { earlierShots, formatTemp, suggestNextShot, type Shot } from '@brewlab/shared';
import { api, useApi } from '../lib/api';
import { baristaLine } from '../lib/coach';
import { fmt, pourCaption, ratio } from '../lib/format';
import { useTempUnit } from '../hooks/useTempUnit';
import { Banner, Confidence, Modal, Stars } from '../components/ui';
import CardMenu from '../components/CardMenu';
import { useToast } from '../components/Toast';
import ShotGlass, { tasteLabel } from '../components/ShotGlass';
import PourSheet from '../components/PourSheet';
import FadeInPhoto from '../components/FadeInPhoto';
import ExtractionCard from '../components/ExtractionCard';
import { HeldPlace, Placeholder, ShotCoachSkeleton } from '../components/Skeletons';
import { prefetchShotLog, shotLogFrom, shotRequest } from './shotRequests';
import { coffeeRequests } from './coffeeRequests';
import { ShotDetailSkeleton, ShotHeadSkeleton } from './PageSkeleton';

// How long a deleted shot's page waits for the log it opens next.
const LOG_WAIT_MS = 1000;

const tastedOf = new Intl.ListFormat('en', { type: 'conjunction' });

function pulledAt(iso: string) {
  return new Date(iso).toLocaleString([], {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

// Back to the log as it was left, filter and all, when the shot was opened from it.
function useShotLog() {
  return shotLogFrom(useLocation().state) ?? '/shots';
}

function BackLink() {
  return (
    <Link className="back small dim" to={useShotLog()}>
      <ArrowLeft aria-hidden="true" />
      Shot log
    </Link>
  );
}

export default function ShotDetail() {
  const { id = '' } = useParams();
  const shot = useApi<Shot>(shotRequest(id));
  // The coffee's other shots, so the coach reads this one as the dashboard and coffee page do.
  const coffeeId = shot.data?.coffeeId;
  const coffeeShots = useApi<Shot[]>(coffeeId ? coffeeRequests(coffeeId).shots : null);

  if (shot.error) {
    return (
      <header className="page-head">
        <BackLink />
        <h1>Shot not found</h1>
        <p>It may have been deleted. {shot.error}</p>
      </header>
    );
  }
  if (!shot.data) {
    return (
      <>
        <header className="page-head bag-head shot-head">
          <BackLink />
          <HeldPlace>
            <ShotHeadSkeleton />
          </HeldPlace>
        </header>
        <Placeholder label="Loading shot">
          <ShotDetailSkeleton />
        </Placeholder>
      </>
    );
  }
  return (
    <ShotSheet
      shot={shot.data}
      earlier={
        // Null until the coffee's shots land, so the coach never shows a line it would then change.
        coffeeId && !coffeeShots.data && !coffeeShots.error
          ? null
          : earlierShots(shot.data, coffeeShots.data ?? [])
      }
      onChange={shot.setData}
    />
  );
}

function ShotSheet({
  shot: s,
  earlier,
  onChange,
}: {
  shot: Shot;
  earlier: readonly Shot[] | null;
  onChange: (shot: Shot) => void;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const shotLog = useShotLog();
  // The sheet's title, set when it opens: it MUST NOT change while a save is under way.
  const [pourTitle, setPourTitle] = useState<string | null>(null);
  const [pourSaving, setPourSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const tempUnit = useTempUnit();
  const advice = earlier ? suggestNextShot(s, earlier) : null;

  async function remove() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await api(`/shots/${encodeURIComponent(s.id)}`, { method: 'DELETE' });
      // Behind Deleting…, so the log opens with its rows. The shot is gone by now, so a slow log MUST NOT
      // hold the dialog open.
      await Promise.race([
        prefetchShotLog(shotLog),
        new Promise((resolve) => setTimeout(resolve, LOG_WAIT_MS)),
      ]);
      toast({ kind: 'success', title: 'Shot deleted' });
      navigate(shotLog, { replace: true });
    } catch (err) {
      setDeleteError((err as Error).message);
      setDeleting(false);
    }
  }

  // Only what was written down; an empty cell says nothing a reader needs.
  const recipe = [
    { label: 'Profile', value: s.profileName },
    {
      label: 'Temperature',
      value: s.brewTempC != null ? formatTemp(s.brewTempC, tempUnit) : null,
    },
    { label: 'Pre-infusion', value: s.preInfusionS != null ? `${fmt(s.preInfusionS)} s` : null },
    { label: 'Grinder', value: s.grinderName },
    { label: 'Machine', value: s.machineName },
    { label: 'Basket', value: s.basket },
  ].filter((row) => row.value);

  const caption = pourCaption(s);
  const poured = Boolean(caption || s.photoUrl);
  const openPour = () => setPourTitle(poured ? 'Edit the pour' : 'Add your pour');

  return (
    <>
      <header className="page-head bag-head shot-head">
        <BackLink />
        <div className="bag-head-row">
          <div>
            <h1>{s.coffeeName ?? 'Shot'}</h1>
            <p>Pulled {pulledAt(s.brewedAt)}</p>
          </div>
          <div className="bag-head-actions shot-head-actions">
            <Link
              className="btn btn-primary shot-log-another"
              to={`/log?from=${s.id}`}
              state={{ back: shotLog }}
            >
              <RotateCcw aria-hidden="true" />
              Log another like this
            </Link>
            <CardMenu
              label="More for this shot"
              items={[
                {
                  label: 'Edit shot',
                  icon: Pencil,
                  to: `/shots/${s.id}/edit`,
                  state: { fromShot: true, back: shotLog },
                },
                {
                  label: poured ? 'Edit the pour' : 'Add your pour',
                  icon: Milk,
                  onSelect: () => openPour(),
                },
                {
                  label: 'Delete shot',
                  icon: Trash2,
                  onSelect: () => setConfirming(true),
                  danger: true,
                },
              ]}
            />
          </div>
        </div>
      </header>

      <div className="shot-page">
        <section className="card shot-sheet" aria-label="The shot">
          <div className="shot-cupstand">
            {s.photoUrl ? (
              <button
                type="button"
                className="shot-cupstand-pour"
                onClick={() => openPour()}
                // A title, not aria-label: the photo's alt names the button and says what's in the cup.
                title="Edit the pour"
              >
                <FadeInPhoto
                  className="pour-photo"
                  src={s.photoUrl}
                  alt={caption ? `The cup: ${caption.toLowerCase()}` : 'The cup'}
                  fetchPriority="high"
                />
              </button>
            ) : (
              <ShotGlass
                yieldG={s.yieldG}
                taste={s.tasteBalance}
                width={132}
                saucer
                className="shot-cupstand-cup"
                label={`${fmt(s.yieldG)} g out, ${tasteLabel(s.tasteBalance).toLowerCase()}`}
              />
            )}
            <div className="shot-cupstand-verdict">
              <p className="shot-taste">{tasteLabel(s.tasteBalance)}</p>
              {s.rating != null ? (
                <Stars value={s.rating} />
              ) : (
                <span className="small faint">Not rated</span>
              )}
              {/* Always one line here, caption or button, so adding a pour moves nothing. */}
              {caption ? (
                <p className="shot-pour-caption">{caption}</p>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm shot-pour-add"
                  onClick={() => openPour()}
                >
                  <Milk aria-hidden="true" />
                  {s.photoUrl ? 'Add the drink' : 'Add your pour'}
                </button>
              )}
            </div>
          </div>

          <div className="shot-body">
            <dl className="shot-readout">
              <div>
                <dt>Shot time</dt>
                <dd>
                  {fmt(s.shotTimeS)}
                  <span className="shot-unit">s</span>
                </dd>
              </div>
              <div>
                <dt>In → out</dt>
                <dd>
                  {fmt(s.doseG)} → {fmt(s.yieldG)}
                  <span className="shot-unit">g</span>
                </dd>
              </div>
              <div>
                <dt>Ratio</dt>
                <dd>{ratio(s.doseG, s.yieldG)}</dd>
              </div>
              <div>
                <dt>Grind</dt>
                <dd>
                  {s.grindSetting ?? '—'}
                  {s.grindMicrons != null ? (
                    <span className="shot-unit">{s.grindMicrons} µm</span>
                  ) : null}
                </dd>
              </div>
            </dl>

            {s.flavourNotes.length ? (
              <p className="shot-tasted">Tasted of {tastedOf.format(s.flavourNotes)}.</p>
            ) : null}
            {s.notes ? <p className="shot-notes">{s.notes}</p> : null}

            {recipe.length ? (
              <dl className="spec-label shot-recipe" aria-label="Recipe">
                {recipe.map((row) => (
                  <div key={row.label}>
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </div>
        </section>

        <section className="shot-coach" aria-label="What the coach said" aria-busy={!advice}>
          {advice ? (
            <>
              <p>
                After this shot the coach said{' '}
                <strong>
                  {baristaLine(advice, { grindKnown: s.grindSetting != null }).toLowerCase()}
                </strong>
                .
              </p>
              <p className="shot-coach-reason">{advice.reason}</p>
              <Confidence level={advice.confidence} />
            </>
          ) : (
            <Placeholder label="Loading what the coach said" immediate wholePage={false}>
              <ShotCoachSkeleton />
            </Placeholder>
          )}
        </section>

        {s.curve ? <ExtractionCard curve={s.curve} shotTimeS={s.shotTimeS} /> : null}
      </div>

      <AnimatePresence>
        {pourTitle ? (
          <Modal
            key="pour"
            title={pourTitle}
            dismissible={!pourSaving}
            onClose={() => setPourTitle(null)}
          >
            <PourSheet
              shot={s}
              onSaved={onChange}
              onSavingChange={(saving) => {
                setPourSaving(saving);
                // Not in onDone: a save that failed part-way has forgotten the log's answers too.
                if (!saving) void prefetchShotLog(shotLog);
              }}
              onDone={() => setPourTitle(null)}
            />
          </Modal>
        ) : null}
        {confirming ? (
          <Modal
            key="delete"
            title="Delete this shot?"
            narrow
            onClose={() => (deleting ? undefined : setConfirming(false))}
          >
            <div className="stack">
              <p className="dim m-0">
                It leaves the shot log and the coach stops counting it. This can't be undone.
              </p>
              {deleteError ? (
                <Banner kind="bad">Couldn't delete the shot: {deleteError}</Banner>
              ) : null}
              <div className="row">
                <button className="btn btn-danger" onClick={remove} disabled={deleting}>
                  {deleting ? 'Deleting…' : 'Delete shot'}
                </button>
                <button
                  className="btn btn-ghost"
                  onClick={() => setConfirming(false)}
                  disabled={deleting}
                >
                  Keep it
                </button>
              </div>
            </div>
          </Modal>
        ) : null}
      </AnimatePresence>
    </>
  );
}
