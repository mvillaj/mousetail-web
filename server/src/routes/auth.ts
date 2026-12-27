import { Router } from 'express';
import { clerkClient, getAuth } from '@clerk/express';
import { accountUpdateSchema, type Me, type PublicUser } from '@brewlab/shared';
import { db, nowIso } from '../lib/db';
import { deleteClerkUser, mirrorClerkProfile } from '../lib/accounts';
import { isAdmin, isClerkNotFound, requireAuth, type AuthedRequest } from '../lib/auth';
import { clerkErrorMessage, profileFromClerk } from '../lib/clerk-profile';
import { savePresentedAnnouncement, saveSeenAnnouncement } from '../lib/announcements';
import { markOnboarded } from '../lib/onboarding';
import { savePublicIdentity } from '../lib/public-identity';
import { saveTempUnit } from '../lib/temp-unit';
import { signOutOfFellow, storedFellowSession } from './fellow';
import { machinesFor } from './machines';

export const authRouter: Router = Router();

type UserRow = {
  id: string;
  email: string;
  display_name: string;
  real_name: string | null;
  username: string | null;
  show_real_name: number;
  created_at: string;
  onboarded_at: string | null;
  temp_unit: PublicUser['tempUnit'];
  last_seen_announcement: string | null;
  last_presented_announcement: string | null;
};

const publicUser = (r: UserRow): PublicUser => ({
  id: r.id,
  email: r.email,
  displayName: r.display_name,
  realName: r.real_name ?? null,
  username: r.username ?? null,
  showRealName: Boolean(r.show_real_name),
  createdAt: r.created_at,
  isAdmin: isAdmin(r.id),
  onboardedAt: r.onboarded_at ?? null,
  tempUnit: r.temp_unit,
  lastSeenAnnouncement: r.last_seen_announcement,
  lastPresentedAnnouncement: r.last_presented_announcement,
});

const readUser = (userId: string) =>
  publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow);

// Called on load to force first-sight provisioning before anything else needs the row; the bench rides along.
authRouter.get('/me', requireAuth, (req: AuthedRequest, res) => {
  const me: Me = { ...readUser(req.userId!), machines: machinesFor(req.userId!) };
  res.json(me);
});

// Safe to repeat: the first date stands.
authRouter.post('/me/onboarded', requireAuth, (req: AuthedRequest, res) => {
  markOnboarded(db, req.userId!, nowIso());
  res.json(readUser(req.userId!));
});

// Clerk is written first: if it refuses, nothing local changes, and we mirror what Clerk saved.
authRouter.patch('/me', requireAuth, async (req: AuthedRequest, res, next) => {
  const parsed = accountUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message ?? 'Check the fields and try again' });
    return;
  }
  const subject = getAuth(req).userId!;
  let updated;
  try {
    updated = await clerkClient.users.updateUser(subject, parsed.data);
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status && status >= 400 && status < 500) {
      res.status(422).json({ error: clerkErrorMessage(err) });
      return;
    }
    next(err);
    return;
  }
  mirrorClerkProfile(db, req.userId!, profileFromClerk(subject, updated));
  res.json(readUser(req.userId!));
});

// Local only: Clerk never sees the username or the real-name choice.
authRouter.patch('/me/public-identity', requireAuth, (req: AuthedRequest, res) => {
  const result = savePublicIdentity(db, req.userId!, req.body);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json(readUser(req.userId!));
});

authRouter.patch('/me/temp-unit', requireAuth, (req: AuthedRequest, res) => {
  if (!saveTempUnit(db, req.userId!, req.body)) {
    res.status(400).json({ error: 'Choose °F or °C' });
    return;
  }
  res.json(readUser(req.userId!));
});

// Told about it, which is not the same as having read it. Both are safe to repeat, and an older id never replaces a newer one.
authRouter.post('/me/announcement-presented', requireAuth, (req: AuthedRequest, res) => {
  if (!savePresentedAnnouncement(db, req.userId!, req.body)) {
    res.status(400).json({ error: 'Unknown announcement' });
    return;
  }
  res.status(204).end();
});

authRouter.post('/me/announcement-seen', requireAuth, (req: AuthedRequest, res) => {
  if (!saveSeenAnnouncement(db, req.userId!, req.body)) {
    res.status(400).json({ error: 'Unknown announcement' });
    return;
  }
  res.status(204).end();
});

// Local data goes first. If Clerk then fails, the next request provisions an empty bench and the user can retry.
authRouter.delete('/me', requireAuth, async (req: AuthedRequest, res) => {
  const { userId: subject } = getAuth(req);
  if (!subject) {
    res.status(401).json({ error: 'Sign in to continue' });
    return;
  }
  const fellowSession = storedFellowSession(req.userId!);
  deleteClerkUser(db, subject);
  await signOutOfFellow(req.userId!, fellowSession);
  try {
    await clerkClient.users.deleteUser(subject);
  } catch (err) {
    if (!isClerkNotFound(err)) {
      req.log.error({ err }, 'Deleted local data, but Clerk refused to delete the sign-in.');
      res.status(502).json({
        error: 'Your Mousetail data is deleted, but your sign-in could not be removed. Try again.',
      });
      return;
    }
  }
  // Another tab's request during the Clerk call may have provisioned a fresh row.
  deleteClerkUser(db, subject);
  res.status(204).end();
});

// Clerk's own dialog changes email and password; this lets the local copy and admin check catch up.
authRouter.post('/me/sync', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const subject = getAuth(req).userId!;
    mirrorClerkProfile(
      db,
      req.userId!,
      profileFromClerk(subject, await clerkClient.users.getUser(subject)),
    );
    res.json(readUser(req.userId!));
  } catch (err) {
    next(err);
  }
});
