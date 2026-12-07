/**
 * Auth port for the Account & sync screens.
 *
 * OPEN DECISION: the server has no sign-up/sign-in method enabled yet (email code, magic link or email + password all
 * need an email sender). Until that is decided, the only implementation is the stub below. It does not sign anyone in,
 * does not store credentials and does not talk to any backend. When a method is chosen, add its steps to this port
 * (for example requestCode / verifyCode) and a real implementation; the screens only depend on this interface.
 */
export type AuthOutcome =
  | { status: 'signed_in'; token: string }
  | { status: 'not_available' }
  | { status: 'cancelled' }
  | { status: 'error'; code: 'network' | 'invalid' | 'rate_limited' | 'unexpected' };

export interface AuthClient {
  /** False while the server has no sign-in or sign-up method enabled. */
  isAvailable(): boolean;
  /** Starts the sign-in / account creation flow. The caller hands a returned token to AccountSyncManager.onSignedIn(). */
  signIn(): Promise<AuthOutcome>;
}

/** STUB: always 'not_available'. Replace once the server enables a sign-up method. */
export const stubAuthClient: AuthClient = {
  isAvailable: () => false,
  signIn: () => Promise.resolve({ status: 'not_available' }),
};
