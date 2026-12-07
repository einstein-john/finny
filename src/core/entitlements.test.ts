import { describe, expect, it } from '@jest/globals';
import { DEFAULT_FEATURE_FLAGS, FEATURE_NAMES, type FeatureName, hasFeature } from './entitlements';

describe('hasFeature', () => {
  it.each(FEATURE_NAMES)('enables %s by default', (name) => {
    expect(hasFeature(name)).toBe(true);
  });

  it('bundled defaults cover every feature name', () => {
    expect(Object.keys(DEFAULT_FEATURE_FLAGS).sort()).toEqual([...FEATURE_NAMES].sort());
  });

  it('fails closed for a name that is not a feature (untyped callers)', () => {
    expect(hasFeature('not_a_feature' as FeatureName)).toBe(false);
    expect(hasFeature('constructor' as FeatureName)).toBe(false);
  });

  it('rejects an unknown feature name at compile time', () => {
    // @ts-expect-error 'sms_export' is not a FeatureName
    hasFeature('sms_export');
  });
});
