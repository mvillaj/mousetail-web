import { Router, type Response } from 'express';
import { z } from 'zod';
import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema';
import {
  PROCESS_VALUES,
  ROAST_VALUES,
  coffeeExtractionSchema,
  suggestProfileRequestSchema,
  type AiStatus,
} from '@brewlab/shared';
import { db, id } from '../lib/db';
import { asUrl, fetchPageText } from '../lib/page-text';
import { requireAuth, type AuthedRequest } from '../lib/auth';
import { UPSTREAM_FAILED } from '../lib/http';
import { aiLimiter } from '../lib/limits';
import { budgetRefusal, recordUsage } from '../lib/ai-budget';
import { OWNER_COLUMNS, toCoffee } from '../lib/rows';
import { suggestProfile } from '../lib/suggest';
import { tempUnitOf } from '../lib/temp-unit';
import {
  AI_EFFORT,
  AI_FALLBACK,
  AI_MODEL,
  aiClient,
  aiEnabled,
  aiUnavailableReason,
  isOutOfCredit,
} from '../lib/ai';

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

// Structured outputs need every property `required` and `additionalProperties: false`, so nullables are type unions. Mirrors packages/shared/src/ai.ts.

const COFFEE_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    roaster: { type: 'string' },
    origin: { type: ['string', 'null'] },
    region: { type: ['string', 'null'] },
    producer: { type: ['string', 'null'] },
    varietal: { type: ['string', 'null'] },
    process: { type: ['string', 'null'], enum: [...PROCESS_VALUES, null] },
    roastLevel: { type: ['string', 'null'], enum: [...ROAST_VALUES, null] },
    altitudeMasl: { type: ['number', 'null'] },
    tastingNotes: { type: 'array', items: { type: 'string' } },
    notFound: { type: 'array', items: { type: 'string' } },
    derived: { type: 'array', items: { type: 'string' } },
  },
  required: [
    'name',
    'roaster',
    'origin',
    'region',
    'producer',
    'varietal',
    'process',
    'roastLevel',
    'altitudeMasl',
    'tastingNotes',
    'notFound',
    'derived',
  ],
  additionalProperties: false,
} as const;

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

  try {
    const response = await aiClient().beta.messages.parse({
      ...AI_FALLBACK,
      model: AI_MODEL,
      max_tokens: 4000,
      system:
        'You read coffee packaging and roaster product copy and pull out the facts for one ' +
        'bag of coffee.\n\n' +
        'The text may come from a shop page that mentions other coffees in passing. When a ' +
        '"Product:" line is present, that is the bag being described -- ignore any other ' +
        'coffee, origin or price on the page.\n\n' +
        'Record what the text states. If a field is not stated, return null and add its ' +
        'name to notFound. Do not infer a roast level from tasting notes, or a process from ' +
        'a flavour description.\n\n' +
        'One exception: if the text names a place you recognise as a coffee-growing region ' +
        'but not its country, you may complete it -- "San Adolfo" is in Huila, Colombia -- ' +
        'putting the country in origin and the locality in region. List every field you ' +
        'filled this way in derived, so the user knows which came from the page and which ' +
        'came from you.\n\n' +
        "Tasting notes should be the roaster's own short descriptors, lowercased, without " +
        'commentary.',
      messages: [{ role: 'user', content: source }],
      output_config: { effort: AI_EFFORT, format: jsonSchemaOutputFormat(COFFEE_SCHEMA) },
    });

    recordUsage(req.userId!, 'extract-coffee', response.model, response.usage);

    const check = coffeeExtractionSchema.safeParse(response.parsed_output);
    if (!check.success) {
      res.status(UPSTREAM_FAILED).json({ error: 'Could not read that as a coffee.' });
      return;
    }
    res.json(check.data);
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
    .get(req.params.coffeeId, req.userId!) as any;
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
