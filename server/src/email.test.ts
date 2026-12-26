import { describe, it, expect } from '@jest/globals';
import Database from 'better-sqlite3';
import { readFileSync } from 'fs';
import { join } from 'path';
import { createEmailSender, devLogEnabled, resendSender, signInCodeMessage } from './email';
import { OTP_SEND_LIMIT, emailKey, takeOtpSend, type QueryFirst } from './otpLimit';

describe('email sender', () => {
  it('posts to Resend with the key in the header only', async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const fake = (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response('{}'); }) as unknown as typeof fetch;
    await resendSender('re_test', 'Finny <a@b.co>', fake).send(signInCodeMessage('u@x.co', '123456', 600));
    expect(seen?.url).toBe('https://api.resend.com/emails');
    expect((seen?.init.headers as Record<string, string>).authorization).toBe('Bearer re_test');
    const body = JSON.parse(String(seen?.init.body));
    expect(body).toMatchObject({ from: 'Finny <a@b.co>', to: ['u@x.co'] });
    expect(body.text).toContain('123456');
    expect(body.text).toContain('10 minutes');
  });

  it('throws on a provider error without echoing the response', async () => {
    const fake = (async () => new Response('u@x.co is invalid', { status: 422 })) as unknown as typeof fetch;
    await expect(resendSender('re_test', 'a@b.co', fake).send({ to: 'u@x.co', subject: 's', text: 't' }))
      .rejects.toThrow('email provider responded 422');
  });

  it('logs codes only on localhost', () => {
    expect(devLogEnabled({ EMAIL_DEV_LOG: 'true', BETTER_AUTH_URL: 'http://localhost:8787' })).toBe(true);
    expect(devLogEnabled({ EMAIL_DEV_LOG: 'true', BETTER_AUTH_URL: 'https://sync.finny.app' })).toBe(false);
    expect(() => createEmailSender({ EMAIL_DEV_LOG: 'true', EMAIL_FROM: 'a@b.co', BETTER_AUTH_URL: 'https://sync.finny.app' })).toThrow();
  });
});

describe('per-address send limit', () => {
  const open = (): QueryFirst => {
    const db = new Database(':memory:');
    db.exec(readFileSync(join(__dirname, '../migrations/0004_otp_send_limit.sql'), 'utf8'));
    return async (sql, params) => {
      // better-sqlite3 binds ?1-style parameters by name.
      const named = Object.fromEntries(params.map((value, i) => [String(i + 1), value]));
      return (db.prepare(sql).get(named) as Record<string, unknown> | undefined) ?? null;
    };
  };

  it('allows the cap, then refuses until the window passes', async () => {
    const q = open();
    for (let i = 0; i < OTP_SEND_LIMIT.max; i++) expect(await takeOtpSend(q, 'k', 1000 + i)).toBe(true);
    expect(await takeOtpSend(q, 'k', 2000)).toBe(false);
    expect(await takeOtpSend(q, 'other', 2000)).toBe(true);
    expect(await takeOtpSend(q, 'k', 1000 + OTP_SEND_LIMIT.windowMs)).toBe(true);
  });

  it('keys by address regardless of case, without storing it', async () => {
    const key = await emailKey('User@X.co', 's'.repeat(32));
    expect(key).toBe(await emailKey(' user@x.co', 's'.repeat(32)));
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(key).not.toBe(await emailKey('user@x.co', 't'.repeat(32)));
  });
});
