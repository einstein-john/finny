import type { AccountType } from '../../../contracts/services';
import type { IconName } from '../../components';
import { exponentOf } from '../../../domain/currency';

export const ACCOUNT_TYPES: { value: AccountType; label: string; icon: IconName }[] = [
  { value: 'bank', label: 'Bank account', icon: 'bank' },
  { value: 'cash', label: 'Cash', icon: 'cash' },
  { value: 'card', label: 'Card', icon: 'card' },
  { value: 'savings', label: 'Savings', icon: 'savings' },
  { value: 'other', label: 'Other', icon: 'other' },
];

export const accountTypeMeta = (t: AccountType) => ACCOUNT_TYPES.find((x) => x.value === t) ?? ACCOUNT_TYPES[4];

/** Integer minor units -> plain decimal text for an input ("12.50"). String arithmetic only, no floats. */
export function minorToPlain(minor: number, currency: string): string {
  const exp = exponentOf(currency);
  const neg = minor < 0;
  const digits = String(Math.abs(minor)).padStart(exp + 1, '0');
  const text = exp === 0 ? digits : `${digits.slice(0, -exp)}.${digits.slice(-exp)}`;
  return neg ? `-${text}` : text;
}
