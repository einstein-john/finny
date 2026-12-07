/**
 * Single seam between the money/budget feature screens and modules owned by other work-streams
 * (service provider, entitlements, analytics). Screens import from here only.
 */
export { useServices } from '../../providers/ServicesProvider';
export { hasFeature } from '../../../core/entitlements';
export { track } from '../../../core/analytics';
