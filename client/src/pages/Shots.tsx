import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import { ImageIcon, RotateCcw } from 'lucide-react';
import ShotGlass from '../components/ShotGlass';
import FadeInPhoto from '../components/FadeInPhoto';
import type { Coffee, Shot } from '@brewlab/shared';
import { useApi } from '../lib/api';
import { usePrefetchOnIntent } from '../hooks/usePrefetchOnIntent';
import { DASHBOARD } from './dashboardRequests';
import { prefetchShot } from './shotRequests';
import { Banner, Empty, Modal, Skeleton, Stars } from '../components/ui';
import { fmt, pourCaption, relativeDate } from '../lib/format';

export default function Shots() {
  const [coffeeFilter, setCoffeeFilter] = useState('');
  // Unfiltered, it asks for exactly what the dashboard does, so a visit from there draws at once.
  const shots = useApi<Shot[]>(coffeeFilter ? `/shots?coffeeId=${coffeeFilter}` : DASHBOARD.shots);
  const coffees = useApi<Coffee[]>('/coffees');
  const navigate = useNavigate();
  const prefetchOnIntent = usePrefetchOnIntent();
  const [viewing, setViewing] = useState<Shot | null>(null);
  const anyPhoto = shots.data?.some((s) => s.photoUrl) ?? false;

  return (
    <>
      <div className="page-head spread">
        <div>
          <h1>Shot log</h1>
          <p>
            Every pull, with the setting that produced it. Open one to see it whole or correct it.
          </p>
        </div>
        <Link className="btn btn-primary" to="/log" state={{ back: '/shots' }}>
          Log a shot
        </Link>
      </div>

      <div className="row mb-4">
        <select
          className="max-w-md"
          value={coffeeFilter}
          onChange={(e) => setCoffeeFilter(e.target.value)}
        >
          <option value="">All coffees</option>
          {(coffees.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · {c.roaster}
            </option>
          ))}
        </select>
        {shots.data ? <span className="small faint">{shots.data.length} shots</span> : null}
      </div>

      <div className="card">
        {shots.data == null ? (
          shots.error ? (
            <Banner kind="bad">Couldn't load your shots: {shots.error}</Banner>
          ) : (
            <Skeleton label="Loading shots" lines={6} />
          )
        ) : shots.data.length ? (
          <table className="table">
            <thead>
              <tr>
                <th aria-label="Glass" />
                <th>When</th>
                <th>Coffee</th>
                <th>Grinder</th>
                <th className="num">Grind</th>
                <th className="num">Dose → Yield</th>
                <th className="num">Ratio</th>
                <th className="num">Time</th>
                <th>Rating</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shots.data.map((s) => (
                <tr
                  className="clickable"
                  key={s.id}
                  // The coffee cell's link is the keyboard way in; the row is a bigger target for a pointer.
                  onClick={() => navigate(`/shots/${s.id}`)}
                  {...prefetchOnIntent(() => prefetchShot(s))}
                >
                  <td className="glass-cell">
                    <ShotGlass yieldG={s.yieldG} taste={s.tasteBalance} width={26} />
                  </td>
                  <td data-label="When" className="dim">
                    {relativeDate(s.brewedAt)}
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
                    data-label="Grinder"
                    className="dim"
                    data-empty={s.grinderName == null || undefined}
                  >
                    {s.grinderName ?? <span className="faint">—</span>}
                  </td>
                  <td
                    data-label="Grind"
                    className="num"
                    data-empty={s.grindSetting == null || undefined}
                  >
                    {s.grindSetting ?? '—'}
                    {s.grindMicrons ? <span className="faint"> · {s.grindMicrons}µm</span> : null}
                  </td>
                  <td data-label="Dose → Yield" className="num">
                    {fmt(s.doseG)} → {fmt(s.yieldG)}
                  </td>
                  <td data-label="Ratio" className="num dim">
                    1:{(s.yieldG / s.doseG).toFixed(1)}
                  </td>
                  <td data-label="Time" className="num">
                    {fmt(s.shotTimeS)}s
                  </td>
                  <td data-label="Rating" data-empty={s.rating == null || undefined}>
                    <Stars value={s.rating} />
                  </td>
                  <td className="shot-row-actions">
                    {s.photoUrl ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setViewing(s);
                        }}
                        title="See the pour"
                        aria-label="See the pour"
                      >
                        <ImageIcon aria-hidden="true" />
                      </button>
                    ) : anyPhoto ? (
                      // Holds the photo button's place so every row's actions and stars line up.
                      <span className="btn btn-ghost btn-sm shot-row-slot" aria-hidden="true">
                        <ImageIcon />
                      </span>
                    ) : null}
                    <Link
                      className="btn btn-ghost btn-sm"
                      to={`/log?from=${s.id}`}
                      state={{ back: '/shots' }}
                      onClick={(e) => e.stopPropagation()}
                      title="Log another like this"
                      aria-label="Log another like this"
                    >
                      <RotateCcw aria-hidden="true" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty title="No shots here yet">
            Pull one and log it — the numbers only get useful in a row.
          </Empty>
        )}
      </div>

      <AnimatePresence>
        {viewing?.photoUrl ? (
          <Modal
            key="pour"
            title={pourCaption(viewing) ?? 'The pour'}
            narrow
            onClose={() => setViewing(null)}
          >
            <div className="stack pour-view">
              <FadeInPhoto
                className="pour-photo"
                src={viewing.photoUrl}
                alt={`The cup from ${relativeDate(viewing.brewedAt)}`}
              />
              <Link
                className="btn"
                to={`/shots/${viewing.id}`}
                {...prefetchOnIntent(() => prefetchShot(viewing))}
              >
                Open the shot
              </Link>
            </div>
          </Modal>
        ) : null}
      </AnimatePresence>
    </>
  );
}
