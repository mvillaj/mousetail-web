import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ANONYMOUS_BREWER, initials, publicName, usernameProblem } from '../identity.ts';
import { publicIdentitySchema } from '../schemas.ts';

const ada = { realName: 'Ada Lovelace', username: null, showRealName: false };

test('with no username, others see initials, never the real name', () => {
  assert.equal(publicName(ada), 'A.L.');
});

test('a username replaces the initials', () => {
  assert.equal(publicName({ ...ada, username: 'countess' }), 'countess');
});

test('the real name shows only when opted in, even over a username', () => {
  assert.equal(publicName({ ...ada, showRealName: true }), 'Ada Lovelace');
  assert.equal(publicName({ ...ada, username: 'countess', showRealName: true }), 'Ada Lovelace');
});

test('without a real name or username, others see a generic label, never anything from the email', () => {
  const emailOnly = { realName: null, username: null, showRealName: false };
  assert.equal(publicName(emailOnly), ANONYMOUS_BREWER);
  assert.equal(publicName({ ...emailOnly, showRealName: true }), ANONYMOUS_BREWER);
  assert.equal(publicName({ ...emailOnly, username: 'countess' }), 'countess');
});

test('initials take one letter per word, uppercased, and cope with odd spacing', () => {
  assert.equal(initials('ada'), 'A.');
  assert.equal(initials('  mary   ann smith '), 'M.A.S.');
  assert.equal(initials('Émile Zola'), 'É.Z.');
  assert.equal(initials(''), '');
});

test('the identity schema trims, treats empty as no username, and rejects bad ones', () => {
  const parse = (username: string | null) =>
    publicIdentitySchema.safeParse({ username, showRealName: false });
  assert.equal(parse('  countess ').data?.username, 'countess');
  assert.equal(parse('   ').data?.username, null);
  assert.equal(parse(null).data?.username, null);
  assert.equal(parse('ab').success, false);
  assert.equal(parse('a'.repeat(31)).success, false);
  assert.equal(parse('has space').success, false);
  assert.equal(parse('ada@home').success, false);
  assert.equal(parse('A.L.').success, false);
  assert.equal(publicIdentitySchema.safeParse({ username: 'countess' }).success, false);
});

test('usernames that could pass for initials, the app, or nothing at all are refused', () => {
  assert.equal(usernameProblem('countess'), null);
  assert.equal(usernameProblem('ada.lovelace'), null);
  assert.equal(usernameProblem('a.l.x9'), null);
  assert.match(usernameProblem('A.L.') ?? '', /initials/);
  assert.match(usernameProblem('a.b.c') ?? '', /initials/);
  assert.match(usernameProblem('...') ?? '', /letter or number/);
  assert.match(usernameProblem('___') ?? '', /letter or number/);
  assert.match(usernameProblem('MouseTail') ?? '', /reserved/);
  assert.match(usernameProblem('Admin') ?? '', /reserved/);
});
