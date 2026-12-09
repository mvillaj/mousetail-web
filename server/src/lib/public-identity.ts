import type { DatabaseSync } from 'node:sqlite';
import { publicIdentitySchema } from '@brewlab/shared';

// SQLITE_CONSTRAINT_UNIQUE. The UPDATE below can only break the username index.
const SQLITE_CONSTRAINT_UNIQUE = 2067;

export type PublicIdentityResult =
  { ok: true } | { ok: false; status: 400 | 404 | 409; error: string };

// The route's rules live here, not in the route, so they can be tested in memory.
export function savePublicIdentity(
  db: DatabaseSync,
  userId: string,
  body: unknown,
): PublicIdentityResult {
  const parsed = publicIdentitySchema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error: parsed.error.issues[0]?.message ?? 'Check the fields and try again',
    };
  }
  const { username, showRealName } = parsed.data;
  const user = db.prepare('SELECT real_name FROM users WHERE id = ?').get(userId) as
    { real_name: string | null } | undefined;
  if (!user) return { ok: false, status: 404, error: 'Account not found' };
  if (showRealName && !user.real_name) {
    return { ok: false, status: 400, error: 'Add a first or last name to show your real name' };
  }
  try {
    db.prepare('UPDATE users SET username = ?, show_real_name = ? WHERE id = ?').run(
      username,
      Number(showRealName),
      userId,
    );
    return { ok: true };
  } catch (err) {
    if ((err as { errcode?: number }).errcode === SQLITE_CONSTRAINT_UNIQUE) {
      return { ok: false, status: 409, error: 'That username is taken' };
    }
    throw err;
  }
}
