import { describe, expect, it } from '@jest/globals';
import {
  type AnalyticsEvent,
  type AnalyticsProps,
  type AnalyticsSink,
  createAnalytics,
  sanitizeProps,
  track,
} from './analytics';

function recordingSink(): AnalyticsSink & { sent: { event: AnalyticsEvent; props: AnalyticsProps }[] } {
  const sent: { event: AnalyticsEvent; props: AnalyticsProps }[] = [];
  return {
    sent,
    send(event, props) {
      sent.push({ event, props });
    },
  };
}

describe('analytics consent', () => {
  it('defaults to no consent', () => {
    const sink = recordingSink();
    const analytics = createAnalytics(sink);
    expect(analytics.hasConsent()).toBe(false);
  });

  it('sends nothing without consent', () => {
    const sink = recordingSink();
    const analytics = createAnalytics(sink);
    analytics.track('screen_viewed', { screen: 'home' });
    analytics.track('chat_message_sent', { source: 'chat_keyword' });
    expect(sink.sent).toEqual([]);
  });

  it('sends after consent is granted and stops after it is withdrawn', () => {
    const sink = recordingSink();
    const analytics = createAnalytics(sink);
    analytics.setConsent(true);
    analytics.track('screen_viewed', { screen: 'home' });
    analytics.setConsent(false);
    analytics.track('screen_viewed', { screen: 'budget' });
    expect(sink.sent).toEqual([{ event: 'screen_viewed', props: { screen: 'home' } }]);
  });

  it('the module-level track is a no-op with no sink wired and no consent', () => {
    expect(() => track('onboarding_completed')).not.toThrow();
  });
});

describe('analytics free text is never forwarded', () => {
  it('strips string values that are not in the enum allowlist', () => {
    const sink = recordingSink();
    const analytics = createAnalytics(sink, true);
    const hostile = { source: 'buy coffee at my bank 1234', screen: 'home' } as unknown as AnalyticsProps;
    analytics.track('chat_message_sent', hostile);
    expect(sink.sent).toEqual([{ event: 'chat_message_sent', props: { screen: 'home' } }]);
    expect(JSON.stringify(sink.sent)).not.toContain('coffee');
  });

  it('strips unknown keys even when the value is allowed', () => {
    const sink = recordingSink();
    const analytics = createAnalytics(sink, true);
    analytics.track('chat_message_sent', { note: 'manual' } as unknown as AnalyticsProps);
    expect(sink.sent[0].props).toEqual({});
  });

  it('strips non-finite numbers', () => {
    expect(sanitizeProps({ count: Number.NaN, duration_ms: Infinity } as AnalyticsProps)).toEqual({});
  });

  it('drops events that are not allowlisted at runtime', () => {
    const sink = recordingSink();
    const analytics = createAnalytics(sink, true);
    analytics.track('user_typed_text' as unknown as AnalyticsEvent, {});
    expect(sink.sent).toEqual([]);
  });

  it('keeps booleans, numbers and allowlisted enums', () => {
    const props: AnalyticsProps = { result: 'ok', count: 3, duration_ms: 120, account_type: 'card' };
    expect(sanitizeProps(props)).toEqual(props);
  });
});

describe('analytics compile-time restrictions', () => {
  it('rejects an event name that is not allowlisted', () => {
    const analytics = createAnalytics(recordingSink(), true);
    // @ts-expect-error 'user_typed_text' is not an allowlisted event
    analytics.track('user_typed_text', {});
  });

  it('rejects a free-form string prop value', () => {
    const analytics = createAnalytics(recordingSink(), true);
    // @ts-expect-error a literal that is not in ANALYTICS_ENUM_VALUES is rejected
    analytics.track('chat_message_sent', { source: 'my free text' });
  });

  it('rejects a string-typed variable as a prop value', () => {
    const analytics = createAnalytics(recordingSink(), true);
    const userText: string = 'pay rent to landlord';
    // @ts-expect-error a plain string cannot be a prop value
    analytics.track('chat_message_sent', { source: userText });
  });

  it('rejects a prop key that is not allowlisted', () => {
    const analytics = createAnalytics(recordingSink(), true);
    // @ts-expect-error 'text' is not an allowlisted prop key
    analytics.track('chat_message_sent', { text: 'hello' });
  });
});
