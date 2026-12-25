import type { DatabaseSync } from 'node:sqlite';
import type { BrewProfileRecord, ProfileOrigin } from '@brewlab/shared';
import { OWNER_COLUMNS, toProfile } from './rows.ts';

// Shared profiles, for anyone. Signed out, they are read only: the brew.link that opens one
// in the Fellow app is for members.
const SELECT = `SELECT p.*, ${OWNER_COLUMNS} FROM brew_profiles p JOIN users u ON u.id = p.user_id`;

// Where the owner's machine keeps it is theirs alone; only their editor reads it.
function forViewer(profile: BrewProfileRecord, viewerId: string | undefined): BrewProfileRecord {
  if (profile.userId === viewerId) return profile;
  const shared = {
    ...profile,
    sourceDeviceId: null,
    fellowProfileId: null,
    lastPushedAt: null,
    machineState: null,
    machineCheckedAt: null,
  };
  return viewerId ? shared : { ...shared, shareLink: null };
}

// Why a profile can't go on Explore, or null when it can. A copy of one of Fellow's is 'local'.
export function publishRefusal(origin: ProfileOrigin): string | null {
  return origin === 'factory' || origin === 'drop'
    ? 'This is one of Fellow’s own profiles. Duplicate it, then publish the copy.'
    : null;
}

export function publicProfiles(
  db: DatabaseSync,
  viewerId: string | undefined,
): BrewProfileRecord[] {
  const rows = db
    .prepare(`${SELECT} WHERE p.is_public = 1 ORDER BY p.updated_at DESC LIMIT 200`)
    .all() as Record<string, unknown>[];
  return rows.map((r) => forViewer(toProfile(r), viewerId));
}

// One profile as `viewerId` may see it: their own, or a public one. Null otherwise.
export function profileFor(
  db: DatabaseSync,
  profileId: string,
  viewerId: string | undefined,
): BrewProfileRecord | null {
  const row = db.prepare(`${SELECT} WHERE p.id = ?`).get(profileId) as
    Record<string, unknown> | undefined;
  if (!row || (!row.is_public && row.user_id !== viewerId)) return null;
  return forViewer(toProfile(row), viewerId);
}
