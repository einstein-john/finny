/**
 * Auth port for the Account & sync screens: sign-in by emailed one-time code (Better Auth emailOTP). The first
 * sign-in creates the account. Codes and tokens are never logged; the token goes to the caller, who stores it in
 * the secure store.
 */
import { validateBaseUrl } from '../../../sync/httpTransport';

export type AuthError = 'network' | 'invalid_email' | 'wrong_code' | 'code_expired' | 'too_many_attempts' | 'rate_limited' | 'unexpected';
export type CodeRequestOutcome = { status: 'sent' } | { status: 'error'; code: AuthError };
export type AuthOutcome = { status: 'signed_in'; token: string } | { status: 'error'; code: AuthError };

export interface AuthClient {
  /** False when this build has no sync server. */
  isAvailable(): boolean;
  requestCode(email: string): Promise<CodeRequestOutcome>;
  verifyCode(email: string, code: string): Promise<AuthOutcome>;
}

export const unavailableAuthClient: AuthClient = {
  isAvailable: () => false,
  requestCode: () => Promise.resolve({ status: 'error', code: 'unexpected' }),
  verifyCode: () => Promise.resolve({ status: 'error', code: 'unexpected' }),
};

export const CODE_LENGTH = 6;
/** A shape check to catch typos early; the server decides what is valid. */
export const looksLikeEmail = (value: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

export interface EmailCodeClientOptions {
  baseUrl: string | undefined;
  allowInsecureLocalhost?: boolean;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

const SERVER_CODES: Readonly<Record<string, AuthError>> = {
  INVALID_EMAIL: 'invalid_email', INVALID_OTP: 'wrong_code', OTP_EXPIRED: 'code_expired', TOO_MANY_ATTEMPTS: 'too_many_attempts',
};

async function errorOf(res: Response): Promise<AuthError> {
  if (res.status === 429) return 'rate_limited';
  try {
    const body = (await res.json()) as { code?: unknown };
    return (typeof body.code === 'string' && SERVER_CODES[body.code]) || 'unexpected';
  } catch {
    return 'unexpected';
  }
}

export function createEmailCodeClient(o: EmailCodeClientOptions): AuthClient {
  if (!o.baseUrl) return unavailableAuthClient;
  const base = validateBaseUrl(o.baseUrl, o.allowInsecureLocalhost === true);
  const fetchFn = o.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));

  /** Null when the server could not be reached. Never retried: each request costs a code or a guess. */
  const post = async (path: string, body: unknown): Promise<Response | null> => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), o.timeoutMs ?? 15_000);
    try {
      return await fetchFn(`${base}/api/auth${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body),
        signal: ctl.signal,
        redirect: 'error',
        cache: 'no-store',
        // Bearer tokens only. A stored cookie would make the server demand a browser Origin header.
        credentials: 'omit',
      });
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    isAvailable: () => true,
    async requestCode(email) {
      const res = await post('/email-otp/send-verification-otp', { email: email.trim(), type: 'sign-in' });
      if (!res) return { status: 'error', code: 'network' };
      return res.ok ? { status: 'sent' } : { status: 'error', code: await errorOf(res) };
    },
    async verifyCode(email, code) {
      const res = await post('/sign-in/email-otp', { email: email.trim(), otp: code.trim() });
      if (!res) return { status: 'error', code: 'network' };
      if (!res.ok) return { status: 'error', code: await errorOf(res) };
      // The signed token from the header; the server does not accept the unsigned one in the body.
      const token = res.headers.get('set-auth-token');
      return token ? { status: 'signed_in', token } : { status: 'error', code: 'unexpected' };
    },
  };
}
