import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lookup } from 'node:dns';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo, LookupFunction } from 'node:net';
import { gzipSync } from 'node:zlib';
import {
  extractReadable,
  fetchPageText,
  fetchPageTextWith,
  isPrivate,
  publicOnlyLookup,
  type FetchOptions,
} from '../page-text.ts';
import { asUrl } from '../../../../packages/shared/src/url.ts';

// Shaped after a real Shopify page whose nav and recommendations mention Colombia; none of it is the coffee's origin.
const SHOP_PAGE = `<!doctype html><html><head><title>Outpost</title>
<script type="application/ld+json">
{"@context":"https://schema.org","@type":"ProductGroup","name":"Outpost Coffee",
 "brand":{"@type":"Brand","name":"PERC COFFEE"},
 "description":"<p>Notes of graham cracker &amp; marshmallow.</p>"}
</script>
<style>.x{color:red}</style></head>
<body>
<nav><a href="/a">Colombia Wilder Lazo Sidra</a><a href="/b">Ethiopia Chelchele</a></nav>
<header class="header__inner"><a>Colombia Nestor Lasso</a></header>
<main>
  <h1>Outpost Coffee</h1>
  <div>ORIGIN</div><div>San Adolfo</div>
  <div>ELEVATION</div><div>1700 MASL</div>
  <div>VARIETY</div><div>Caturra</div>
  <div>PROCESS</div><div>Adv Washed</div>
  <p>Jhon Rodriguez produces this at his farm, Rio Negro.</p>
  <h2>MORE STUFF</h2>
  <a>Colombia Franky Hoyos Adv Washed</a>
  <a>Colombia Diego Bermudez Castillo</a>
</main>
<footer><a>Colombia Young Producers</a></footer>
</body></html>`;

test('the product spec block survives extraction', () => {
  const t = extractReadable(SHOP_PAGE);
  for (const fact of ['San Adolfo', '1700 MASL', 'Caturra', 'Adv Washed', 'Rio Negro']) {
    assert.ok(t.includes(fact), `expected to keep "${fact}"`);
  }
});

test('structured product data leads, so the right bag is named first', () => {
  const t = extractReadable(SHOP_PAGE);
  assert.ok(t.startsWith('Product: Outpost Coffee'), t.slice(0, 60));
  assert.ok(t.includes('Brand: PERC COFFEE'), 'the roaster comes from the same block');
  assert.ok(t.includes('graham cracker & marshmallow'), 'entities decoded, tags stripped');
});

test('no other coffee from the page reaches the model', () => {
  const t = extractReadable(SHOP_PAGE);
  // Every Colombia mention belongs to another product.
  assert.equal(/colombia/i.test(t), false, `leaked: ${t}`);
  assert.equal(/Chelchele/i.test(t), false, 'nav must not survive');
});

test('script and style content never reaches the model', () => {
  const t = extractReadable(SHOP_PAGE);
  assert.equal(t.includes('color:red'), false);
  assert.equal(t.includes('@context'), false);
});

test('the extract is bounded', () => {
  const t = extractReadable(SHOP_PAGE, 120);
  assert.ok(t.length <= 120);
});

// A page is untrusted and up to 2 MB; markup built to make a pattern backtrack must not stall the server.
test('hostile markup is read in linear time', () => {
  for (const html of [
    '<a'.repeat(200_000),
    `<div class="${'a'.repeat(400_000)}`,
    '<nav role="navigation">x'.repeat(20_000),
  ]) {
    const started = performance.now();
    extractReadable(html);
    assert.ok(performance.now() - started < 500, `took too long on ${html.slice(0, 24)}…`);
  }
});

test('a labelled region is dropped up to its closing tag, and the rest kept', () => {
  const t = extractReadable(
    '<p>Before</p><div class="x site-nav">Other bag</div><div role="banner">Sale</div><p>After</p>',
  );
  assert.deepEqual(t.split('\n'), ['Before', 'After']);
});

test('a bare link is recognised, prose is not', () => {
  assert.equal(
    asUrl('https://perccoffee.com/products/outpost-coffee'),
    'https://perccoffee.com/products/outpost-coffee',
  );
  assert.equal(asUrl('  https://x.test/a?b=1  '), 'https://x.test/a?b=1');
  assert.equal(asUrl('Ethiopia Guji, washed heirloom'), null);
  assert.equal(
    asUrl('see https://x.test for details'),
    null,
    'prose mentioning a link is still prose',
  );
  assert.equal(asUrl('file:///etc/passwd'), null);
  assert.equal(asUrl('perccoffee.com/products/outpost'), null, 'no scheme, treat as text');
});

