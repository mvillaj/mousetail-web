import { Router } from 'express';
import {
  STOCK_PROFILES,
  brewProfileInputSchema,
  sameProfileName,
  uniqueProfileName,
} from '@brewlab/shared';
import { bool, db, id, nowIso } from '../lib/db';
import { optionalAuth, requireAuth, type AuthedRequest } from '../lib/auth';
import { matchesSyncedCopy } from '../lib/fellow-drift';
import { nameTakenError, profileNamesOf } from '../lib/profile-names';
import { profileFor, publicProfiles, publishRefusal } from '../lib/profiles';
import { OWNER_COLUMNS, required, toProfile } from '../lib/rows';

export const profileRouter: Router = Router();

const SELECT = `SELECT p.*, ${OWNER_COLUMNS} FROM brew_profiles p JOIN users u ON u.id = p.user_id`;

// Fellow's factory profiles, as starting points for the editor.
profileRouter.get('/stock', (_req, res) => {
  res.json(STOCK_PROFILES);
});

profileRouter.get('/public', optionalAuth, (req: AuthedRequest, res) => {
  res.json(publicProfiles(db, req.userId));
});

// After the fixed paths above, so `/:id` doesn't take them.
profileRouter.get('/:id', optionalAuth, (req: AuthedRequest, res) => {
  const profile = profileFor(db, String(req.params.id), req.userId);
  if (!profile) {
    res.status(404).json({ error: 'Profile not found' });
    return;
  }
  res.json(profile);
});

profileRouter.use(requireAuth);

profileRouter.get('/', (req: AuthedRequest, res) => {
  const rows = db
    .prepare(`${SELECT} WHERE p.user_id = ? ORDER BY p.updated_at DESC`)
    .all(req.userId!) as any[];
  res.json(rows.map(toProfile));
});

profileRouter.post('/', (req: AuthedRequest, res) => {
  const parsed = brewProfileInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid profile' });
    return;
  }
  const p = parsed.data;
  const taken = nameTakenError(db, req.userId!, p.name);
  if (taken) {
    res.status(409).json({ error: taken });
    return;
  }
  const pid = id('prf');
  const now = nowIso();
  db.prepare(
    `INSERT INTO brew_profiles (id, user_id, name, description, is_public, profile, sync_state, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'local', ?, ?)`,
  ).run(
    pid,
    req.userId!,
    p.name,
    p.description ?? null,
    bool(p.isPublic),
    JSON.stringify({ ...p.profile, id: pid }),
    now,
    now,
  );
  res
    .status(201)
    .json(toProfile(required(db.prepare(`${SELECT} WHERE p.id = ?`).get(pid), 'profile')));
});

profileRouter.patch('/:id', (req: AuthedRequest, res) => {
  const existing = db
    .prepare('SELECT * FROM brew_profiles WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.userId!) as any;
  if (!existing) {
    res.status(404).json({ error: 'Profile not found' });
    return;
  }
  const current = toProfile(existing);
  const parsed = brewProfileInputSchema.safeParse({
    name: req.body.name ?? current.name,
    // `null` is how the editor clears it, so only a missing key keeps the old one.
    description: 'description' in req.body ? req.body.description : current.description,
    isPublic: req.body.isPublic ?? current.isPublic,
    profile: req.body.profile ?? current.profile,
  });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid profile' });
    return;
  }
  const p = parsed.data;
  const refusal = p.isPublic ? publishRefusal(current.origin) : null;
  if (refusal) {
    res.status(409).json({ error: refusal });
    return;
  }
  // Only a new name is checked, so a profile that shared its name before the rule can still be saved.
  const taken = sameProfileName(p.name, current.name)
    ? null
    : nameTakenError(db, req.userId!, p.name, req.params.id);
  if (taken) {
    res.status(409).json({ error: taken });
    return;
  }
  // Editing a profile that already went to the machine makes the copy up there stale.
  const syncState = current.fellowProfileId ? 'stale' : 'local';
  db.prepare(
    `UPDATE brew_profiles SET name=?, description=?, is_public=?, profile=?, sync_state=?, updated_at=?
     WHERE id=? AND user_id=?`,
  ).run(
    p.name,
    p.description ?? null,
    bool(p.isPublic),
    JSON.stringify({ ...p.profile, id: req.params.id }),
    syncState,
    nowIso(),
    req.params.id,
    req.userId!,
  );
  const readSaved = () =>
    toProfile(required(db.prepare(`${SELECT} WHERE p.id = ?`).get(req.params.id), 'profile'));
  let saved = readSaved();
  // An edit that was undone leaves the machine's copy as it is, so there is nothing to send.
  if (
    syncState === 'stale' &&
    matchesSyncedCopy(saved.profile, existing.source_wire, existing.synced_wire)
  ) {
    db.prepare("UPDATE brew_profiles SET sync_state='pushed' WHERE id=? AND user_id=?").run(
      req.params.id,
      req.userId!,
    );
    // Read again: a saved share link only shows while the profile counts as sent.
    saved = readSaved();
  }
  res.json(saved);
});

profileRouter.delete('/:id', (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM brew_profiles WHERE id = ? AND user_id = ?').run(
    req.params.id,
    req.userId!,
  );
  res.status(204).end();
});

// Copy a published profile — mine or someone else's — into my library.
profileRouter.post('/:id/clone', (req: AuthedRequest, res) => {
  const src = db.prepare('SELECT * FROM brew_profiles WHERE id = ?').get(req.params.id) as any;
  if (!src || (!src.is_public && src.user_id !== req.userId)) {
    res.status(404).json({ error: 'Profile not found' });
    return;
  }
  const source = toProfile(src);
  const name = uniqueProfileName(source.name, profileNamesOf(db, req.userId!));
  const pid = id('prf');
  const now = nowIso();
  db.prepare(
    `INSERT INTO brew_profiles (id, user_id, name, description, is_public, profile, sync_state, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, ?, 'local', ?, ?)`,
  ).run(
    pid,
    req.userId!,
    name,
    source.description,
    JSON.stringify({ ...source.profile, id: pid, name }),
    now,
    now,
  );
  res
    .status(201)
    .json(toProfile(required(db.prepare(`${SELECT} WHERE p.id = ?`).get(pid), 'profile')));
});
