import type { DatabaseSync } from 'node:sqlite';
import { inTransaction } from './db.ts';
import { checkAgainstMachine } from './fellow-drift.ts';

interface SentRow {
  id: string;
  fellow_profile_id: string;
  synced_wire: string | null;
}

// Fellow is only asked when the user acts, so each listing is used for every profile on that machine.
// It updates what is known about the machine's copies and never the profiles themselves.
// `startedAt` is when the listing was asked for: one overtaken by a newer check is ignored.
export function recordMachineListing(
  db: DatabaseSync,
  userId: string,
  deviceId: string,
  onMachine: unknown[],
  startedAt: string,
): void {
  const idOf = (w: unknown) => (w as { id?: unknown } | null)?.id;
  // A machine always has Fellow's own profiles, so an empty listing is as doubtful as an unreadable one.
  if (!onMachine.length || onMachine.some((w) => idOf(w) == null)) return;

  const rows = db
    .prepare(
      `SELECT id, fellow_profile_id, synced_wire FROM brew_profiles
       WHERE user_id = ? AND source_device_id = ? AND fellow_profile_id IS NOT NULL
         AND (machine_checked_at IS NULL OR machine_checked_at <= ?)`,
    )
    .all(userId, deviceId, startedAt) as unknown as SentRow[];
  // A link loads the machine's copy, so it goes when the copy does.
  const save = db.prepare(
    `UPDATE brew_profiles
       SET machine_state = ?, machine_checked_at = ?,
           share_link = CASE WHEN ? = 'gone' THEN NULL ELSE share_link END
     WHERE id = ?`,
  );
  inTransaction(db, () => {
    for (const row of rows) {
      const copies = onMachine.filter((w) => String(idOf(w)) === row.fellow_profile_id);
      const { status } = checkAgainstMachine(row.synced_wire, row.fellow_profile_id, copies);
      save.run(status === 'unknown' ? null : status, startedAt, status, row.id);
    }
  });
}

// Deleted through us, so every profile that pointed at that copy has lost it.
export function recordDeletedCopy(
  db: DatabaseSync,
  userId: string,
  deviceId: string,
  fellowProfileId: string,
  at: string,
): void {
  db.prepare(
    `UPDATE brew_profiles SET machine_state = 'gone', machine_checked_at = ?, share_link = NULL
     WHERE user_id = ? AND source_device_id = ? AND fellow_profile_id = ?`,
  ).run(at, userId, deviceId, fellowProfileId);
}
