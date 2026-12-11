import type { DatabaseSync } from 'node:sqlite';

export interface ShareableRow {
  origin: string | null;
  sync_state: string;
  fellow_profile_id: string | null;
  source_device_id: string | null;
}

// Where Fellow holds the copy to share, or why it can't be shared yet.
export function shareTarget(
  row: ShareableRow,
): { deviceId: string; fellowProfileId: string } | { refusal: string } {
  if (!row.fellow_profile_id || !row.source_device_id || row.origin !== 'custom') {
    return { refusal: 'Send this profile to Fellow first.' };
  }
  // The link would load the older copy on the machine, not the profile as it is now.
  if (row.sync_state !== 'pushed') {
    return {
      refusal: 'This profile has changed since it was sent. Send it to Fellow again first.',
    };
  }
  return { deviceId: row.source_device_id, fellowProfileId: row.fellow_profile_id };
}

// A push may land while Fellow makes the link, and the link only loads the copy it was made from.
// Returns false when the row no longer points at that copy, and nothing is saved.
export function saveShareLink(
  db: DatabaseSync,
  profileId: string,
  target: { deviceId: string; fellowProfileId: string },
  link: string,
): boolean {
  const saved = db
    .prepare(
      `UPDATE brew_profiles SET share_link = ?
       WHERE id = ? AND fellow_profile_id = ? AND source_device_id = ? AND sync_state = 'pushed'`,
    )
    .run(link, profileId, target.fellowProfileId, target.deviceId);
  return saved.changes > 0;
}

// A machine listing is the only sign a profile was deleted in the Fellow app. Its link goes with it.
export function forgetLinksGoneFrom(
  db: DatabaseSync,
  userId: string,
  deviceId: string,
  onMachine: unknown[],
): void {
  const ids = new Set(
    onMachine.flatMap((w) =>
      w && typeof w === 'object' && 'id' in w ? [String((w as { id: unknown }).id)] : [],
    ),
  );
  const linked = db
    .prepare(
      `SELECT id, fellow_profile_id FROM brew_profiles
       WHERE user_id = ? AND source_device_id = ? AND share_link IS NOT NULL`,
    )
    .all(userId, deviceId) as { id: string; fellow_profile_id: string | null }[];
  const clear = db.prepare('UPDATE brew_profiles SET share_link = NULL WHERE id = ?');
  for (const row of linked) {
    if (!row.fellow_profile_id || !ids.has(row.fellow_profile_id)) clear.run(row.id);
  }
}
