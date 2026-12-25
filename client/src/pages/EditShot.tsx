import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import type { BrewProfileRecord, Coffee, Grinder, Shot } from '@brewlab/shared';
import { rememberAnswer, useApi } from '../lib/api';
import { shortDate } from '../lib/format';
import { Banner } from '../components/ui';
import { useToast } from '../components/Toast';
import ShotLogForm from '../components/ShotLogForm';
import { prefetchShotLog, shotLogFrom, shotRequest } from './shotRequests';

export default function EditShot() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  const shot = useApi<Shot>(shotRequest(id));
  const coffees = useApi<Coffee[]>('/coffees');
  const grinders = useApi<Grinder[]>('/grinders');
  const profiles = useApi<BrewProfileRecord[]>('/profiles');

  const loadError = shot.error ?? coffees.error ?? grinders.error ?? profiles.error;
  const shotPath = `/shots/${encodeURIComponent(id)}`;

  return (
    <>
      <header className="page-head">
        <Link className="back small dim" to={shotPath}>
          <ArrowLeft aria-hidden="true" />
          The shot
        </Link>
        <h1>Edit shot</h1>
        <p>
          {shot.data
            ? `Pulled ${shortDate(shot.data.brewedAt)}${shot.data.coffeeName ? `, ${shot.data.coffeeName}` : ''}. Fix what was written down wrong; the coach reads the new numbers.`
            : 'Fix what was written down wrong; the coach reads the new numbers.'}
        </p>
      </header>

      {loadError ? (
        <Banner kind="bad">Couldn't open the shot: {loadError}</Banner>
      ) : !(shot.data && coffees.data && grinders.data && profiles.data) ? (
        <p className="faint">Loading…</p>
      ) : (
        <div className="card log-form shot-edit">
          <ShotLogForm
            coffees={coffees.data}
            grinders={grinders.data}
            profiles={profiles.data}
            editing={shot.data}
            onSaved={(saved) => {
              rememberAnswer(shotRequest(id), saved);
              void prefetchShotLog(shotLogFrom(location.state) ?? '/shots');
              toast({ kind: 'success', title: 'Shot updated' });
              // Opened from the shot, go back to it rather than stacking a second copy on history.
              const state: unknown = location.state;
              if (typeof state === 'object' && state !== null && 'fromShot' in state) navigate(-1);
              else navigate(shotPath, { replace: true });
            }}
          />
        </div>
      )}
    </>
  );
}
