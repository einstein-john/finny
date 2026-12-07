import { describe, it, expect } from '@jest/globals';
import { ConfigError, assertConfigured, findConfigProblems } from './config';
import { readFileSync } from 'fs';
import { join } from 'path';

const good = {
  BETTER_AUTH_URL: 'https://sync.finny.app', PASSKEY_RP_ID: 'finny.app', PASSKEY_RP_NAME: 'Finny',
  PASSKEY_ORIGINS: 'https://finny.app', TRUSTED_ORIGINS: 'finny://',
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
  it('the production placeholders shipped in wrangler.toml are all caught', () => {
    const toml = readFileSync(join(__dirname, '../wrangler.toml'), 'utf8');
    const prod = toml.slice(toml.indexOf('[env.production.vars]'));
    const vars = Object.fromEntries([...prod.matchAll(/^(\w+) = "([^"]*)"/gm)].map((m) => [m[1], m[2]]));
    expect(findConfigProblems(vars).sort()).toEqual(['BETTER_AUTH_URL', 'PASSKEY_ORIGINS', 'PASSKEY_RP_ID']);
  });
});
