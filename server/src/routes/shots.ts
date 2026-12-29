import { Router } from 'express';
import {
  earlierShots,
  newShotSchema,
  pourInputSchema,
  shotInputSchema,
  suggestNextShot,
} from '@brewlab/shared';
import { db, id } from '../lib/db';
import { requireAuth, type AuthedRequest } from '../lib/auth';
import { readPhotoBody } from '../lib/photos';
import {
  createShot,
  deleteShot,
  listShots,
  removeShotPhoto,
  setShotPhoto,
  setShotPour,
  shotFor,
  shotLimit,
  updateShot,
} from '../lib/shots';

export const shotRouter: Router = Router();

// Enough of the coffee's recent shots for the coach to read a recipe and a streak from.
const COACH_HISTORY = 20;

shotRouter.use(requireAuth);

shotRouter.get('/', (req: AuthedRequest, res) => {
  const coffeeId = typeof req.query.coffeeId === 'string' ? req.query.coffeeId : undefined;
  res.json(listShots(db, req.userId!, { coffeeId, limit: shotLimit(req.query.limit) }));
});

shotRouter.get('/:id', (req: AuthedRequest, res) => {
  const shot = shotFor(db, req.params.id, req.userId!);
  if (!shot) {
    res.status(404).json({ error: 'Shot not found' });
    return;
  }
  res.json(shot);
});

shotRouter.post('/', (req: AuthedRequest, res) => {
  const parsed = newShotSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid shot' });
    return;
  }
  const result = createShot(db, req.userId!, id('sht'), parsed.data);
  if ('error' in result) {
    res.status(400).json({ error: result.error });
    return;
  }
  const { shot } = result;
  const coffeeShots = shot.coffeeId
    ? listShots(db, req.userId!, {
        coffeeId: shot.coffeeId,
        before: shot.brewedAt,
        limit: COACH_HISTORY,
      })
    : [];
  res
    .status(201)
    .json({ shot, suggestion: suggestNextShot(shot, earlierShots(shot, coffeeShots)) });
});

shotRouter.put('/:id', (req: AuthedRequest, res) => {
  const parsed = shotInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid shot' });
    return;
  }
  const result = updateShot(db, req.userId!, req.params.id, parsed.data);
  if (!result) {
    res.status(404).json({ error: 'Shot not found' });
    return;
  }
  if ('error' in result) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json(result.shot);
});

shotRouter.delete('/:id', (req: AuthedRequest, res) => {
  if (!deleteShot(db, req.userId!, req.params.id)) {
    res.status(404).json({ error: 'Shot not found' });
    return;
  }
  res.status(204).end();
});

shotRouter.put('/:id/pour', (req: AuthedRequest, res) => {
  const parsed = pourInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid pour' });
    return;
  }
  const shot = setShotPour(db, req.userId!, req.params.id, parsed.data);
  if (!shot) {
    res.status(404).json({ error: 'Shot not found' });
    return;
  }
  res.json(shot);
});

// The cup's photo, as the raw image bytes (see readPhotoBody).
shotRouter.put('/:id/photo', ...readPhotoBody, (req: AuthedRequest, res) => {
  const shot = setShotPhoto(db, req.userId!, String(req.params.id), res.locals.photo);
  if (!shot) {
    res.status(404).json({ error: 'Shot not found' });
    return;
  }
  res.json(shot);
});

shotRouter.delete('/:id/photo', (req: AuthedRequest, res) => {
  const shot = removeShotPhoto(db, req.userId!, String(req.params.id));
  if (!shot) {
    res.status(404).json({ error: 'Shot not found' });
    return;
  }
  res.json(shot);
});

// Headline numbers for the dashboard.
shotRouter.get('/meta/stats', (req: AuthedRequest, res) => {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS total,
              ROUND(AVG(rating), 2) AS avg_rating,
              ROUND(AVG(shot_time_s), 1) AS avg_time,
              ROUND(AVG(yield_g / dose_g), 2) AS avg_ratio,
              SUM(CASE WHEN rating >= 4 THEN 1 ELSE 0 END) AS good_shots
       FROM shots WHERE user_id = ?`,
    )
    .get(req.userId!);
  const streak = db
    .prepare(
      `SELECT COUNT(DISTINCT substr(brewed_at, 1, 10)) AS days FROM shots
       WHERE user_id = ? AND brewed_at >= date('now', '-30 days')`,
    )
    .get(req.userId!);
  res.json({
    total: row?.total ?? 0,
    avgRating: row?.avg_rating ?? null,
    avgTimeS: row?.avg_time ?? null,
    avgRatio: row?.avg_ratio ?? null,
    goodShots: row?.good_shots ?? 0,
    activeDaysLast30: streak?.days ?? 0,
  });
});
