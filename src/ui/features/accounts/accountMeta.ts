import type { AccountType } from '../../../contracts/services';
import type { MessageKey } from '../../../i18n';
import type { IconName } from '../../components';
import { exponentOf } from '../../../domain/currency';

/** `labelKey` is a translation key; resolve it with t() where it is shown. */
export const ACCOUNT_TYPES: { value: AccountType; labelKey: MessageKey; icon: IconName }[] = [
  { value: 'bank', labelKey: 'accounts.type.bank', icon: 'bank' },
  { value: 'cash', labelKey: 'accounts.type.cash', icon: 'cash' },
  { value: 'card', labelKey: 'accounts.type.card', icon: 'card' },
  { value: 'savings', labelKey: 'accounts.type.savings', icon: 'savings' },
  { value: 'other', labelKey: 'accounts.type.other', icon: 'other' },
];

export const accountTypeMeta = (type: AccountType) => ACCOUNT_TYPES.find((x) => x.value === type) ?? ACCOUNT_TYPES[4];

/** Integer minor units -> plain decimal text for an input ("12.50"). String arithmetic only, no floats. */
export function minorToPlain(minor: number, currency: string): string {
  const exp = exponentOf(currency);
  const neg = minor < 0;
  const digits = String(Math.abs(minor)).padStart(exp + 1, '0');
  const text = exp === 0 ? digits : `${digits.slice(0, -exp)}.${digits.slice(-exp)}`;
  return neg ? `-${text}` : text;
}
