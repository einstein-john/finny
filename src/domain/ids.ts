/**
 * Id helpers. NOTE: implemented without the `uuid` package because uuid@14 is ESM-only and the
 * repo's jest config (CJS) cannot load it. Output is RFC 4122 compatible (v5 verified against the
 * published `uuid` vectors in ids.test.ts), so swapping to `uuid` later is a one-file change.
 */

/** Fixed app namespace for deterministic ids. NEVER change: it would break idempotent re-confirms. */
export const APP_NAMESPACE = '6f1c5a52-3b0e-4d8c-9a57-2f0b9a4e7c11';

const hex = (b: number) => b.toString(16).padStart(2, '0');

function formatUuid(b: Uint8Array): string {
  const h = Array.from(b, hex).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

function parseUuid(s: string): Uint8Array {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) throw new Error('Invalid UUID');
  const h = s.replace(/-/g, '');
  return Uint8Array.from({ length: 16 }, (_, i) => parseInt(h.slice(i * 2, i * 2 + 2), 16));
}

type RandomSource = (length: number) => Uint8Array;
let injectedSource: RandomSource | null = null;

/**
 * React Native's Hermes runtime has no global crypto.getRandomValues (Node, which runs the unit tests, does).
 * The app registers a platform source (expo-crypto) once at startup; the global is still preferred when present.
 */
export function setRandomSource(source: RandomSource | null): void {
  injectedSource = source;
}

function randomBytes16(): Uint8Array {
  const c = (globalThis as { crypto?: { getRandomValues?<T extends ArrayBufferView>(a: T): T } }).crypto;
  if (c && typeof c.getRandomValues === 'function') return c.getRandomValues(new Uint8Array(16));
  if (injectedSource) {
    const b = injectedSource(16);
    if (b.length === 16) return b;
  }
  throw new Error('No secure random source available (crypto.getRandomValues)');
}

export function uuidv4(): string {
  const b = randomBytes16();
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  return formatUuid(b);
}

function utf8(s: string): Uint8Array {
  const out: number[] = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0) as number;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  return Uint8Array.from(out);
}

function sha1(data: Uint8Array): Uint8Array {
  const rotl = (x: number, n: number) => (x << n) | (x >>> (32 - n));
  const len = data.length;
  const padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
  padded.set(data);
  padded[len] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, Math.floor((len * 8) / 0x100000000));
  dv.setUint32(padded.length - 4, (len * 8) >>> 0);
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const w = new Array<number>(80);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 80; i++) w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      let f: number, k: number;
      if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
      else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
      else { f = b ^ c ^ d; k = 0xca62c1d6; }
      const t = (rotl(a, 5) + f + e + k + w[i]) | 0;
      e = d; d = c; c = rotl(b, 30); b = a; a = t;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
  }
  const out = new Uint8Array(20);
  const odv = new DataView(out.buffer);
  [h0, h1, h2, h3, h4].forEach((v, i) => odv.setUint32(i * 4, v >>> 0));
  return out;
}

/** Deterministic id from a name (e.g. `receipt:<id>`), used so confirms are idempotent. */
export function uuidv5(name: string, namespace: string = APP_NAMESPACE): string {
  const ns = parseUuid(namespace);
  const nm = utf8(name);
  const buf = new Uint8Array(ns.length + nm.length);
  buf.set(ns);
  buf.set(nm, ns.length);
  const h = sha1(buf).slice(0, 16);
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  return formatUuid(h);
}
