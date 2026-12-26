import { describe, it, expect } from '@jest/globals';
import { ConfigError, assertConfigured, findConfigProblems } from './config';
import { readFileSync } from 'fs';
import { join } from 'path';

const good = {
  BETTER_AUTH_URL: 'https://sync.finny.app', PASSKEY_RP_ID: 'finny.app', PASSKEY_RP_NAME: 'Finny',
  PASSKEY_ORIGINS: 'https://finny.app', TRUSTED_ORIGINS: 'finny://',
  EMAIL_FROM: 'Finny <signin@finny.app>', RESEND_API_KEY: 're_test',
};

describe('startup config guard (fail closed)', () => {
  it('accepts real values', () => {
    expect(findConfigProblems(good)).toEqual([]);
    expect(() => assertConfigured(good)).not.toThrow();
  });
  it('rejects REPLACE_ME placeholders, reserved .invalid domains, empty and missing vars, naming only the var', () => {
    const bad = { ...good, BETTER_AUTH_URL: 'https://REPLACE_ME', PASSKEY_RP_ID: 'example.invalid', PASSKEY_ORIGINS: '', TRUSTED_ORIGINS: undefined };
    expect(findConfigProblems(bad)).toEqual(['BETTER_AUTH_URL', 'PASSKEY_RP_ID', 'PASSKEY_ORIGINS', 'TRUSTED_ORIGINS']);
    expect(() => assertConfigured(bad)).toThrow(ConfigError);
    try { assertConfigured(bad); } catch (e) { expect((e as Error).message).not.toContain('REPLACE_ME'); }
  });
  it('requires an email key unless the localhost dev logger is on', () => {
    const noKey = { ...good, RESEND_API_KEY: undefined };
    expect(findConfigProblems(noKey)).toEqual(['RESEND_API_KEY']);
    expect(findConfigProblems({ ...noKey, EMAIL_DEV_LOG: 'true' })).toEqual(['RESEND_API_KEY']);
    expect(findConfigProblems({ ...noKey, EMAIL_DEV_LOG: 'true', BETTER_AUTH_URL: 'http://localhost:8787' })).toEqual([]);
  });
  it('the production placeholders shipped in wrangler.toml are all caught', () => {
    const toml = readFileSync(join(__dirname, '../wrangler.toml'), 'utf8');
    const prod = toml.slice(toml.indexOf('[env.production.vars]'));
    const vars = Object.fromEntries([...prod.matchAll(/^(\w+) = "([^"]*)"/gm)].map((m) => [m[1], m[2]]));
    // The API key is a secret, so it is never in the file.
    expect(findConfigProblems({ ...vars, RESEND_API_KEY: 're_test' }).sort())
      .toEqual(['BETTER_AUTH_URL', 'EMAIL_FROM', 'PASSKEY_ORIGINS', 'PASSKEY_RP_ID']);
  });
});
