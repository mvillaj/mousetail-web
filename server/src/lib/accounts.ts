import type { DatabaseSync } from 'node:sqlite';
import type { ClerkMirror } from './clerk-profile.ts';
import { inTransaction } from './db.ts';
import { deletePhotoObjects } from './photo-store.ts';

// Every user-owned table cascades from users, so one delete removes the whole bench.
// Photo objects don't cascade (see photo-store.ts), so they go first, explicitly.
export function deleteClerkUser(db: DatabaseSync, clerkSubject: string) {
  const photoIds = db
    .prepare(
      `SELECT ph.id FROM shot_photos ph
       JOIN shots s ON s.id = ph.shot_id
       JOIN users u ON u.id = s.user_id
       WHERE u.clerk_subject = ?
       UNION ALL
       SELECT cp.id FROM coffee_photos cp
       JOIN coffees c ON c.id = cp.coffee_id
       JOIN users u ON u.id = c.owner_id
       WHERE u.clerk_subject = ?`,
    )
    .all(clerkSubject, clerkSubject) as { id: string }[];
  inTransaction(db, () => {
    deletePhotoObjects(
      db,
      photoIds.map((r) => r.id),
    );
    db.prepare('DELETE FROM users WHERE clerk_subject = ?').run(clerkSubject);
  });
}

// The email Clerk holds for a subject, or null when Clerk has no such account.
export type ClerkEmailLookup = (clerkSubject: string) => Promise<string | null>;

export interface SignUp {
  clerkSubject: string;
  email: string;
  emailVerified: boolean;
}

// users.email is UNIQUE, so a sign-up can find its email already held by an older row.
// Clerk has no account for that row: the most common cause is a move to a new Clerk instance,
// which gives every user a new subject. A verified owner of the email takes the row over.
// Clerk has an account with another email: the row's copy is stale, so it takes the current one.
// Rows without a Clerk subject (seeded demo users) are never touched.
export async function settleEmailHolder(
  db: DatabaseSync,
  signUp: SignUp,
  clerkEmail: ClerkEmailLookup,
) {
  const holder = db
    .prepare('SELECT id, clerk_subject FROM users WHERE email = ? AND clerk_subject IS NOT NULL')
    .get(signUp.email) as { id: string; clerk_subject: string } | undefined;
  if (!holder || holder.clerk_subject === signUp.clerkSubject) return;

  const current = await clerkEmail(holder.clerk_subject);
  if (current === null) {
    if (!signUp.emailVerified) {
      throw new Error(`Unverified sign-up for the email of orphaned user ${holder.id}`);
    }
    // Guarded on the old subject, so a concurrent first request can't take it twice.
    db.prepare('UPDATE users SET clerk_subject = ? WHERE id = ? AND clerk_subject = ?').run(
      signUp.clerkSubject,
      holder.id,
      holder.clerk_subject,
    );
    return;
  }
  if (current === signUp.email) return;

  const taken = db
    .prepare('SELECT id FROM users WHERE email = ? AND id <> ?')
    .get(current, holder.id) as { id: string } | undefined;
  if (taken) {
    throw new Error(
      `User ${holder.id} has a stale email, and its current one is held by ${taken.id}`,
    );
  }
  db.prepare('UPDATE users SET email = ? WHERE id = ?').run(current, holder.id);
}

// The email moves only if no other row holds it: it is UNIQUE, and a seeded demo user may share it.
// Clearing the real name also clears the opt-in, so a name added later is not shown without asking again.
export function mirrorClerkProfile(db: DatabaseSync, userId: string, profile: ClerkMirror) {
  db.prepare(
    `UPDATE users SET display_name = ?, real_name = ?,
       show_real_name = CASE WHEN ? IS NULL THEN 0 ELSE show_real_name END,
       email = CASE WHEN EXISTS (SELECT 1 FROM users WHERE email = ? AND id <> ?) THEN email ELSE ? END
     WHERE id = ?`,
  ).run(
    profile.displayName,
    profile.realName,
    profile.realName,
    profile.email,
    userId,
    profile.email,
    userId,
  );
}
