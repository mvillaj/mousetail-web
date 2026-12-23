import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { runMigrations } from '../migrate.ts';
import { saveTempUnit, tempUnitOf } from '../temp-unit.ts';

function bench() {
  const db = new DatabaseSync(':memory:');
  runMigrations(db);
  for (const user of ['usr_me', 'usr_them']) {
    db.prepare('INSERT INTO users (id, email, display_name, created_at) VALUES (?, ?, ?, ?)').run(
      user,
      `${user}@example.com`,
      user,
      '2026-01-01',
    );
  }
  return db;
}

test('everyone starts on °F, and a choice changes only their own account', () => {
  const db = bench();
  assert.equal(tempUnitOf(db, 'usr_me'), 'F');
  assert.equal(saveTempUnit(db, 'usr_me', { tempUnit: 'C' }), true);
  assert.equal(tempUnitOf(db, 'usr_me'), 'C');
  assert.equal(tempUnitOf(db, 'usr_them'), 'F');
});

test('an unknown unit is refused and nothing is written', () => {
  const db = bench();
  saveTempUnit(db, 'usr_me', { tempUnit: 'C' });
  for (const body of [{ tempUnit: 'K' }, {}, undefined]) {
    assert.equal(saveTempUnit(db, 'usr_me', body), false);
  }
  assert.equal(tempUnitOf(db, 'usr_me'), 'C');
});
