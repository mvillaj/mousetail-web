import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import { ArrowLeft, Copy, SendHorizontal } from 'lucide-react';
import {
  formatTemp,
  totalDurationS,
  yieldG,
  type BrewProfileRecord,
  type Es1Stage,
  type FellowConnectionStatus,
} from '@brewlab/shared';
import { api, useApi } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Banner } from '../components/ui';
import { ProfileCurve, STAGE_NAME } from '../components/charts';
import GetProfileDialog, { espressoMachine } from '../components/GetProfileDialog';
import { fmt } from '../lib/format';
import { useTempUnit } from '../hooks/useTempUnit';

function pressure(s: Es1Stage) {
  return s.pressureBar === s.endPressureBar
    ? `${fmt(s.pressureBar)} bar`
    : `${fmt(s.pressureBar)} → ${fmt(s.endPressureBar)} bar`;
}

// Someone else's profile, to read: signed out, or signed in without owning it. Owners get the editor.
export default function ProfileView({ record }: { record: BrewProfileRecord }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const p = record.profile;
  const tempUnit = useTempUnit();
  const fellow = useApi<FellowConnectionStatus>(user ? '/fellow/status' : null);
  const machine = espressoMachine(fellow.data);
  const [getting, setGetting] = useState(false);
  const [copyId, setCopyId] = useState<string | null>(null);
  const [cloning, setCloning] = useState<
    { state: 'idle' | 'busy' } | { state: 'failed'; message: string }
  >({ state: 'idle' });

  async function clone() {
    setCloning({ state: 'busy' });
    try {
      const copy = await api<BrewProfileRecord>(`/profiles/${record.id}/clone`, { method: 'POST' });
      navigate(`/profiles/${copy.id}`);
    } catch (err) {
      setCloning({ state: 'failed', message: err instanceof Error ? err.message : String(err) });
    }
  }

  return (
    <>
      <header className="page-head">
        <Link className="back small dim" to="/explore?tab=profiles">
          <ArrowLeft aria-hidden="true" />
          Explore
        </Link>
        <h1>{record.name}</h1>
        <p>by {record.ownerName}</p>
      </header>

      {user ? (
        <div className="row-wrap mb-4">
          {machine || record.shareLink ? (
            <button className="btn btn-primary" onClick={() => setGetting(true)}>
              <SendHorizontal aria-hidden="true" />
              Get profile
            </button>
          ) : null}
          <button
            className="btn"
            onClick={clone}
            disabled={cloning.state === 'busy'}
            aria-busy={cloning.state === 'busy'}
          >
            <Copy aria-hidden="true" />
            Clone to my profiles
          </button>
        </div>
      ) : (
        <div className="mb-4">
          <Banner kind="info">
            <Link className="link" to="/sign-in">
              Sign in
            </Link>{' '}
            or{' '}
            <Link className="link" to="/sign-up">
              sign up
            </Link>{' '}
            to send it straight to your machine, save a copy or share it.
          </Banner>
        </div>
      )}
      {cloning.state === 'failed' ? (
        <div className="mb-4">
          <Banner kind="bad">Couldn’t clone it: {cloning.message}</Banner>
        </div>
      ) : null}

      <section className="card mb-4" aria-label="Pressure curve">
        <ProfileCurve profile={p} drawWhenSeen />
        <div className="row-wrap small mt-2">
          <span className="tag mono">{formatTemp(p.brewTempC, tempUnit)}</span>
          <span className="tag mono">
            {p.doseG} → {yieldG(p)} g
          </span>
          <span className="tag mono">1:{p.ratio}</span>
          <span className="tag mono">{totalDurationS(p)}s</span>
        </div>
        {record.description ? <p className="dim mb-0">{record.description}</p> : null}
      </section>

      <section className="card profile-stages" aria-labelledby="profile-stages-title">
        <h2 id="profile-stages-title">Stages</h2>
        <div className="profile-stages-scroll">
          <table className="stage-table">
            <thead>
              <tr>
                <th scope="col">Stage</th>
                <th scope="col">Time</th>
                <th scope="col">Pressure</th>
                <th scope="col">Flow limit</th>
              </tr>
            </thead>
            <tbody>
              {p.stages.map((s) => (
                <tr key={s.id}>
                  <td>{s.label || STAGE_NAME[s.kind]}</td>
                  <td className="mono">{s.durationS} s</td>
                  <td className="mono">{pressure(s)}</td>
                  <td className="mono">{fmt(s.flowLimitMlS)} ml/s</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <AnimatePresence>
        {getting ? (
          <GetProfileDialog
            profile={record}
            machine={machine}
            savedCopy={copyId}
            onCopied={setCopyId}
            onClose={() => setGetting(false)}
          />
        ) : null}
      </AnimatePresence>
    </>
  );
}
