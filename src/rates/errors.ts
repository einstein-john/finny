/**
 * Provider error types. Messages are deliberately generic: they never include the request URL,
 * query string, or response body, so nothing leaks into logs or UI.
 */
export class RatesNetworkError extends Error {
  readonly kind = 'network' as const;

  constructor(message = 'Exchange-rate service could not be reached') {
    super(message);
    this.name = 'RatesNetworkError';
  }
}

export class RatesInvalidResponseError extends Error {
  readonly kind = 'invalid' as const;

  constructor(message = 'Exchange-rate service returned an invalid response') {
    super(message);
    this.name = 'RatesInvalidResponseError';
  }
}
