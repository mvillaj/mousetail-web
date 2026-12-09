import type { NextFunction, Request, Response } from 'express';
import { clerkClient, getAuth } from '@clerk/express';
import { db, id, nowIso } from './db';
import { settleEmailHolder, type ClerkEmailLookup } from './accounts';
import { profileFromClerk } from './clerk-profile';

// Fail at boot: otherwise every route answers 500. Clerk derives the issuer and JWKS from the publishable key.
function requireClerkKeys() {
  const missing = ['CLERK_SECRET_KEY', 'CLERK_PUBLISHABLE_KEY'].filter(
    (k) => !process.env[k]?.trim(),
  );
  if (missing.length === 0) return;
  throw new Error(
    `${missing.join(' and ')} must be set. Copy them from https://dashboard.clerk.com ` +
      '(your app -> API keys) into the .env at the repo root — see .env.example.',
  );
}

requireClerkKeys();

export interface AuthedRequest extends Request {
  userId?: string;
  displayName?: string;
}

interface UserRow {
  id: string;
  display_name: string;
}

// Maps a Clerk subject to the local usr_ id, so foreign keys and routes stay local.
function findLocalUser(clerkSubject: string): UserRow | undefined {
  return db
    .prepare('SELECT id, display_name FROM users WHERE clerk_subject = ?')
    .get(clerkSubject) as UserRow | undefined;
}

// Clerk creates accounts on its hosted page, so the row is created on first sight, with an empty bench.
function insertUser(clerkSubject: string, email: string, displayName: string): UserRow {
  const userId = id('usr');
  db.exec('BEGIN');
  try {
    // Re-check: two first requests can both pass the lookup while the Clerk fetch is in flight.
    const raced = findLocalUser(clerkSubject);
    if (raced) {
      db.exec('ROLLBACK');
      return raced;
    }

    db.prepare(
      'INSERT INTO users (id, clerk_subject, email, display_name, created_at) VALUES (?, ?, ?, ?, ?)',
    ).run(userId, clerkSubject, email, displayName, nowIso());

    db.exec('COMMIT');
    return { id: userId, display_name: displayName };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export const isClerkNotFound = (err: unknown) => (err as { status?: number }).status === 404;

const clerkEmail: ClerkEmailLookup = async (clerkSubject) => {
  try {
    return profileFromClerk(clerkSubject, await clerkClient.users.getUser(clerkSubject)).email;
  } catch (err) {
    if (isClerkNotFound(err)) return null;
    throw err;
  }
};

// Pulls the name and email off the Clerk profile so the UI has something to show.
// A taken-over row is found again by insertUser's re-check, so it is returned instead of inserted.
async function provision(clerkSubject: string): Promise<UserRow> {
  const clerkUser = await clerkClient.users.getUser(clerkSubject);
  const { email, displayName } = profileFromClerk(clerkSubject, clerkUser);
  const emailVerified = clerkUser.primaryEmailAddress?.verification?.status === 'verified';
  await settleEmailHolder(db, { clerkSubject, email, emailVerified }, clerkEmail);
  return insertUser(clerkSubject, email, displayName);
}

// The email moves only if no other row holds it: it is UNIQUE, and a seeded demo user may share it.
export function mirrorClerkProfile(
  userId: string,
  profile: { email: string; displayName: string },
) {
  db.prepare(
    `UPDATE users SET display_name = ?,
       email = CASE WHEN EXISTS (SELECT 1 FROM users WHERE email = ? AND id <> ?) THEN email ELSE ? END
     WHERE id = ?`,
  ).run(profile.displayName, profile.email, userId, profile.email, userId);
}

async function resolveUser(req: AuthedRequest): Promise<boolean> {
  const { userId } = getAuth(req);
  if (!userId) return false;
  const row = findLocalUser(userId) ?? (await provision(userId));
  req.userId = row.id;
  req.displayName = row.display_name;
  return true;
}

// Admins come from an env list, so granting needs no migration and the app can't grant it. Unset means nobody.
function adminEmails(): Set<string> {
  return new Set(
    (process.env.BREWLAB_ADMIN_EMAILS ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function isAdmin(userId: string): boolean {
  const row = db.prepare('SELECT email FROM users WHERE id = ?').get(userId) as
    { email: string } | undefined;
  return Boolean(row && adminEmails().has(row.email.toLowerCase()));
}

// Hard gate: 401 if there is no valid session.
export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    if (!(await resolveUser(req))) {
      res.status(401).json({ error: 'Sign in to continue' });
      return;
    }
    next();
  } catch (err) {
    next(err);
  }
}

// Soft gate: attaches the user when present, but lets anonymous callers through.
export async function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  try {
    await resolveUser(req);
    next();
  } catch (err) {
    next(err);
  }
}

// Admin gate. Mount after requireAuth.
export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!isAdmin(req.userId!)) {
    res.status(403).json({ error: 'Only the site owner can do that' });
    return;
  }
  next();
}
