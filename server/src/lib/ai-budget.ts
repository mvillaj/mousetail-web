import { db, id, nowIso } from './db.ts';
import { logger } from './logger.ts';

// USD per million tokens for AI_MODEL; rates differ by model, so revisit when it changes.
const USD_PER_MTOK = { input: 2, output: 10, cached: 0.1 } as const;

// The subset of Anthropic's usage object we bill on.
export interface ModelUsage {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

export function costOf(usage: ModelUsage): number {
  const input = usage.input_tokens ?? 0;
  const output = usage.output_tokens ?? 0;
  const cached = usage.cache_read_input_tokens ?? 0;
  return (
    (input * USD_PER_MTOK.input + output * USD_PER_MTOK.output + cached * USD_PER_MTOK.cached) /
    1_000_000
  );
}

const num = (raw: string | undefined, fallback: number) => {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

// Deliberately low defaults: an unset ceiling is the failure being guarded against.
const userDailyCapUsd = () => num(process.env.AI_USER_DAILY_USD, 1);
const globalDailyCapUsd = () => num(process.env.AI_GLOBAL_DAILY_USD, 5);

const today = () => nowIso().slice(0, 10);

function spend(day: string, userId?: string): number {
  const row = userId
    ? (db
        .prepare(
          'SELECT COALESCE(SUM(cost_usd), 0) AS total FROM ai_usage WHERE day = ? AND user_id = ?',
        )
        .get(day, userId) as { total: number })
    : (db
        .prepare('SELECT COALESCE(SUM(cost_usd), 0) AS total FROM ai_usage WHERE day = ?')
        .get(day) as { total: number });
  return row.total ?? 0;
}

// `false` disables both model routes without a redeploy.
export function aiDisabledByFlag(): boolean {
  const row = db.prepare("SELECT value FROM app_flags WHERE key = 'ai_enabled'").get() as
    { value: string } | undefined;
  return row?.value === 'false';
}

// Checked before the call so money isn't spent; the day's last call may overshoot by one call's cost.
export function budgetRefusal(userId: string): string | null {
  if (aiDisabledByFlag()) {
    return 'The model-backed features are switched off right now.';
  }
  const day = today();
  if (spend(day, userId) >= userDailyCapUsd()) {
    return 'You have used your model budget for today. It resets at midnight UTC.';
  }
  if (spend(day) >= globalDailyCapUsd()) {
    return 'The daily model budget for this instance is used up. It resets at midnight UTC.';
  }
  return null;
}

// Never throws: a metering failure must not turn a good response into an error.
export function recordUsage(
  userId: string,
  route: string,
  model: string,
  usage: ModelUsage | null | undefined,
): void {
  if (!usage) return;
  try {
    db.prepare(
      `INSERT INTO ai_usage (id, user_id, day, route, model, input_tokens, output_tokens, cached_tokens, cost_usd, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id('aiu'),
      userId,
      today(),
      route,
      model,
      usage.input_tokens ?? 0,
      usage.output_tokens ?? 0,
      usage.cache_read_input_tokens ?? 0,
      costOf(usage),
      nowIso(),
    );
  } catch (err) {
    logger.error({ err }, 'Failed to record model usage');
  }
}
