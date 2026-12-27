import { Router, type Response } from 'express';
import {
  coffeeInputSchema,
  type CoffeeInput,
  freezeBagSchema,
  freezerStintSchema,
  newBagSchema,
  spareBagSchema,
  takeOutBagSchema,
} from '@brewlab/shared';
import { bool, db, id, nowIso } from '../lib/db';
import { optionalAuth, requireAuth, type AuthedRequest } from '../lib/auth';
import { roastedAfterFreezing } from '../lib/freezer';
import { toCoffee } from '../lib/rows';
import {
  changeBag,
  changeFreezer,
  changeSpares,
  clonesBy,
  coffeeFor,
  ownCoffee,
  pinCoffee,
  publicCoffees,
  shelfOf,
  type BagResult,
} from '../lib/coffees';
import {
  copyPhoto,
  deleteCoffee,
  readPhotoBody,
  removePhoto,
  retirePhotoUrl,
  setPhoto,
} from '../lib/photos';

export const coffeeRouter: Router = Router();

// The shared library. Anyone can browse it, signed in or not.
coffeeRouter.get('/public', optionalAuth, (req: AuthedRequest, res) => {
  res.json(
    publicCoffees(db, req.userId, {
      q: String(req.query.q ?? '').trim(),
      roast: String(req.query.roast ?? '').trim(),
      hideMine: req.query.hideMine === '1',
    }),
  );
});

coffeeRouter.get('/:id', optionalAuth, (req: AuthedRequest, res) => {
  const coffee = coffeeFor(db, String(req.params.id), req.userId);
  if (!coffee) {
    res.status(404).json({ error: 'Coffee not found' });
    return;
  }
  res.json(coffee);
});

coffeeRouter.use(requireAuth);

coffeeRouter.get('/', (req: AuthedRequest, res) => {
  res.json(shelfOf(db, req.userId!));
});

