import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import { Check, CloudOff, Copy, Globe, RefreshCw, Trash2, type LucideIcon } from 'lucide-react';
import type { BrewProfileRecord, FellowConnectionStatus } from '@brewlab/shared';
import { api, useApi } from '../lib/api';
import { relativeDate } from '../lib/format';
import { Banner, Empty } from '../components/ui';
import { Placeholder } from '../components/Skeletons';
import { ProfilesHead, ProfilesSkeleton } from './PageSkeleton';
import { useProfileCurves } from '../hooks/useProfileCurves';
import CardMenu from '../components/CardMenu';
import DeleteProfileDialog from '../components/DeleteProfileDialog';
import NewProfileDialog from '../components/NewProfileDialog';
import ProfileRecipeCard from '../components/ProfileRecipeCard';
import { useToast } from '../components/Toast';

const SOURCE: Record<BrewProfileRecord['origin'], string> = {
  local: 'Custom profile',
  // 'custom' is the user's folder on Fellow, which a push also lands in, so it can't claim an import.
  custom: 'Custom profile',
  factory: 'Fellow original',
  drop: 'Fellow Drop',
};

type Sync = BrewProfileRecord['syncState'] | 'gone' | 'changed' | 'both';

const SYNC: Record<Sync, { label: string; icon: LucideIcon }> = {
  local: { label: 'Not sent to Fellow', icon: CloudOff },
  gone: { label: 'No longer on machine', icon: CloudOff },
  both: { label: 'Changed in both places', icon: RefreshCw },
  changed: { label: 'Changed in Fellow', icon: RefreshCw },
  stale: { label: 'Edited since sending', icon: RefreshCw },
  pushed: { label: 'On machine', icon: Check },
};

// What was edited here, together with what Fellow last said about the machine's copy.
function syncOf({ syncState, machineState }: BrewProfileRecord): Sync {
  if (syncState === 'local') return 'local';
  if (machineState === 'gone') return 'gone';
  if (machineState === 'changed') return syncState === 'stale' ? 'both' : 'changed';
  return syncState;
}

export default function Profiles() {
  const profiles = useApi<BrewProfileRecord[]>('/profiles');
  const fellow = useApi<FellowConnectionStatus>('/fellow/status');
  const [picking, setPicking] = useState(false);
  const [deleting, setDeleting] = useState<BrewProfileRecord | null>(null);
  const [duplicating, setDuplicating] = useState(false);
  const navigate = useNavigate();
  const toast = useToast();
  const { plotRef, curveH, span } = useProfileCurves(profiles.data);

  // A copy that arrives after the person left, or opened a dialog, MUST NOT pull them away.
  const canOpenCopy = useRef(false);
  useEffect(() => {
    canOpenCopy.current = !picking && !deleting;
    return () => {
      canOpenCopy.current = false;
    };
  }, [picking, deleting]);

  async function duplicate(p: BrewProfileRecord) {
    if (duplicating) return;
    setDuplicating(true);
    try {
      const copy = await api<BrewProfileRecord>(`/profiles/${p.id}/clone`, { method: 'POST' });
      if (canOpenCopy.current) {
        navigate(`/profiles/${copy.id}`);
        return;
      }
      setDuplicating(false);
      void profiles.reload();
    } catch (err) {
      setDuplicating(false);
      toast({
        kind: 'error',
        title: `Couldn’t duplicate “${p.name}”`,
        description: err instanceof Error ? err.message : String(err),
      });
      // A refusal can mean this list is stale, such as a profile deleted in another tab.
      void profiles.reload();
    }
  }

  return (
    <>
      <ProfilesHead onNew={() => setPicking(true)} />

      {profiles.data == null ? (
        profiles.error ? (
          <Banner kind="bad">Couldn't load your profiles: {profiles.error}</Banner>
        ) : (
          <Placeholder label="Loading profiles">
            <ProfilesSkeleton />
          </Placeholder>
        )
      ) : profiles.data.length ? (
        <div className="grid profile-recipes">
          {profiles.data.map((p, i) => {
            const sync = syncOf(p);
            const { label: syncLabel, icon: SyncMark } = SYNC[sync];
            return (
              <ProfileRecipeCard
                key={p.id}
                record={p}
                to={`/profiles/${p.id}`}
                subtitle={SOURCE[p.origin]}
                plotRef={i === 0 ? plotRef : undefined}
                curveH={curveH}
                span={span}
                actions={
                  <CardMenu
                    label={`More for ${p.name}`}
                    items={[
                      {
                        label: duplicating ? 'Duplicating…' : 'Duplicate',
                        icon: Copy,
                        onSelect: () => void duplicate(p),
                      },
                      {
                        label: 'Delete',
                        icon: Trash2,
                        onSelect: () => setDeleting(p),
                        danger: true,
                      },
                    ]}
                  />
                }
                foot={
                  <>
                    <span className="profile-recipe-sync" data-state={sync}>
                      <SyncMark aria-hidden="true" />
                      <span>
                        {syncLabel}
                        {/* Only as true as the last look, so it says when that was. */}
                        {sync === 'pushed' && p.machineState && p.machineCheckedAt ? (
                          <span title="Last checked with Fellow">
                            <span aria-hidden="true"> · </span>
                            <span className="sr-only"> last checked </span>
                            {relativeDate(p.machineCheckedAt)}
                          </span>
                        ) : null}
                      </span>
                    </span>
                    {p.isPublic ? (
                      <span className="profile-recipe-shared">
                        <Globe aria-hidden="true" />
                        Shared
                      </span>
                    ) : null}
                  </>
                }
              />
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
          <NewProfileDialog
            key="picking"
            existingNames={(profiles.data ?? []).map((p) => p.name)}
            onClose={() => setPicking(false)}
          />
        ) : null}
        {deleting ? (
          <DeleteProfileDialog
            key="deleting"
            profile={deleting}
            fellow={fellow.data}
            onDeleted={() => {
              setDeleting(null);
              void profiles.reload();
            }}
            onFailed={() => void profiles.reload()}
            onClose={() => setDeleting(null)}
          />
        ) : null}
      </AnimatePresence>
    </>
  );
}
