import { lookup as dnsLookup } from 'node:dns/promises';
import type { LookupAddress } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import type { Readable, Transform } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';

/**
 * Turning a roaster's product page into something worth reading.
 *
 * The hard part is not stripping tags, it is that a shop page is mostly *other
 * coffees*. Perc's Outpost page mentions Colombia 205 times, every one of them in
 * a nav link to a different bag -- so a naive strip hands the model a page that
 * actively argues for the wrong origin. Navigation, headers and footers come out
 * first, and the product's own structured data goes in front, because that block
 * is scoped to this product and cannot be contaminated by the menu.
 */

const STRIP_ELEMENTS =
  /<(script|style|svg|noscript|head|nav|header|footer|form|iframe|template)\b[^>]*>.*?<\/\1>/gis;
/** Shopify and most themes label these regions even when the tag is a plain div. */
const STRIP_REGIONS =
  /<[^>]+(?:role="(?:navigation|banner|contentinfo|search)"|class="[^"]*(?:site-nav|header__|footer__|breadcrumb|menu-drawer|cart-drawer|announcement)[^"]*")[^>]*>.*?<\/[a-z]+>/gis;

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  rsquo: "'",
  mdash: '-',
  ndash: '-',
};

/**
 * A numeric reference as text, or null for one that names no printable
 * character: NUL and other controls, lone surrogates, or past U+10FFFF.
 */
function codePoint(n: number): string | null {
  if (!Number.isFinite(n) || n > 0x10ffff) return null;
  if (n >= 0xd800 && n <= 0xdfff) return null;
  if ((n < 0x20 && n !== 0x09 && n !== 0x0a && n !== 0x0d) || (n >= 0x7f && n <= 0x9f)) {
    return null;
  }
  if (n === 0x2019) return "'";
  return String.fromCodePoint(n);
}

/**
 * One pass, so the output of one entity is never read as the start of another:
 * `&amp;lt;` is the text "&lt;", not "<".
 */
function decode(s: string): string {
  return s.replace(
    /&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi,
    (whole, dec?: string, hex?: string, name?: string) => {
      if (dec !== undefined) return codePoint(parseInt(dec, 10)) ?? '';
      if (hex !== undefined) return codePoint(parseInt(hex, 16)) ?? '';
      return NAMED_ENTITIES[name!.toLowerCase()] ?? whole;
    },
  );
}

/** Product name, brand and description, straight from the page's own JSON-LD. */
function productFacts(html: string): string[] {
  const out: string[] = [];
  const blocks = html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi);
  for (const [, raw] of blocks) {
    let data: unknown;
    try {
      data = JSON.parse(raw.trim());
    } catch {
      continue;
    }
    for (const node of Array.isArray(data) ? data : [data]) {
      const d = node as Record<string, any>;
      const type = String(d?.['@type'] ?? '');
      if (!/product/i.test(type)) continue;
      if (d.name) out.push(`Product: ${d.name}`);
      const brand = typeof d.brand === 'string' ? d.brand : d.brand?.name;
      if (brand) out.push(`Brand: ${brand}`);
      if (d.description) {
        out.push(
          `Description: ${decode(String(d.description).replace(/<[^>]+>/g, ' '))
            .replace(/\s+/g, ' ')
            .trim()}`,
        );
      }
    }
  }
  return out;
}

export function extractReadable(html: string, limit = 7000): string {
  const facts = productFacts(html);

  let body = html.replace(STRIP_ELEMENTS, ' ').replace(STRIP_REGIONS, ' ');
  const main = /<(main|article)\b[^>]*>([\s\S]*?)<\/\1>/is.exec(body);
  if (main) body = main[2];

  const lines = decode(body.replace(/<[^>]+>/g, '\n'))
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 1);

  // Runs of one- or two-word lines are almost always a surviving menu; a spec
  // block reads the same way though ("ORIGIN" / "San Adolfo"), so keep short lines
  // and only drop exact repeats, which is what duplicated nav looks like.
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const l of lines) {
    const key = l.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(l);
  }

  return [...facts, ...(facts.length ? ['', 'Page text:'] : []), ...trimRecommendations(kept)]
    .join('\n')
    .slice(0, limit);
}

/**
 * Shops end a product page with a rack of other bags. On the page that prompted
 * this, that rack is eleven coffees, most of them Colombian, for a product whose
 * own origin never says Colombia -- so it is the single most misleading thing on
 * the page. Cut from the heading that introduces it.
 */
const RECOMMENDATION_HEADING =
  /^(more stuff|you (?:may|might) also like|related products?|customers also|recently viewed|recommended|shop all|more from)/i;

function trimRecommendations(lines: string[]): string[] {
  const at = lines.findIndex((l) => RECOMMENDATION_HEADING.test(l.trim()));
  return at === -1 ? lines : lines.slice(0, at);
}

