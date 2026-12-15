#!/usr/bin/env node
// Read-only route discovery: `FELLOW_EMAIL=… FELLOW_PASSWORD=… node scripts/fellow-discover.mjs`. A 403 "Invalid key=value pair" means the route isn't mapped.

import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST =
  process.env.FELLOW_API_HOST ?? 'https://l8qtmnc692.execute-api.us-west-2.amazonaws.com';
const STAGE = process.env.FELLOW_API_STAGE ?? '/v1';
const USER_AGENT = process.env.FELLOW_USER_AGENT ?? 'Fellow/5 CFNetwork/1568.300.101 Darwin/24.2.0';

const email = process.argv[2] ?? process.env.FELLOW_EMAIL;
const password = process.argv[3] ?? process.env.FELLOW_PASSWORD;
if (!email || !password) {
  console.error('Usage: FELLOW_EMAIL=… FELLOW_PASSWORD=… node scripts/fellow-discover.mjs');
  process.exit(1);
}

const dim = (s) => `\x1b[2m${s}\x1b[0m`;
const bold = (s) => `\x1b[1m${s}\x1b[0m`;
const green = (s) => `\x1b[32m${s}\x1b[0m`;
const amber = (s) => `\x1b[33m${s}\x1b[0m`;

// Fellow's error bodies can echo the account or its tokens: keys like these are masked, and the rest
// is printed as escaped JSON.
const SECRET_KEY = /token|secret|password|email|authorization|cookie|session/i;
const redacted = (body) =>
  JSON.stringify(body, (key, value) => (SECRET_KEY.test(key) ? '[redacted]' : value), 2);

let token = null;

// GET an absolute URL and classify it with the oracle above.
async function probe(url) {
  let res, body;
  try {
    res = await fetch(url, {
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': USER_AGENT,
        Authorization: `Bearer ${token}`,
      },
    });
  } catch (err) {
    return { url, status: 0, mapped: null, note: `network: ${err.message}` };
  }
  const text = await res.text();
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }

  // 403 "Invalid key=value pair" or "Missing Authentication Token": route not mapped. 403 "Forbidden": the stage doesn't exist.
  const gatewayReject =
    res.status === 403 &&
    typeof body?.message === 'string' &&
    body.message.includes('Invalid key=value pair');
  const missingAuth = res.status === 403 && body?.message === 'Missing Authentication Token';
  const noStage = res.status === 403 && body?.message === 'Forbidden';
  const mapped = !(gatewayReject || missingAuth || noStage);

  const note = noStage
    ? 'no such stage'
    : !mapped
      ? 'no such route'
      : res.ok
        ? Array.isArray(body)
          ? `${body.length} item(s)`
          : 'object'
        : typeof body?.message === 'string'
          ? body.message
          : String(body).slice(0, 70);

  return { url, status: res.status, mapped, note, body: mapped && res.ok ? body : undefined };
}

function report(rows) {
  for (const r of rows) {
    const path = r.url.replace(HOST, '');
    const flag =
      r.mapped === null ? '?' : r.mapped ? (r.status < 300 ? green('✓') : amber('•')) : dim('·');
    console.log(`  ${flag} ${String(r.status).padEnd(4)} ${path.padEnd(62)} ${dim(r.note)}`);
  }
}

