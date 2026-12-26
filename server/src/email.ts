/**
 * Outgoing email behind a small port, so the provider can be swapped (or replaced by SMTP on a Node server).
 * Nothing here logs an address or a code, except the explicit localhost-only development sender.
 */
export interface EmailMessage { to: string; subject: string; text: string }
export interface EmailSender { send(message: EmailMessage): Promise<void> }

export interface EmailEnv {
  /** Sender address, e.g. "Finny <signin@example.com>". The domain must be verified with the provider. */
  EMAIL_FROM: string;
  /** Secret (wrangler secret put RESEND_API_KEY). */
  RESEND_API_KEY?: string;
  /** "true" prints codes to the console instead of sending. Honoured only when BETTER_AUTH_URL is localhost. */
  EMAIL_DEV_LOG?: string;
  BETTER_AUTH_URL: string;
}

const SEND_TIMEOUT_MS = 10_000;

export function resendSender(apiKey: string, from: string, fetchFn: typeof fetch = (...a) => fetch(...a)): EmailSender {
  return {
    async send({ to, subject, text }) {
      const res = await fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject, text }),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      // The response body can echo the address, so only the status is kept.
      if (!res.ok) throw new Error(`email provider responded ${res.status}`);
    },
  };
}

function isLocalhost(url: string): boolean {
  try { return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname); } catch { return false; }
}

export function devLogEnabled(env: Partial<EmailEnv>): boolean {
  return env.EMAIL_DEV_LOG === 'true' && isLocalhost(env.BETTER_AUTH_URL ?? '');
}

export function createEmailSender(env: EmailEnv): EmailSender {
  if (env.RESEND_API_KEY) return resendSender(env.RESEND_API_KEY, env.EMAIL_FROM);
  if (devLogEnabled(env)) return { send: async (m) => { console.log(`[dev email] to ${m.to}: ${m.text}`); } };
  throw new Error('No email sender configured'); // unreachable after assertConfigured
}

export function signInCodeMessage(to: string, code: string, ttlSeconds: number): EmailMessage {
  return {
    to,
    subject: 'Your Finny sign-in code',
    text: `${code} is your Finny sign-in code. It expires in ${Math.round(ttlSeconds / 60)} minutes.\n\nIf you did not ask for it, you can ignore this email.`,
  };
}
