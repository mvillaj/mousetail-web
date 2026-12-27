import { Router, type Response } from 'express';
import { z } from 'zod';
import { suggestProfileRequestSchema, type AiStatus } from '@brewlab/shared';
import { db, id } from '../lib/db';
import { asUrl, fetchPageText } from '../lib/page-text';
import { requireAuth, type AuthedRequest } from '../lib/auth';
import { UPSTREAM_FAILED } from '../lib/http';
import { aiLimiter } from '../lib/limits';
import { budgetRefusal, recordUsage } from '../lib/ai-budget';
import { extractCoffee, type BagSource } from '../lib/extract';
import { readPhotoBody } from '../lib/photos';
import { OWNER_COLUMNS, toCoffee } from '../lib/rows';
import { suggestProfile } from '../lib/suggest';
import { tempUnitOf } from '../lib/temp-unit';
import { aiEnabled, aiUnavailableReason, isOutOfCredit } from '../lib/ai';

export const aiRouter: Router = Router();

// Public: the client needs this before it renders either control.
aiRouter.get('/status', (_req, res) => {
  const status: AiStatus = { enabled: aiEnabled(), reason: aiUnavailableReason() };
  res.json(status);
});

aiRouter.use(requireAuth);
// After requireAuth so the limiter keys on the user rather than the address.
aiRouter.use(aiLimiter);

// Returns true when the request has already been answered.
function unavailable(res: Response): boolean {
  if (aiEnabled()) return false;
  res.status(503).json({ error: aiUnavailableReason() });
  return true;
}

// Both gates before the call: missing key and spent budget.
function blocked(req: AuthedRequest, res: Response): boolean {
  if (unavailable(res)) return true;
  const refusal = budgetRefusal(req.userId!);
  if (refusal) {
    res.status(429).json({ error: refusal });
    return true;
  }
  return false;
}

async function answerExtraction(
  req: AuthedRequest,
  res: Response,
  route: string,
  source: BagSource,
): Promise<void> {
  try {
    const outcome = await extractCoffee(source);
    recordUsage(req.userId!, route, outcome.model, outcome.usage);
    if (!outcome.ok) {
      res.status(UPSTREAM_FAILED).json({ error: outcome.error });
      return;
    }
    res.json(outcome.extraction);
  } catch (err) {
    if (isOutOfCredit(err)) {
      req.log.error({ err }, 'Anthropic credit exhausted');
      res.status(503).json({
        error: 'The model features are unavailable: the Anthropic account is out of credit.',
      });
      return;
    }
    req.log.warn({ err }, 'Anthropic request failed');
    res.status(UPSTREAM_FAILED).json({ error: (err as Error).message });
  }
}

const extractInput = z.object({ text: z.string().min(10).max(8000) });

aiRouter.post('/extract-coffee', async (req: AuthedRequest, res) => {
  if (blocked(req, res)) return;
  const parsed = extractInput.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Paste a bit more text than that.' });
    return;
  }

  // Read a pasted link's page rather than make the model guess from the URL.
  let source = parsed.data.text;
  const link = asUrl(source);
  if (link) {
    try {
      source = await fetchPageText(link);
    } catch (err) {
      res
        .status(UPSTREAM_FAILED)
        .json({ error: `Could not read that page: ${(err as Error).message}` });
      return;
    }
  }

  await answerExtraction(req, res, 'extract-coffee', { kind: 'text', text: source });
});

// The photo is read and dropped, never stored; saving the coffee uploads its own copy.
aiRouter.post('/extract-coffee-photo', ...readPhotoBody, async (req: AuthedRequest, res) => {
  if (blocked(req, res)) return;
  await answerExtraction(req, res, 'extract-coffee-photo', {
    kind: 'photo',
    ...res.locals.photo,
  });
});

aiRouter.post('/suggest-profile/:coffeeId', async (req: AuthedRequest, res) => {
  const body = suggestProfileRequestSchema.safeParse(req.body ?? {});
  if (!body.success) {
    res.status(400).json({ error: body.error.issues[0]?.message ?? 'Invalid request' });
    return;
  }
  if (blocked(req, res)) return;
  const row = db
    .prepare(
      `SELECT c.*, ${OWNER_COLUMNS} FROM coffees c
       JOIN users u ON u.id = c.owner_id
       WHERE c.id = ? AND (c.owner_id = ? OR c.is_public = 1)`,
    )
    .get(req.params.coffeeId, req.userId!);
  if (!row) {
    res.status(404).json({ error: 'Coffee not found' });
    return;
  }
  const coffee = toCoffee(row);

  try {
    const outcome = await suggestProfile(
      coffee,
      body.data.goal,
      (i) => `sug${i}_${id('stg')}`,
      tempUnitOf(db, req.userId!),
    );
    recordUsage(req.userId!, 'suggest-profile', outcome.model, outcome.usage);
    if (!outcome.ok) {
      if (outcome.detail) req.log.warn({ detail: outcome.detail }, 'Suggested profile rejected');
      res.status(UPSTREAM_FAILED).json({ error: outcome.error });
      return;
    }
    res.json(outcome.suggestion);
  } catch (err) {
    if (isOutOfCredit(err)) {
      req.log.error({ err }, 'Anthropic credit exhausted');
      res.status(503).json({
        error: 'The model features are unavailable: the Anthropic account is out of credit.',
      });
      return;
    }
    req.log.warn({ err }, 'Anthropic request failed');
    res.status(UPSTREAM_FAILED).json({ error: (err as Error).message });
  }
});