const loginRes = await fetch(`${HOST}${STAGE}/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
  body: JSON.stringify({ email, password }),
});
const loginBody = await loginRes.json().catch(() => null);
if (!loginRes.ok || !loginBody?.accessToken) {
  console.error(`✗ Login failed (${loginRes.status})`, redacted(loginBody));
  process.exit(1);
}
token = loginBody.accessToken;
console.log(`✓ Signed in as ${bold(email)}`);

// Pull the device list so the sweep uses real ids rather than hardcoded ones.
const list = await probe(`${HOST}${STAGE}/devices?dataType=real`);
const devices = Array.isArray(list.body) ? list.body : [];
const es1 = devices.find((d) => String(d.id).startsWith('FS_'));
const aiden = devices.find((d) => String(d.id).startsWith('FB_'));
if (!es1) {
  console.error('✗ No FS_ device on this account — nothing to discover.');
  process.exit(1);
}
console.log(dim(`  ES1   ${es1.id}  serial ${es1.serialNumber}`));
console.log(dim(`  Aiden ${aiden?.id ?? '(none)'}`));

const output = { probedAt: new Date().toISOString(), host: HOST, stage: STAGE, sections: {} };

// Both routes are known-mapped for the Aiden, so a 200 here means the ES1 id was wrong.
const uuid = es1.id.replace(/^FS_/, '');
const idVariants = [
  [es1.id, 'FS_ id as listed (baseline)'],
  [uuid, 'bare uuid'],
  [es1.id.toLowerCase(), 'lowercased'],
  [`FS_${uuid.toUpperCase()}`, 'uppercase uuid'],
  [String(es1.serialNumber), 'serial number'],
  [`FS_${es1.serialNumber}`, 'FS_ + serial'],
  [encodeURIComponent(es1.id), 'url-encoded'],
];

console.log(
  `\n${bold('1. ES1 identifier variants')} ${dim('(against routes that work for the Aiden)')}`,
);
const section1 = [];
for (const [id, label] of idVariants) {
  for (const suffix of ['', '/profiles']) {
    const r = await probe(`${HOST}${STAGE}/devices/${id}${suffix}`);
    section1.push({ ...r, label });
  }
}
report(section1);
output.sections.identifierVariants = section1;

// Against the Aiden, so a 404 means no such sub-resource rather than no such device.
console.log(`\n${bold('2. Device sub-resources')} ${dim('(probed on the Aiden, which resolves)')}`);
const subResources = [
  'profiles',
  'schedules',
  'settings',
  'state',
  'shadow',
  'config',
  'configuration',
  'shots',
  'brews',
  'history',
  'stats',
  'telemetry',
  'commands',
  'actions',
  'presets',
  'recipes',
  'espresso-profiles',
  'shot-profiles',
  'espresso',
  'firmware',
  'notifications',
];
const section2 = [];
for (const sub of subResources) {
  section2.push(await probe(`${HOST}${STAGE}/devices/${aiden?.id ?? es1.id}/${sub}`));
}
report(section2);
output.sections.subResources = section2;

console.log(`\n${bold('3. Top-level collections')}`);
const collections = [
  'devices',
  'device',
  'users',
  'users/me',
  'me',
  'account',
  'accounts',
  'profiles',
  'espresso-profiles',
  'shot-profiles',
  'shared',
  'drops',
  'coffees',
  'espresso',
  'es1',
  'machines',
  'brewers',
  'grinders',
  'schedules',
  'shots',
  'firmware',
];
const section3 = [];
for (const c of collections) {
  section3.push(await probe(`${HOST}${STAGE}/${c}`));
}
report(section3);
output.sections.collections = section3;

// A newer API version is where the ES1 would show up.
console.log(`\n${bold('4. Other API stages')} ${dim('(same gateway host)')}`);
const section4 = [];
for (const stage of ['/v2', '/v3', '/beta', '/espresso/v1']) {
  for (const path of [
    '/devices?dataType=real',
    `/devices/${es1.id}`,
    `/devices/${es1.id}/profiles`,
  ]) {
    section4.push(await probe(`${HOST}${stage}${path}`));
  }
}
report(section4);
output.sections.otherStages = section4;

// /v2 is a real stage that may carry routes /v1 never got; sweep it rather than assume it mirrors /v1.
console.log(`\n${bold('5. Other live stages, full surface')}`);
const section5 = [];
for (const stage of ['/v2']) {
  const alive = await probe(`${HOST}${stage}/devices`);
  if (!alive.mapped) {
    console.log(dim(`  ${stage} is not a live stage — skipping`));
    continue;
  }
  for (const sub of subResources) {
    section5.push(await probe(`${HOST}${stage}/devices/${aiden?.id ?? es1.id}/${sub}`));
    section5.push(await probe(`${HOST}${stage}/devices/${es1.id}/${sub}`));
  }
  for (const c of collections) {
    section5.push(await probe(`${HOST}${stage}/${c}`));
  }
}
report(section5.filter((r) => r.mapped));
console.log(dim(`  (${section5.filter((r) => !r.mapped).length} unmapped paths hidden)`));
output.sections.otherStagesFull = section5;

const outPath = resolve(dirname(fileURLToPath(import.meta.url)), 'fellow-discover-output.json');
writeFileSync(outPath, JSON.stringify(output, null, 2));

const hits = [...section1, ...section2, ...section3, ...section4, ...section5].filter(
  (r) => r.mapped && r.status < 300,
);
console.log(
  `\n${bold('Reachable:')} ${hits.length ? hits.map((h) => h.url.replace(HOST, '')).join('\n           ') : dim('nothing new')}`,
);
console.log(dim(`\nFull dump → ${outPath}\n`));
