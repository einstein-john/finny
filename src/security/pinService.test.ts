import { describe, it, expect, jest } from '@jest/globals';
import { createPinService, PIN_ATTEMPTS_KEY, PIN_RECORD_KEY, PinValidationError, validatePinFormat } from './pinService';
import { FakeStore, seqRandom } from './testUtils';

jest.setTimeout(30_000);
const GOOD = '135790';
const BAD = '246802';

function setup(store = new FakeStore(), clock = { t: 1_000_000 }) {
  const svc = createPinService({ store, now: () => clock.t, randomBytes: seqRandom() });
  return { store, clock, svc };
}

describe('PIN format', () => {
  it.each([['12345', 'invalid_length'], ['1234567', 'invalid_length'], ['12a456', 'not_digits'], ['111111', 'too_weak'], ['123456', 'too_weak'], ['654321', 'too_weak'], ['135790', null]])('%s -> %s', (p, e) => {
    expect(validatePinFormat(p)).toBe(e);
  });
  it('setPin rejects invalid PINs with a typed error', async () => {
    const { svc } = setup();
    await expect(svc.setPin('1234')).rejects.toBeInstanceOf(PinValidationError);
    expect(await svc.isPinSet()).toBe(false);
  });
});

describe('PinService', () => {
  it('reports no_pin_set, then verifies a set PIN', async () => {
    const { svc } = setup();
    expect(await svc.verifyPin(GOOD)).toEqual({ ok: false, reason: 'no_pin_set' });
    await svc.setPin(GOOD);
    expect(await svc.isPinSet()).toBe(true);
    expect(await svc.verifyPin(GOOD)).toEqual({ ok: true });
  });

  it('never stores the PIN anywhere', async () => {
    const { svc, store } = setup();
    await svc.setPin(GOOD);
    await svc.verifyPin(BAD);
    for (const [k, v] of store.data) {
      expect(k).not.toContain(GOOD);
      expect(v).not.toContain(GOOD);
      expect(v).not.toContain(BAD);
    }
    const rec = JSON.parse(store.data.get(PIN_RECORD_KEY)!);
    expect(rec.salt).toHaveLength(32);
    expect(rec.hash).toHaveLength(64);
    expect(rec).toMatchObject({ v: 1, alg: 'scrypt', N: 16384, r: 8, p: 1 });
  });

  it('uses a fresh salt per set and setPin replaces the old hash', async () => {
    const { svc, store } = setup();
    await svc.setPin(GOOD);
    const first = store.data.get(PIN_RECORD_KEY)!;
    await svc.setPin(GOOD);
    const second = store.data.get(PIN_RECORD_KEY)!;
    expect(JSON.parse(first).salt).not.toBe(JSON.parse(second).salt);
    await svc.setPin(BAD);
    expect(await svc.verifyPin(GOOD)).toMatchObject({ ok: false, reason: 'wrong_pin' });
    expect(await svc.verifyPin(BAD)).toEqual({ ok: true });
  });

  it('counts wrong PINs, locks after 5, and does not evaluate during lockout', async () => {
    const { svc, clock } = setup();
    await svc.setPin(GOOD);
    for (let i = 1; i <= 5; i++) {
      expect(await svc.verifyPin(BAD)).toEqual({ ok: false, reason: 'wrong_pin', attemptsUntilDelay: 5 - i });
    }
    // correct PIN during lockout is NOT accepted
    expect(await svc.verifyPin(GOOD)).toEqual({ ok: false, reason: 'locked_out', retryAfterMs: 30_000 });
    clock.t += 10_000;
    expect(await svc.verifyPin(GOOD)).toEqual({ ok: false, reason: 'locked_out', retryAfterMs: 20_000 });
    clock.t += 20_000;
    expect(await svc.verifyPin(GOOD)).toEqual({ ok: true });
  });

  it('escalates 30s, 1m, 5m, 15m, 15m', async () => {
    const { svc, clock } = setup();
    await svc.setPin(GOOD);
    for (let i = 0; i < 5; i++) await svc.verifyPin(BAD);
    const expected = [60_000, 300_000, 900_000, 900_000];
    expect(await svc.verifyPin(GOOD)).toMatchObject({ retryAfterMs: 30_000 });
    for (const ms of expected) {
      clock.t += 30_000 * 0 + (await retry(svc)) ;
      await svc.verifyPin(BAD);
      expect(await svc.verifyPin(GOOD)).toEqual({ ok: false, reason: 'locked_out', retryAfterMs: ms });
    }
  });

  it('persists counter across service instances and correct PIN resets it', async () => {
    const a = setup();
    await a.svc.setPin(GOOD);
    for (let i = 0; i < 4; i++) await a.svc.verifyPin(BAD);
    const b = setup(a.store, a.clock);
    expect(await b.svc.verifyPin(BAD)).toMatchObject({ attemptsUntilDelay: 0 });
    expect(await b.svc.verifyPin(GOOD)).toMatchObject({ reason: 'locked_out' });
    a.clock.t += 30_000;
    expect(await b.svc.verifyPin(GOOD)).toEqual({ ok: true });
    // reset: a full fresh budget of 5 free attempts
    expect(await b.svc.verifyPin(BAD)).toMatchObject({ attemptsUntilDelay: 4 });
  });

  it('clock rollback does not shorten a lockout', async () => {
    const { svc, clock } = setup();
    await svc.setPin(GOOD);
    for (let i = 0; i < 5; i++) await svc.verifyPin(BAD);
    clock.t -= 3_600_000;
    const r = await svc.verifyPin(GOOD);
    expect(r).toMatchObject({ ok: false, reason: 'locked_out' });
    expect((r as { retryAfterMs: number }).retryAfterMs).toBeGreaterThanOrEqual(30_000);
  });

  it('fails closed on corrupt hash record', async () => {
    const { svc, store } = setup();
    await svc.setPin(GOOD);
    for (const bad of ['garbage', '{}', JSON.stringify({ v: 1, alg: 'scrypt', N: 16384, r: 8, p: 1, salt: 'zz', hash: 'zz' }), JSON.stringify({ v: 1, alg: 'scrypt', N: 1 << 30, r: 8, p: 1, salt: '00'.repeat(16), hash: '00'.repeat(32) })]) {
      store.data.set(PIN_RECORD_KEY, bad);
      const r = await svc.verifyPin(GOOD);
      expect(r.ok).toBe(false);
      expect(r).toMatchObject({ reason: 'locked_out' });
      expect(await svc.isPinSet()).toBe(true);
    }
  });

  it('fails closed on missing or corrupt attempts counter', async () => {
    const { svc, store } = setup();
    await svc.setPin(GOOD);
    for (const act of [() => store.data.delete(PIN_ATTEMPTS_KEY), () => store.data.set(PIN_ATTEMPTS_KEY, 'xx'), () => store.data.set(PIN_ATTEMPTS_KEY, '{"failed":-1,"lockedUntil":0}')]) {
      act();
      expect(await svc.verifyPin(GOOD)).toMatchObject({ ok: false, reason: 'locked_out' });
      store.data.delete(PIN_ATTEMPTS_KEY);
      store.data.set(PIN_ATTEMPTS_KEY, '{"failed":0,"lockedUntil":0}');
    }
  });

  it('resetPinAfterBiometric sets a new PIN and clears lockout', async () => {
    const { svc } = setup();
    await svc.setPin(GOOD);
    for (let i = 0; i < 5; i++) await svc.verifyPin(BAD);
    await svc.resetPinAfterBiometric(BAD);
    expect(await svc.verifyPin(BAD)).toEqual({ ok: true });
    await expect(svc.resetPinAfterBiometric('111111')).rejects.toBeInstanceOf(PinValidationError);
  });

  it('concurrent wrong attempts are all counted', async () => {
    const { svc } = setup();
    await svc.setPin(GOOD);
    const rs = await Promise.all([1, 2, 3, 4, 5, 6].map(() => svc.verifyPin(BAD)));
    expect(rs.filter((r) => r.ok === false && r.reason === 'wrong_pin')).toHaveLength(5);
    expect(rs.filter((r) => r.ok === false && r.reason === 'locked_out')).toHaveLength(1);
  });
});

async function retry(svc: ReturnType<typeof createPinService>): Promise<number> {
  const r = await svc.verifyPin(GOOD);
  return r.ok === false && r.reason === 'locked_out' ? r.retryAfterMs : 0;
}