function writeCoffee(
  cid: string,
  ownerId: string,
  data: CoffeeInput,
  clonedFromId: string | null,
  createdAt: string,
) {
  db.prepare(
    `INSERT INTO coffees (id, owner_id, name, roaster, origin, region, producer, varietal, process,
       roast_level, altitude_masl, roast_date, tasting_notes, url, notes, is_public, cloned_from_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    cid,
    ownerId,
    data.name,
    data.roaster,
    data.origin ?? null,
    data.region ?? null,
    data.producer ?? null,
    data.varietal ?? null,
    data.process ?? null,
    data.roastLevel ?? null,
    data.altitudeMasl ?? null,
    data.roastDate ?? null,
    JSON.stringify(data.tastingNotes ?? []),
    data.url || null,
    data.notes ?? null,
    bool(data.isPublic),
    clonedFromId,
    createdAt,
  );
}

coffeeRouter.post('/', (req: AuthedRequest, res) => {
  const parsed = coffeeInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid coffee' });
    return;
  }
  const cid = id('cof');
  writeCoffee(cid, req.userId!, parsed.data, null, nowIso());
  res.status(201).json(ownCoffee(db, cid));
});

coffeeRouter.patch('/:id', (req: AuthedRequest, res) => {
  const existing = db
    .prepare('SELECT * FROM coffees WHERE id = ? AND owner_id = ?')
    .get(req.params.id, req.userId!);
  if (!existing) {
    res.status(404).json({ error: 'Coffee not found' });
    return;
  }
  const parsed = coffeeInputSchema.safeParse({ ...toCoffee(existing), ...req.body });
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid coffee' });
    return;
  }
  const d = parsed.data;
  // Only a changed date, so a coffee already saved this way can still be edited.
  if (
    d.roastDate &&
    d.roastDate !== existing.roast_date &&
    roastedAfterFreezing(db, req.params.id, d.roastDate)
  ) {
    res.status(400).json({ error: "Roast date can't be after the freeze date" });
    return;
  }
  db.prepare(
    `UPDATE coffees SET name=?, roaster=?, origin=?, region=?, producer=?, varietal=?, process=?,
       roast_level=?, altitude_masl=?, roast_date=?, tasting_notes=?, url=?, notes=?, is_public=?
     WHERE id=? AND owner_id=?`,
  ).run(
    d.name,
    d.roaster,
    d.origin ?? null,
    d.region ?? null,
    d.producer ?? null,
    d.varietal ?? null,
    d.process ?? null,
    d.roastLevel ?? null,
    d.altitudeMasl ?? null,
    d.roastDate ?? null,
    JSON.stringify(d.tastingNotes ?? []),
    d.url || null,
    d.notes ?? null,
    bool(d.isPublic),
    req.params.id,
    req.userId!,
  );
  // Going private: the photo URL Explore handed out stops working.
  if (existing.is_public && !d.isPublic) retirePhotoUrl(db, String(req.params.id));
  res.json(ownCoffee(db, String(req.params.id)));
});

coffeeRouter.delete('/:id', (req: AuthedRequest, res) => {
  deleteCoffee(db, String(req.params.id), req.userId!);
  res.status(204).end();
});

// Pin a coffee to the top of my shelf, or unpin it. Mine only.
function pin(pinned: boolean) {
  return (req: AuthedRequest, res: Response) => {
    const coffee = pinCoffee(db, String(req.params.id), req.userId!, pinned, nowIso());
    if (!coffee) {
      res.status(404).json({ error: 'Coffee not found' });
      return;
    }
    res.json(coffee);
  };
}
coffeeRouter.put('/:id/pin', pin(true));
coffeeRouter.delete('/:id/pin', pin(false));

function bagResult(res: Response, result: BagResult) {
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json(result.coffee);
}

coffeeRouter.put('/:id/finish', (req: AuthedRequest, res) =>
  bagResult(res, changeBag(db, String(req.params.id), req.userId!, { kind: 'finish' }, nowIso())),
);
coffeeRouter.delete('/:id/finish', (req: AuthedRequest, res) =>
  bagResult(res, changeBag(db, String(req.params.id), req.userId!, { kind: 'reopen' }, nowIso())),
);

coffeeRouter.post('/:id/bags', (req: AuthedRequest, res) => {
  const parsed = newBagSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid bag' });
    return;
  }
  const { roastDate, spareId, thawedOn } = parsed.data;
  const next = spareId ? { spareId, thawedOn: thawedOn ?? null } : { roastDate: roastDate ?? null };
  bagResult(
    res,
    changeBag(db, String(req.params.id), req.userId!, { kind: 'start', next }, nowIso()),
  );
});

coffeeRouter.post('/:id/spares', (req: AuthedRequest, res) => {
  const parsed = spareBagSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid bag' });
    return;
  }
  const spare = {
    roastDate: parsed.data.roastDate ?? null,
    frozenOn: parsed.data.frozenOn ?? null,
  };
  bagResult(
    res,
    changeSpares(db, String(req.params.id), req.userId!, { kind: 'add', spare }, nowIso()),
  );
});

coffeeRouter.delete('/:id/spares/:spareId', (req: AuthedRequest, res) => {
  const action = { kind: 'remove', spareId: String(req.params.spareId) } as const;
  bagResult(res, changeSpares(db, String(req.params.id), req.userId!, action, nowIso()));
});

// Under /spares/:spareId they target a spare. Dates are the client's local calendar days.
const FREEZER = ['/:id/freezer', '/:id/spares/:spareId/freezer'];
const spareOf = (req: AuthedRequest) => (req.params.spareId ? String(req.params.spareId) : null);

coffeeRouter.post(FREEZER, (req: AuthedRequest, res) => {
  const parsed = freezeBagSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid date' });
    return;
  }
  const action = { kind: 'freeze', frozenOn: parsed.data.frozenOn } as const;
  bagResult(res, changeFreezer(db, String(req.params.id), req.userId!, action, spareOf(req)));
});

coffeeRouter.put(
  FREEZER.map((p) => `${p}/out`),
  (req: AuthedRequest, res) => {
    const parsed = takeOutBagSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid date' });
      return;
    }
    const action = { kind: 'takeOut', thawedOn: parsed.data.thawedOn } as const;
    bagResult(res, changeFreezer(db, String(req.params.id), req.userId!, action, spareOf(req)));
  },
);

coffeeRouter.patch(
  FREEZER.map((p) => `${p}/:stintId`),
  (req: AuthedRequest, res) => {
    const parsed = freezerStintSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid dates' });
      return;
    }
    const action = {
      kind: 'correct',
      stintId: String(req.params.stintId),
      ...parsed.data,
    } as const;
    bagResult(res, changeFreezer(db, String(req.params.id), req.userId!, action, spareOf(req)));
  },
);

coffeeRouter.delete(
  FREEZER.map((p) => `${p}/:stintId`),
  (req: AuthedRequest, res) => {
    const action = { kind: 'remove', stintId: String(req.params.stintId) } as const;
    bagResult(res, changeFreezer(db, String(req.params.id), req.userId!, action, spareOf(req)));
  },
);

// The bag's photo, as the raw image bytes (see readPhotoBody).
coffeeRouter.put('/:id/photo', ...readPhotoBody, (req: AuthedRequest, res) => {
  if (!setPhoto(db, String(req.params.id), req.userId!, res.locals.photo, nowIso())) {
    res.status(404).json({ error: 'Coffee not found' });
    return;
  }
  res.json(ownCoffee(db, String(req.params.id)));
});

coffeeRouter.delete('/:id/photo', (req: AuthedRequest, res) => {
  if (!removePhoto(db, String(req.params.id), req.userId!)) {
    res.status(404).json({ error: 'Coffee not found' });
    return;
  }
  res.json(ownCoffee(db, String(req.params.id)));
});

// Copy someone else's published bag onto my shelf, private by default.
coffeeRouter.post('/:id/clone', (req: AuthedRequest, res) => {
  const src = db.prepare('SELECT * FROM coffees WHERE id = ?').get(req.params.id);
  if (!src || (!src.is_public && src.owner_id !== req.userId)) {
    res.status(404).json({ error: 'Coffee not found' });
    return;
  }
  if (clonesBy(db, req.userId!).has(req.params.id)) {
    res.status(409).json({ error: 'You have already cloned this coffee.' });
    return;
  }
  const cid = id('cof');
  // One transaction, or a half-failed clone exists without its photo and a retry adds a second.
  db.exec('BEGIN');
  try {
    writeCoffee(
      cid,
      req.userId!,
      { ...toCoffee(src), isPublic: false, roastDate: null },
      req.params.id,
      nowIso(),
    );
    copyPhoto(db, req.params.id, cid, nowIso());
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  res.status(201).json(ownCoffee(db, cid));
});
