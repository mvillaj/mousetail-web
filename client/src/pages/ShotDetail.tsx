import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import { ArrowLeft, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { suggestNextShot, type Shot } from '@brewlab/shared';
import { api, useApi } from '../lib/api';
import { baristaLine } from '../lib/coach';
import { fmt, tempF } from '../lib/format';
import { Banner, Confidence, Modal, Stars } from '../components/ui';
import CardMenu from '../components/CardMenu';
import { useToast } from '../components/Toast';
import ShotGlass, { tasteLabel } from '../components/ShotGlass';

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

function BackLink() {
  return (
    <Link className="back small dim" to="/shots">
      <ArrowLeft aria-hidden="true" />
      Shot log
    </Link>
  );
}

export default function ShotDetail() {
  const { id = '' } = useParams();
  const shot = useApi<Shot>(`/shots/${encodeURIComponent(id)}`);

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
        <header className="page-head">
          <BackLink />
        </header>
        <p className="faint">Loading…</p>
      </>
    );
  }
  return <ShotSheet shot={shot.data} />;
}

function ShotSheet({ shot: s }: { shot: Shot }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const advice = suggestNextShot(s);

  async function remove() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await api(`/shots/${encodeURIComponent(s.id)}`, { method: 'DELETE' });
      toast({ kind: 'success', title: 'Shot deleted' });
      navigate('/shots', { replace: true });
    } catch (err) {
      setDeleteError((err as Error).message);
      setDeleting(false);
    }
  }

  // Only what was written down; an empty cell says nothing a reader needs.
  const recipe = [
    { label: 'Profile', value: s.profileName },
    { label: 'Temperature', value: s.brewTempC != null ? tempF(s.brewTempC) : null },
    { label: 'Pre-infusion', value: s.preInfusionS != null ? `${fmt(s.preInfusionS)} s` : null },
    { label: 'Grinder', value: s.grinderName },
    { label: 'Machine', value: s.machineName },
    { label: 'Basket', value: s.basket },
  ].filter((row) => row.value);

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
              state={{ back: '/shots' }}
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
                  state: { fromShot: true },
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
            <ShotGlass
              yieldG={s.yieldG}
              taste={s.tasteBalance}
              width={132}
              saucer
              className="shot-cupstand-cup"
              label={`${fmt(s.yieldG)} g out, ${tasteLabel(s.tasteBalance).toLowerCase()}`}
            />
            <div className="shot-cupstand-verdict">
              <p className="shot-taste">{tasteLabel(s.tasteBalance)}</p>
              {s.rating != null ? (
                <Stars value={s.rating} />
              ) : (
                <span className="small faint">Not rated</span>
              )}
            </div>
          </div>

          <div className="shot-body">
            <dl className="shot-readout">
              <div>
                <dt>Time</dt>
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
                <dd>1:{(s.yieldG / s.doseG).toFixed(1)}</dd>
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

        <section className="shot-coach" aria-label="What the coach said">
          <p>
            After this shot the coach said <strong>{baristaLine(advice).toLowerCase()}</strong>.
          </p>
          <p className="shot-coach-reason">{advice.reason}</p>
          <Confidence level={advice.confidence} />
        </section>
      </div>

      <AnimatePresence>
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
