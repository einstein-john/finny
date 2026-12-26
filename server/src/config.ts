/**
 * Startup configuration guard (fail closed). wrangler.toml ships placeholder values that are written with the
 * marker REPLACE_ME (and the older reserved-domain form `example.invalid`). Deploying with any of them still in
 * a required var would run the auth server against a wrong origin / RP id, so the Worker refuses to serve.
 * Pure TypeScript (no Workers/Better Auth imports) so jest can test it.
 */
import { devLogEnabled } from './email';

const PLACEHOLDER_RE = /REPLACE_ME|\.invalid\b|^0{8}-0{4}-0{4}-0{4}-0{12}$/i;

/** Required vars that must be real values in a deployed environment. */
export const REQUIRED_VARS = [
  'BETTER_AUTH_URL', 'PASSKEY_RP_ID', 'PASSKEY_RP_NAME', 'PASSKEY_ORIGINS', 'TRUSTED_ORIGINS', 'EMAIL_FROM',
] as const;

/** Names (never values) of required vars that are missing, empty or still placeholders. */
export function findConfigProblems(env: Readonly<Record<string, unknown>>): string[] {
  const bad = (k: string) => {
    const v = env[k];
    return typeof v !== 'string' || v.trim() === '' || PLACEHOLDER_RE.test(v);
  };
  const problems: string[] = REQUIRED_VARS.filter(bad);
  // Without a way to send codes nobody can sign in.
  if (bad('RESEND_API_KEY') && !devLogEnabled(env as Record<string, string>)) problems.push('RESEND_API_KEY');
  return problems;
}

export class ConfigError extends Error {
  constructor(public readonly vars: string[]) {
    super(`Server is not configured: replace placeholder/missing vars: ${vars.join(', ')}`);
    this.name = 'ConfigError';
  }
}

export function assertConfigured(env: Readonly<Record<string, unknown>>): void {
  const bad = findConfigProblems(env);
  if (bad.length > 0) throw new ConfigError(bad);
}