const PRIVATE_ADDRESS = 'That link points at a private address.';

/**
 * Anything that is not a public http(s) address is refused. A host that is an
 * address already is checked here, because the socket never calls a resolver
 * for one; a name is checked by `publicOnlyLookup` as the socket resolves it.
 */
function assertPublicUrl(raw: string): URL {
  const url = new URL(raw);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Only http and https links can be read.');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && isPrivate(host)) throw new Error(PRIVATE_ADDRESS);
  return url;
}

/** An IPv4 address as a number, or null if it is not one. */
function ipv4ToInt(ip: string): number | null {
  if (isIP(ip) !== 4) return null;
  return ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);
}

const PRIVATE_V4: Array<[string, number]> = [
  ['0.0.0.0', 8], // "this" network
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local, cloud metadata
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3], // multicast and reserved, through 255.255.255.255
];

function isPrivateV4(n: number): boolean {
  return PRIVATE_V4.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (n & mask) >>> 0 === (ipv4ToInt(base)! & mask) >>> 0;
  });
}

/** The 128-bit address as eight 16-bit groups. Assumes `isIP(ip) === 6`. */
function ipv6Groups(ip: string): number[] {
  let s = ip.toLowerCase().split('%')[0];
  // A trailing dotted quad ("::ffff:127.0.0.1") is the last two groups.
  const quad = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (quad) {
    const n = ipv4ToInt(quad[1])!;
    s = s.slice(0, -quad[1].length) + `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const [head, tail] = s.split('::');
  const parse = (part: string | undefined) =>
    part ? part.split(':').map((g) => parseInt(g, 16)) : [];
  const h = parse(head);
  const t = parse(tail);
  const fill = tail === undefined ? [] : new Array(8 - h.length - t.length).fill(0);
  return [...h, ...fill, ...t];
}

/** True for loopback, private, link-local, reserved and IPv4-in-IPv6 forms of them. */
export function isPrivate(ip: string): boolean {
  const v4 = ipv4ToInt(ip);
  if (v4 !== null) return isPrivateV4(v4);
  if (isIP(ip) !== 6) return true; // not an address at all: refuse rather than guess

  const g = ipv6Groups(ip);
  const embedded = (g[6] << 16) + g[7];
  if (g.slice(0, 7).every((x) => x === 0)) return true; // :: and ::1
  // IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible forms reach the IPv4 host.
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) {
    return isPrivateV4(embedded >>> 0);
  }
  // IPv4-translated (::ffff:0:a.b.c.d), the SIIT form of the same thing.
  if (g.slice(0, 4).every((x) => x === 0) && g[4] === 0xffff && g[5] === 0) {
    return isPrivateV4(embedded >>> 0);
  }
  if (g[0] === 0x64 && g[1] === 0xff9b) {
    if (g[2] === 1) return true; // local-use NAT64 64:ff9b:1::/48, private by definition
    return isPrivateV4(embedded >>> 0); // well-known NAT64 64:ff9b::/96
  }
  // 6to4 carries the IPv4 address in the second and third groups.
  if (g[0] === 0x2002) return isPrivateV4(((g[1] << 16) + g[2]) >>> 0);
  // Teredo hides its IPv4 address (inverted) and no shop is served over it.
  if (g[0] === 0x2001 && g[1] === 0) return true;
  if (g[0] === 0x2001 && g[1] === 0xdb8) return true; // documentation
  if (g[0] === 0x100 && g.slice(1, 4).every((x) => x === 0)) return true; // discard 100::/64
  if ((g[0] & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
  if ((g[0] & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
  if ((g[0] & 0xffc0) === 0xfec0) return true; // site-local fec0::/10, deprecated
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  return false;
}

/**
 * The resolver the socket itself uses. Checking the name up front and then
 * letting the connection resolve it again would leave a window for a DNS answer
 * that changes in between; checking here means the address that gets refused
 * is the address that would have been dialled.
 */
export const publicOnlyLookup: LookupFunction = (hostname, options, callback) => {
  const host = hostname.replace(/^\[|\]$/g, '');
  const done = (addresses: LookupAddress[]) => {
    if (addresses.length === 0) {
      callback(Object.assign(new Error(`No address for ${host}.`), { code: 'ENOTFOUND' }), '');
      return;
    }
    if (addresses.some((a) => isPrivate(a.address))) {
      callback(new Error(PRIVATE_ADDRESS), '');
      return;
    }
    if (options.all) callback(null, addresses);
    else callback(null, addresses[0].address, addresses[0].family);
  };
  const family = isIP(host);
  if (family) {
    done([{ address: host, family }]);
    return;
  }
  dnsLookup(host, { all: true }).then(done, (err: Error) => callback(err, ''));
};

/** The page is read only this far; the readable part of a product page is near the top. */
const MAX_BYTES = 2_000_000;
/** For each hop, from dialling to the last byte, not just between bytes. */
const DEADLINE_MS = 12_000;

export interface FetchOptions {
  /** Refuses a URL before it is requested. */
  checkUrl: (raw: string) => URL;
  /** Resolves (and vets) the address the socket dials. */
  lookup: LookupFunction;
  deadlineMs: number;
  maxBytes: number;
}

const PUBLIC_ONLY: FetchOptions = {
  checkUrl: assertPublicUrl,
  lookup: publicOnlyLookup,
  deadlineMs: DEADLINE_MS,
  maxBytes: MAX_BYTES,
};

interface Fetched {
  status: number;
  location: string | null;
  body: Buffer;
}

function decompressor(encoding: string): Transform | null | undefined {
  switch (encoding) {
    case '':
    case 'identity':
      return null;
    case 'gzip':
    case 'x-gzip':
      return createGunzip();
    case 'deflate':
      return createInflate();
    case 'br':
      return createBrotliDecompress();
    default:
      return undefined;
  }
}

/**
 * One request, no redirects followed. A redirect resolves with its location;
 * an error status or a body that is not a page is refused from the headers,
 * before any of it is read.
 */
function get(url: URL, options: FetchOptions): Promise<Fetched> {
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    let settled = false;
    let body: Readable | undefined;
    const settle = (finish: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      finish();
      body?.destroy();
      req.destroy();
    };
    const fail = (err: Error) => settle(() => reject(err));
    const deadline = setTimeout(
      () => fail(new Error('That page took too long to answer.')),
      options.deadlineMs,
    );

    const req = request(
      url,
      {
        method: 'GET',
        lookup: options.lookup,
        headers: {
          // Plenty of shops serve a stub to an unrecognised agent.
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Encoding': 'gzip, deflate, br',
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          const location = res.headers.location ?? null;
          settle(() => resolve({ status, location, body: Buffer.alloc(0) }));
          return;
        }
        if (status < 200 || status >= 300) {
          fail(new Error(`That page returned ${status}.`));
          return;
        }
        const type = res.headers['content-type'] ?? '';
        if (!/html|text/i.test(type)) {
          fail(new Error(`That link is ${type || 'not a web page'}.`));
          return;
        }
        const encoding = (res.headers['content-encoding'] ?? '').trim().toLowerCase();
        const inflate = decompressor(encoding);
        if (inflate === undefined) {
          fail(new Error(`That page is encoded as ${encoding}, which cannot be read.`));
          return;
        }

        // A connection that drops before the last byte is a failed read, not a
        // short page: half a product page reads as a different product.
        const cutOff = () => fail(new Error('That page stopped loading part way through.'));
        res.on('close', () => {
          if (!res.complete) cutOff();
        });
        // A response stream only errors when its connection goes ('aborted').
        res.on('error', cutOff);

        body = inflate ? res.pipe(inflate) : res;
        const chunks: Buffer[] = [];
        let size = 0;
        const done = () =>
          settle(() =>
            resolve({
              status,
              location: null,
              body: Buffer.concat(chunks).subarray(0, options.maxBytes),
            }),
          );
        // The cap counts decompressed bytes, so a small gzip bomb stops here too.
        body.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
          size += chunk.length;
          if (size >= options.maxBytes) done();
        });
        body.on('end', done);
        body.on('error', (err: Error) =>
          fail(new Error(`That page could not be decoded (${err.message}).`)),
        );
      },
    );
    req.on('error', fail);
    req.end();
  });
}

/** Follows redirects by hand so every hop is checked, not just the first. */
export async function fetchPageText(rawUrl: string): Promise<string> {
  return fetchPageTextWith(rawUrl, PUBLIC_ONLY);
}

/** `fetchPageText` with its guards and limits supplied; tests swap the guards to reach a local server. */
export async function fetchPageTextWith(rawUrl: string, options: FetchOptions): Promise<string> {
  let target = options.checkUrl(rawUrl);

  for (let hop = 0; hop < 4; hop++) {
    const res = await get(target, options);

    if (res.status >= 300 && res.status < 400) {
      if (!res.location) {
        throw new Error(`That page redirected without a destination (${res.status}).`);
      }
      target = options.checkUrl(new URL(res.location, target).toString());
      continue;
    }

    const text = extractReadable(new TextDecoder().decode(res.body));
    if (text.trim().length < 40) throw new Error('That page had almost no readable text.');
    return text;
  }
  throw new Error('That link redirected too many times.');
}

/** The pasted box accepts either a link or the copy itself. Lives in the shared
 *  package because the form asks the same question to fill in the Link field. */
export { asUrl } from '@brewlab/shared';
