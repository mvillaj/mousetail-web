import { useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Check, CloudOff, Globe, RefreshCw, Trash2, type LucideIcon } from 'lucide-react';
import type { BrewProfileRecord } from '@brewlab/shared';
import { api, useApi } from '../lib/api';
import { Banner, Empty } from '../components/ui';
import { Placeholder } from '../components/Skeletons';
import { ProfilesHead, ProfilesSkeleton } from './PageSkeleton';
import { useProfileCurves } from '../hooks/useProfileCurves';
import CardMenu from '../components/CardMenu';
import NewProfileDialog from '../components/NewProfileDialog';
import ProfileRecipeCard from '../components/ProfileRecipeCard';

const SOURCE: Record<BrewProfileRecord['origin'], string> = {
  local: 'Custom profile',
  // 'custom' is the user's folder on Fellow, which a push also lands in, so it can't claim an import.
  custom: 'Custom profile',
  factory: 'Fellow original',
  drop: 'Fellow Drop',
};

const SYNC: Record<BrewProfileRecord['syncState'], { label: string; icon: LucideIcon }> = {
  local: { label: 'Not sent to Fellow', icon: CloudOff },
  pushed: { label: 'On machine', icon: Check },
  stale: { label: 'Edited since sending', icon: RefreshCw },
};

export default function Profiles() {
  const profiles = useApi<BrewProfileRecord[]>('/profiles');
  const [picking, setPicking] = useState(false);
  const { plotRef, curveH, span } = useProfileCurves(profiles.data);

  async function remove(p: BrewProfileRecord) {
    // Deleting here never touches the Fellow account, so a sent profile stays on the machine.
    const machine = p.syncState === 'local' ? '' : ' The copy on your machine stays.';
    if (!window.confirm(`Delete “${p.name}”? This cannot be undone.${machine}`)) return;
    await api(`/profiles/${p.id}`, { method: 'DELETE' });
    void profiles.reload();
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
            const { label: syncLabel, icon: SyncMark } = SYNC[p.syncState];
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
                        label: 'Delete',
                        icon: Trash2,
                        onSelect: () => void remove(p),
                        danger: true,
                      },
                    ]}
                  />
                }
                foot={
                  <>
                    <span className="profile-recipe-sync" data-state={p.syncState}>
                      <SyncMark aria-hidden="true" />
                      {syncLabel}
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
      </AnimatePresence>
    </>
  );
}
