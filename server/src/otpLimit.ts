/**
 * Caps codes per email address. Better Auth limits by client IP only, which does not stop someone rotating IPs
 * from flooding one inbox, or from requesting code after code to get more guesses.
 * The address is stored only as a keyed hash.
 */
export const OTP_SEND_LIMIT = { max: 5, windowMs: 60 * 60 * 1000 } as const;

/** Runs one statement and returns its first row. D1: `db.prepare(sql).bind(...params).first()`. */
export type QueryFirst = (sql: string, params: (string | number)[]) => Promise<Record<string, unknown> | null>;

export async function emailKey(email: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(email.trim().toLowerCase()));
  return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Counts this request and says whether a code may be sent. One atomic upsert, so parallel requests cannot slip through. */
export async function takeOtpSend(query: QueryFirst, key: string, now: number): Promise<boolean> {
  const windowStartedBefore = now - OTP_SEND_LIMIT.windowMs;
  const row = await query(
    `INSERT INTO otp_send_limit (email_key, window_start, count) VALUES (?1, ?2, 1)
     ON CONFLICT (email_key) DO UPDATE SET
       count = CASE WHEN window_start <= ?3 THEN 1 ELSE count + 1 END,
       window_start = CASE WHEN window_start <= ?3 THEN ?2 ELSE window_start END
     RETURNING count`,
    [key, now, windowStartedBefore],
  );
  return typeof row?.count === 'number' && row.count <= OTP_SEND_LIMIT.max;
}

export const PURGE_OTP_LIMIT_SQL = 'DELETE FROM otp_send_limit WHERE window_start <= ?1';
