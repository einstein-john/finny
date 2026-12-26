import { describe, expect, it } from '@jest/globals';
import { createEmailCodeClient, looksLikeEmail } from './authClient';

function client(respond: () => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fake = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return respond(); }) as unknown as typeof fetch;
  return { calls, auth: createEmailCodeClient({ baseUrl: 'https://sync.finny.app/', fetch: fake }) };
}
const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });

describe('email code client', () => {
  it('requests a sign-in code without cookies', async () => {
    const { auth, calls } = client(() => json(200, { success: true }));
    expect(await auth.requestCode(' me@x.co ')).toEqual({ status: 'sent' });
    expect(calls[0].url).toBe('https://sync.finny.app/api/auth/email-otp/send-verification-otp');
    expect(calls[0].init.credentials).toBe('omit');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ email: 'me@x.co', type: 'sign-in' });
  });

  it('takes the signed token from the header', async () => {
    const { auth } = client(() => json(200, { token: 'unsigned' }, { 'set-auth-token': 'signed.token' }));
    expect(await auth.verifyCode('me@x.co', '123456')).toEqual({ status: 'signed_in', token: 'signed.token' });
  });

  it.each([
    [400, { code: 'INVALID_OTP' }, 'wrong_code'],
    [400, { code: 'OTP_EXPIRED' }, 'code_expired'],
    [403, { code: 'TOO_MANY_ATTEMPTS' }, 'too_many_attempts'],
    [429, {}, 'rate_limited'],
    [500, { error: 'x' }, 'unexpected'],
  ])('maps %i %j to %s', async (status, body, code) => {
    const { auth } = client(() => json(status, body));
    expect(await auth.verifyCode('me@x.co', '123456')).toEqual({ status: 'error', code });
  });

  it('reports an unreachable server and never retries', async () => {
    const { auth, calls } = client(() => Promise.reject(new TypeError('offline')));
    expect(await auth.requestCode('me@x.co')).toEqual({ status: 'error', code: 'network' });
    expect(calls).toHaveLength(1);
  });

  it('is unavailable without a server, and refuses plain http', () => {
    expect(createEmailCodeClient({ baseUrl: undefined }).isAvailable()).toBe(false);
    expect(() => createEmailCodeClient({ baseUrl: 'http://sync.finny.app' })).toThrow();
  });

  it('checks the email shape', () => {
    expect(looksLikeEmail(' a@b.co ')).toBe(true);
    expect(looksLikeEmail('a@b')).toBe(false);
  });
});
