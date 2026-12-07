import { describe, expect, it } from '@jest/globals';
import { randomBytes as nodeRandom } from 'crypto';
import { BackupError } from '../contracts/backup';
import { FIELD_LIMITS } from '../contracts/limits';
import { decryptBytes, encryptBytes, KDF_DEFAULT } from './crypto';
import { passphraseStrength } from './index';
import { validateRow } from './schema';

const rnd = (n: number) => new Uint8Array(nodeRandom(n));
const PLAIN = new TextEncoder().encode('hello backup');
const PASS = 'correct horse battery';

describe('backup crypto cost bounds', () => {
  it('writes with N=2^17 and reads it back (measured time logged)', async () => {
    expect(KDF_DEFAULT.log2N).toBe(17);
    const t0 = Date.now();
    const env = await encryptBytes(PLAIN, PASS, rnd);
    const encMs = Date.now() - t0;
    expect(env[6]).toBe(17);
    const t1 = Date.now();
    expect(new TextDecoder().decode(await decryptBytes(env, PASS))).toBe('hello backup');
    // eslint-disable-next-line no-console
    console.log(`scrypt 2^17 encrypt ${encMs} ms, decrypt ${Date.now() - t1} ms`);
    expect(encMs).toBeLessThan(3000);
  }, 20_000);

  it('still reads files written with 2^15', async () => {
    const env = await encryptBytes(PLAIN, PASS, rnd, { log2N: 15, r: 8, p: 1 });
    expect(env[6]).toBe(15);
    expect(new TextDecoder().decode(await decryptBytes(env, PASS))).toBe('hello backup');
  });

  it('rejects log2N outside [15,17] as generic decrypt_failed BEFORE deriving a key', async () => {
    const env = await encryptBytes(PLAIN, PASS, rnd, { log2N: 15, r: 8, p: 1 });
    for (const bad of [0, 14, 18, 20, 31, 255]) {
      const forged = Uint8Array.from(env);
      forged[6] = bad;
      const t0 = Date.now();
      const err = await decryptBytes(forged, PASS).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(BackupError);
      expect((err as BackupError).code).toBe('decrypt_failed');
      expect(Date.now() - t0).toBeLessThan(500); // no derivation happened (2^20 would take seconds)
    }
  });

  it('refuses to write above the readable maximum or below the minimum', async () => {
    await expect(encryptBytes(PLAIN, PASS, rnd, { log2N: 18, r: 8, p: 1 })).rejects.toThrow();
    await expect(encryptBytes(PLAIN, PASS, rnd, { log2N: 14, r: 8, p: 1 })).rejects.toBeInstanceOf(BackupError);
  });
});

describe('passphraseStrength', () => {
  it('scores too-short and very common passphrases 0 with hints', () => {
    expect(passphraseStrength('abc').score).toBe(0);
    expect(passphraseStrength('abc').hints.length).toBeGreaterThan(0);
    expect(passphraseStrength('password').score).toBe(0);
    expect(passphraseStrength('P@ssw0rd!').score).toBe(0);
    expect(passphraseStrength('12345678').score).toBe(0);
  });
  it('rewards length and variety', () => {
    const weak = passphraseStrength('lemonade');
    const mid = passphraseStrength('lemonade-stand42');
    const strong = passphraseStrength('correct horse battery staple');
    expect(weak.score).toBeLessThanOrEqual(1);
    expect(mid.score).toBeGreaterThan(weak.score);
    expect(strong.score).toBe(4);
    expect(strong.hints).toEqual([]);
  });
  it('penalises repeats and sequences', () => {
    expect(passphraseStrength('aaaaaaaaaaaa').score).toBeLessThanOrEqual(1);
    expect(passphraseStrength('abcd1234efgh').score).toBeLessThan(passphraseStrength('qzmx7391wvkp').score);
  });
  it('never throws on odd input', () => {
    expect(passphraseStrength(undefined as unknown as string).score).toBe(0);
    expect(passphraseStrength('😀😀😀😀😀😀😀😀').score).toBeLessThanOrEqual(1);
  });
});

describe('backup import clips text to the shared limits', () => {
  const acc = (name: string) => ({
    id: '11111111-1111-4111-8111-111111111111', name, type: 'cash', currency: 'USD', opening_balance_minor: 0,
    is_archived: 0, sort_order: 0, created_at: 1, updated_at: 1, deleted_at: null,
  });
  it('clips an over-long (legacy) name instead of failing the whole backup', () => {
    const r = validateRow('accounts', acc('x'.repeat(180)));
    expect((r.name as string).length).toBe(FIELD_LIMITS.name);
  });
  it('still rejects empty/whitespace names, also after clipping', () => {
    expect(() => validateRow('accounts', acc('   '))).toThrow();
    expect(() => validateRow('accounts', acc(' '.repeat(100) + 'x'))).toThrow();
  });
});