test('entities decode once, so an escaped entity stays text', () => {
  const t = extractReadable('<main><p>Write &amp;lt;b&amp;gt; for bold &amp; more</p></main>');
  assert.ok(t.includes('Write &lt;b&gt; for bold & more'), t);
  const u = extractReadable('<main><p>caf&#233; &rsquo;n&rsquo; &#8217;tis</p></main>');
  assert.ok(u.includes("café 'n' 'tis"), u);
});

test('entities in a structured product name and brand decode', () => {
  const t = extractReadable(
    '<script type="application/ld+json">{"@type":"Product","name":"Honey &amp; Fig","brand":{"name":"Ben &#38; Co"}}</script>',
  );
  assert.ok(t.includes('Product: Honey & Fig'), t);
  assert.ok(t.includes('Brand: Ben & Co'), t);
});

test('hex references decode, and references to no printable character are dropped', () => {
  const t = extractReadable(
    '<main><p>it&#x27;s caf&#xE9; a&#0;b&#55296;c&#x1F;d&#x110000;e</p></main>',
  );
  assert.ok(t.includes("it's café abcde"), JSON.stringify(t));
});

test('private, loopback and reserved addresses are refused in every spelling', () => {
  for (const ip of [
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:a9fe:a9fe',
    '64:ff9b::7f00:1',
    '64:ff9b:1::808:808', // local-use NAT64, even to a public address
    '::ffff:0:7f00:1', // IPv4-translated
    '2002:a9fe:a9fe::', // 6to4 wrapping 169.254.169.254
    '2002:c0a8:101::1', // 6to4 wrapping 192.168.1.1
    '2001:0:4136:e378:8000:63bf:3fff:fdd2', // Teredo
    '2001:db8::1',
    '100::1',
    'fec0::1',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1%en0',
    'ff02::1',
    'not-an-ip',
  ]) {
    assert.equal(isPrivate(ip), true, `${ip} should be private`);
  }
  for (const ip of [
    '8.8.8.8',
    '172.32.0.1',
    '1.1.1.1',
    '2606:4700:4700::1111',
    '::ffff:8.8.8.8',
    '64:ff9b::808:808',
    '2002:808:808::1', // 6to4 wrapping a public address
    '2001:4860:4860::8888', // in 2001::/16 but not Teredo
  ]) {
    assert.equal(isPrivate(ip), false, `${ip} should be public`);
  }
});

const lookupOf = (host: string) =>
  new Promise<unknown>((resolve, reject) =>
    publicOnlyLookup(host, { all: true }, (err, addresses) =>
      err ? reject(err) : resolve(addresses),
    ),
  );

test('the socket resolver refuses a private address, literal or resolved', async () => {
  await assert.rejects(lookupOf('127.0.0.1'), /private address/);
  await assert.rejects(lookupOf('[::ffff:7f00:1]'), /private address/);
  await assert.rejects(lookupOf('localhost'), /private address/);
  assert.deepEqual(await lookupOf('8.8.8.8'), [{ address: '8.8.8.8', family: 4 }]);
});

