import type { BaseData } from '../shared/base';
import type { NameLookup } from './recurringDisplay';

/** Adapts shared base data (accounts, categories) to the lookup the display helpers take. */
export function namesFrom(base: BaseData): NameLookup {
  const categories = new Map(base.categories.map((c) => [c.id, c.name]));
  return { account: (id) => base.accountName(id), category: (id) => categories.get(id) };
}
