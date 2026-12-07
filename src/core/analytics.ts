/**
 * Typed analytics (ADR-001, privacy). No vendor is wired: events go to an AnalyticsSink that the app supplies.
 *
 * Rules enforced here:
 * - Only allowlisted event names. Only allowlisted prop keys.
 * - String prop values must be members of the closed ANALYTICS_ENUM_VALUES union. Free text is rejected
 *   at compile time (the type has no `string`) and stripped at runtime.
 * - Nothing is sent unless consent is granted. Consent defaults to false.
 * - No autocapture: the only way data leaves is an explicit track() call.
 */

export const ANALYTICS_EVENTS = [
  'screen_viewed',
  'receipt_scan_started',
  'receipt_parse_succeeded',
  'receipt_parse_failed',
  'receipt_confirmed',
  'receipt_discarded',
  'chat_message_sent',
  'chat_draft_confirmed',
  'chat_draft_discarded',
  'chat_no_match',
  'lock_type_chosen',
  'onboarding_completed',
  'transaction_added',
  'budget_set',
] as const;

export type AnalyticsEvent = (typeof ANALYTICS_EVENTS)[number];

/** Closed vocabulary for enum-like values. Adding one is a reviewed change. */
export const ANALYTICS_ENUM_VALUES = [
  'manual',
  'receipt_ocr',
  'chat_keyword',
  'chat_llm',
  'expense',
  'income',
  'cash',
  'bank',
  'card',
  'savings',
  'other',
  'ok',
  'error',
  'pin',
  'biometric',
  'home',
  'budget',
  'chat',
  'settings',
  'receipts',
  'onboarding',
  'lock',
] as const;

export type AnalyticsEnum = (typeof ANALYTICS_ENUM_VALUES)[number];

export const ANALYTICS_PROP_KEYS = ['source', 'kind', 'result', 'account_type', 'screen', 'count', 'duration_ms'] as const;

export type AnalyticsPropKey = (typeof ANALYTICS_PROP_KEYS)[number];

export type AnalyticsValue = boolean | number | AnalyticsEnum;

/** Only these keys, and only these value types. A free-form `string` value does not type-check. */
export type AnalyticsProps = Partial<Record<AnalyticsPropKey, AnalyticsValue>>;

export interface AnalyticsSink {
  send(event: AnalyticsEvent, props: AnalyticsProps): void;
}

export interface Analytics {
  track(event: AnalyticsEvent, props?: AnalyticsProps): void;
  setConsent(granted: boolean): void;
  hasConsent(): boolean;
}

const EVENT_SET: ReadonlySet<string> = new Set(ANALYTICS_EVENTS);
const KEY_SET: ReadonlySet<string> = new Set(ANALYTICS_PROP_KEYS);
const ENUM_SET: ReadonlySet<string> = new Set(ANALYTICS_ENUM_VALUES);

/** Keeps only allowlisted keys with booleans, finite numbers, or allowlisted enum strings. */
export function sanitizeProps(props: AnalyticsProps | undefined): AnalyticsProps {
  const clean: Record<string, AnalyticsValue> = {};
  if (!props) return clean;
  for (const [key, value] of Object.entries(props)) {
    if (!KEY_SET.has(key)) continue;
    if (typeof value === 'boolean') {
      clean[key] = value;
    } else if (typeof value === 'number') {
      if (Number.isFinite(value)) clean[key] = value;
    } else if (typeof value === 'string' && ENUM_SET.has(value)) {
      clean[key] = value;
    }
  }
  return clean as AnalyticsProps;
}

export function createAnalytics(sink: AnalyticsSink, initialConsent = false): Analytics {
  let consent = initialConsent;
  return {
    track(event: AnalyticsEvent, props?: AnalyticsProps): void {
      if (!consent) return;
      if (!EVENT_SET.has(event)) return;
      sink.send(event, sanitizeProps(props));
    },
    setConsent(granted: boolean): void {
      consent = granted;
    },
    hasConsent(): boolean {
      return consent;
    },
  };
}

/** Sink used until a vendor is wired. Receives nothing that is not consented. */
export const noopAnalyticsSink: AnalyticsSink = {
  send(): void {},
};

const defaultAnalytics = createAnalytics(noopAnalyticsSink);

export const track: Analytics['track'] = (event, props) => defaultAnalytics.track(event, props);
export const setAnalyticsConsent: Analytics['setConsent'] = (granted) => defaultAnalytics.setConsent(granted);
