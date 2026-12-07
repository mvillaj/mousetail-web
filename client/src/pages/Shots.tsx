import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import { RotateCcw } from 'lucide-react';
import ShotGlass from '../components/ShotGlass';
import type { Coffee, Shot } from '@brewlab/shared';
import { api, useApi } from '../lib/api';
import { Empty, Modal, Stars } from '../components/ui';
import { TASTE_LABELS, fmt, relativeDate, tempF } from '../lib/format';

export default function Shots() {
  const [coffeeFilter, setCoffeeFilter] = useState('');
  const shots = useApi<Shot[]>(`/shots${coffeeFilter ? `?coffeeId=${coffeeFilter}` : ''}`);
  const coffees = useApi<Coffee[]>('/coffees');
  const [expanded, setExpanded] = useState<string | null>(null);

  async function remove(id: string) {
    await api(`/shots/${id}`, { method: 'DELETE' });
    void shots.reload();
  }

  return (
    <>
      <div className="page-head spread">
        <div>
          <h1>Shot log</h1>
          <p>Every pull, with the setting that produced it. Click a row for the full detail.</p>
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
        <span className="small faint">{shots.data?.length ?? 0} shots</span>
      </div>

      <div className="card">
        {shots.data?.length ? (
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
                  onClick={() => setExpanded(expanded === s.id ? null : s.id)}
                >
                  <td className="glass-cell">
                    <ShotGlass yieldG={s.yieldG} taste={s.tasteBalance} width={26} />
                  </td>
                  <td data-label="When" className="dim">
                    {relativeDate(s.brewedAt)}
                  </td>
                  <td data-label="Coffee">{s.coffeeName ?? <span className="faint">—</span>}</td>
                  <td data-label="Grinder" className="dim">
                    {s.grinderName ?? <span className="faint">—</span>}
                  </td>
                  <td data-label="Grind" className="num">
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
                  <td data-label="Rating">
                    <Stars value={s.rating} />
                  </td>
                  <td>
                    <Link
                      className="btn btn-ghost btn-sm"
                      to={`/log?from=${s.id}`}
                      state={{ back: '/shots' }}
                      onClick={(e) => e.stopPropagation()}
                      title="Log another with these numbers"
                      aria-label="Log another with these numbers"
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
        {expanded && shots.data
          ? (() => {
              const s = shots.data.find((x) => x.id === expanded);
              if (!s) return null;
              return (
                <Modal key="shot" title={s.coffeeName ?? 'Shot'} onClose={() => setExpanded(null)}>
                  <div className="stack">
                    <div className="grid grid-3">
                      <div>
                        <div className="stat-label">Brewed</div>
                        <div>{new Date(s.brewedAt).toLocaleString()}</div>
                      </div>
                      <div>
                        <div className="stat-label">Profile</div>
                        <div>{s.profileName ?? '—'}</div>
                      </div>
                      <div>
                        <div className="stat-label">Basket</div>
                        <div>{s.basket ?? '—'}</div>
                      </div>
                    </div>
                    <div className="grid grid-4">
                      <div>
                        <div className="stat-label">Grind</div>
                        <div className="mono">
                          {s.grindSetting ?? '—'} {s.grindMicrons ? `· ${s.grindMicrons}µm` : ''}
                        </div>
                      </div>
                      <div>
                        <div className="stat-label">Pre-infusion</div>
                        <div className="mono">
                          {s.preInfusionS != null ? `${s.preInfusionS}s` : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="stat-label">Temperature</div>
                        <div className="mono">{tempF(s.brewTempC)}</div>
                      </div>
                      <div>
                        <div className="stat-label">Taste</div>
                        <div>{s.tasteBalance != null ? TASTE_LABELS[s.tasteBalance] : '—'}</div>
                      </div>
                    </div>
                    {s.flavourNotes.length ? (
                      <div className="row-wrap">
                        {s.flavourNotes.map((n) => (
                          <span key={n} className="tag accent">
                            {n}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {s.notes ? <p className="dim m-0">{s.notes}</p> : null}
                    <div className="row">
                      <Link className="btn" to={`/log?from=${s.id}`} state={{ back: '/shots' }}>
                        Log another like this
                      </Link>
                      <button
                        className="btn btn-danger"
                        onClick={async () => {
                          await remove(s.id);
                          setExpanded(null);
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                </Modal>
              );
            })()
          : null}
      </AnimatePresence>
    </>
  );
}
