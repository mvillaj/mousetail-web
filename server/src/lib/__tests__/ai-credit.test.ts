import assert from 'node:assert/strict';
import { test } from 'node:test';
import Anthropic from '@anthropic-ai/sdk';
import { isOutOfCredit } from '../ai.ts';

// Guards against a classifier that never fires, found only when the credit runs out.
const permissionDenied = (type: 'billing_error' | 'permission_error') =>
  new Anthropic.PermissionDeniedError(403, {}, `403 ${type}`, new Headers(), type);

test('an exhausted balance is recognised', () => {
  assert.equal(isOutOfCredit(permissionDenied('billing_error')), true);
});

test('a 403 that is really a bad key is not mistaken for it', () => {
  // Same 403, different meaning: a wrong key is not a billing problem.
  assert.equal(isOutOfCredit(permissionDenied('permission_error')), false);
});

test('ordinary failures are left alone', () => {
  assert.equal(isOutOfCredit(new Error('socket hang up')), false);
  assert.equal(isOutOfCredit(null), false);
  assert.equal(isOutOfCredit(undefined), false);
});
