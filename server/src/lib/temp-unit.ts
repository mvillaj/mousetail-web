import type { DatabaseSync } from 'node:sqlite';
import { DEFAULT_TEMP_UNIT, tempUnitSchema, type TempUnit } from '@brewlab/shared';

export function tempUnitOf(db: DatabaseSync, userId: string): TempUnit {
  const row = db.prepare('SELECT temp_unit FROM users WHERE id = ?').get(userId) as
    { temp_unit: TempUnit } | undefined;
  return row?.temp_unit ?? DEFAULT_TEMP_UNIT;
}

// False when the body doesn't name a unit we know; nothing is written then.
export function saveTempUnit(db: DatabaseSync, userId: string, body: unknown): boolean {
  const parsed = tempUnitSchema.safeParse(body);
  if (!parsed.success) return false;
  db.prepare('UPDATE users SET temp_unit = ? WHERE id = ?').run(parsed.data.tempUnit, userId);
  return true;
}
