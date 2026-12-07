/**
 * Feature gating (build-plan D10, ADR-001).
 *
 * `hasFeature` is the ONLY check any gated feature may use. Later it maps to RevenueCat entitlements
 * AND remote flags; call sites do not change when that happens.
 * Today every feature is on: the bundled defaults below enable all of them.
 */

export const FEATURE_NAMES = [
  'receipt_scan',
  'chat_keyword',
  'chat_llm',
  'sync',
  'export_backup',
] as const;

export type FeatureName = (typeof FEATURE_NAMES)[number];

export type FeatureFlags = Readonly<Record<FeatureName, boolean>>;

/** Bundled defaults. Every feature is enabled until paywall or remote flags say otherwise. */
export const DEFAULT_FEATURE_FLAGS: FeatureFlags = {
  receipt_scan: true,
  chat_keyword: true,
  chat_llm: true,
  sync: true,
  export_backup: true,
};

/**
 * Returns whether the named feature is enabled for this user.
 * Fails closed: an unknown name (possible from untyped JS callers) returns false.
 */
export function hasFeature(name: FeatureName): boolean {
  return Object.prototype.hasOwnProperty.call(DEFAULT_FEATURE_FLAGS, name) && DEFAULT_FEATURE_FLAGS[name] === true;
}