test('a page on this machine is never fetched', async () => {
  let hits = 0;
  const server = createServer((_req, res) => {
    hits++;
    res.end('<main>secret internal page with plenty of readable text in it</main>');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  try {
    await assert.rejects(fetchPageText(`http://127.0.0.1:${port}/`), /private address/);
    await assert.rejects(fetchPageText(`http://localhost:${port}/`), /private address/);
    await assert.rejects(fetchPageText(`http://[::ffff:127.0.0.1]:${port}/`), /private address/);
    await assert.rejects(fetchPageText('file:///etc/passwd'), /http and https/);
    assert.equal(hits, 0);
  } finally {
    server.close();
  }
});

// These lift the private-address guard to reach a local server.
const LOCAL: FetchOptions = {
  checkUrl: (raw) => new URL(raw),
  lookup: lookup as unknown as LookupFunction,
  deadlineMs: 2_000,
  maxBytes: 2_000_000,
};

const PAGE = '<main><p>Outpost Coffee from San Adolfo, washed Caturra at 1700 MASL.</p></main>';

async function withServer(
  handler: RequestListener,
  run: (base: string) => Promise<void>,
): Promise<void> {
  const server = createServer(handler);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

test('a page is read after following its redirects', async () => {
  await withServer(
    (req, res) => {
      if (req.url === '/a') res.writeHead(302, { location: '/b' }).end();
      else if (req.url === '/b') res.writeHead(301, { location: '/page' }).end();
      else res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
    },
    async (base) => {
      const t = await fetchPageTextWith(`${base}/a`, LOCAL);
      assert.ok(t.includes('San Adolfo'), t);
    },
  );
});

test('a redirect loop gives up', async () => {
  await withServer(
    (_req, res) => res.writeHead(302, { location: '/again' }).end(),
    async (base) => {
      await assert.rejects(fetchPageTextWith(base, LOCAL), /redirected too many times/);
    },
  );
});

test('a compressed page is decompressed', async () => {
  await withServer(
    (_req, res) =>
      res
        .writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' })
        .end(gzipSync(PAGE)),
    async (base) => {
      assert.ok((await fetchPageTextWith(base, LOCAL)).includes('1700 MASL'));
    },
  );
});

test('an error status or a non-page is refused from the headers alone', async () => {
  // Both bodies would never finish: a refusal that waited to read them would time out.
  await withServer(
    (req, res) => {
      res.writeHead(req.url === '/missing' ? 404 : 200, { 'content-type': 'image/jpeg' });
      res.write('x');
    },
    async (base) => {
      await assert.rejects(fetchPageTextWith(`${base}/missing`, LOCAL), /returned 404/);
      await assert.rejects(fetchPageTextWith(`${base}/photo`, LOCAL), /That link is image\/jpeg/);
    },
  );
});

test('a page that turns away the first request is read on the second', async () => {
  let requests = 0;
  await withServer(
    (_req, res) => {
      requests += 1;
      if (requests === 1) res.writeHead(429).end();
      else res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
    },
    async (base) => {
      assert.ok((await fetchPageTextWith(base, LOCAL)).includes('San Adolfo'));
      assert.equal(requests, 2);
    },
  );
});

test('a page that keeps refusing is asked only twice', async () => {
  let requests = 0;
  await withServer(
    (_req, res) => {
      requests += 1;
      res.writeHead(429).end();
    },
    async (base) => {
      await assert.rejects(fetchPageTextWith(base, LOCAL), /returned 429/);
      assert.equal(requests, 2);
    },
  );
});

test('a short Retry-After is waited out before asking again', async () => {
  const asked: number[] = [];
  await withServer(
    (_req, res) => {
      asked.push(Date.now());
      if (asked.length === 1) res.writeHead(429, { 'retry-after': '1' }).end();
      else res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
    },
    async (base) => {
      assert.ok((await fetchPageTextWith(base, LOCAL)).includes('San Adolfo'));
      assert.equal(asked.length, 2);
      assert.ok(asked[1] - asked[0] >= 900, `retried after ${asked[1] - asked[0]}ms`);
    },
  );
});

test('a long or unreadable Retry-After is not retried', async () => {
  for (const retryAfter of ['60', 'soon']) {
    let requests = 0;
    await withServer(
      (_req, res) => {
        requests += 1;
        res.writeHead(429, { 'retry-after': retryAfter }).end();
      },
      async (base) => {
        await assert.rejects(fetchPageTextWith(base, LOCAL), /returned 429/);
        assert.equal(requests, 1, `Retry-After: ${retryAfter}`);
      },
    );
  }
});

test('a redirect chain gets one retry in all, not one per hop', async () => {
  const asked: string[] = [];
  await withServer(
    (req, res) => {
      asked.push(req.url ?? '');
      const seen = asked.filter((u) => u === req.url).length;
      if (seen === 1) res.writeHead(429).end();
      else if (req.url === '/a') res.writeHead(302, { location: '/b' }).end();
      else res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
    },
    async (base) => {
      await assert.rejects(fetchPageTextWith(`${base}/a`, LOCAL), /returned 429/);
      assert.deepEqual(asked, ['/a', '/a', '/b']);
    },
  );
});

test('a slow trickle hits the deadline rather than holding the request open', async () => {
  await withServer(
    (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      const drip = setInterval(() => res.write('<p>a</p>'), 20);
      res.on('close', () => clearInterval(drip));
    },
    async (base) => {
      const started = Date.now();
      await assert.rejects(fetchPageTextWith(base, { ...LOCAL, deadlineMs: 200 }), /took too long/);
      assert.ok(Date.now() - started < 1_000);
    },
  );
});

test('a body cut off part way is a failure, not a short page', async () => {
  await withServer(
    (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html', 'content-length': '10000' });
      res.write(PAGE);
      setTimeout(() => res.socket?.destroy(), 20);
    },
    async (base) => {
      await assert.rejects(fetchPageTextWith(base, LOCAL), /part way/);
    },
  );
});

test('an endless page is read up to the cap and no further', async () => {
  await withServer(
    (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.write(PAGE);
      const flood = setInterval(() => res.write('<p>more</p>'.repeat(100)), 5);
      res.on('close', () => clearInterval(flood));
    },
    async (base) => {
      const t = await fetchPageTextWith(base, { ...LOCAL, maxBytes: 10_000 });
      assert.ok(t.includes('San Adolfo'), t);
    },
  );
});
