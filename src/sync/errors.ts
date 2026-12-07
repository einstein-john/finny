export type SyncErrorKind = 'network' | 'timeout' | 'auth' | 'rate_limited' | 'server' | 'client' | 'protocol';

/** Generic transport error. Never carries URLs, tokens, headers or response bodies. */
export class SyncTransportError extends Error {
  constructor(
    public readonly kind: SyncErrorKind,
    public readonly status: number | null = null,
    public readonly retryAfterMs: number | null = null,
  ) {
    super(status === null ? `Sync request failed (${kind})` : `Sync request failed (${kind}, HTTP ${status})`);
    this.name = 'SyncTransportError';
  }
  get retryable(): boolean {
    return this.kind === 'network' || this.kind === 'timeout' || this.kind === 'server' || this.kind === 'rate_limited';
  }
}
