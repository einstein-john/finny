import { setAnalyticsConsent } from '../../../core/analytics';
import type { Services } from '../../../contracts/services';

/** Single settings key for analytics consent. Absent means "no consent" (off by default). */
export const ANALYTICS_CONSENT_KEY = 'analytics_consent';

export function getAnalyticsConsent(services: Services): boolean {
  return services.settings.get<boolean>(ANALYTICS_CONSENT_KEY) === true;
}

/** Persists consent and forwards it to core/analytics (which sends nothing without consent). */
export function applyAnalyticsConsent(services: Services, consent: boolean): void {
  services.settings.set(ANALYTICS_CONSENT_KEY, consent);
  setAnalyticsConsent(consent);
}

/** Restores the stored consent into core/analytics at startup (no write). */
export function restoreAnalyticsConsent(services: Services): void {
  setAnalyticsConsent(getAnalyticsConsent(services));
}
