import { Navigate, useParams } from 'react-router-dom';
import type { BrewProfileRecord } from '@brewlab/shared';
import { useApi } from '../lib/api';
import { useAuth } from '../lib/auth';
import { lazyPage } from '../lib/lazyPage';
import { useDelayPassed } from '../hooks/useDelayPassed';
import { Banner } from '../components/ui';
import ProfileView from './ProfileView';

// Visitors never download the editor.
const ProfileEditor = lazyPage(() => import('./ProfileEditor'));

// A profile's page: its owner edits it at /profiles/:id, anyone else reads it under Explore,
// so the nav marks Explore rather than their own profiles. Each address sends the wrong reader
// to the other once it is known whose profile it is. Without an id it is a new profile.
export default function ProfilePage({ at }: { at: 'mine' | 'explore' }) {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  // The editor asks for the same path, and gets this answer from the cache.
  const record = useApi<BrewProfileRecord>(id ? `/profiles/${id}` : null);
  const loadingPassed = useDelayPassed();

  if (!id) return <ProfileEditor />;
  if (record.data) {
    const mine = user != null && record.data.userId === user.id;
    if (mine && at === 'explore') return <Navigate to={`/profiles/${record.data.id}`} replace />;
    if (!mine && at === 'mine')
      return <Navigate to={`/explore/profiles/${record.data.id}`} replace />;
    return mine ? <ProfileEditor /> : <ProfileView record={record.data} />;
  }
  // Signed out, an owner's address that isn't shared goes to the landing page, as before there was a public one.
  if (record.error && !user && at === 'mine') return <Navigate to="/" replace />;
  if (record.error) return <Banner kind="bad">{record.error}</Banner>;
  return loadingPassed ? <p className="faint">Loading…</p> : null;
}
