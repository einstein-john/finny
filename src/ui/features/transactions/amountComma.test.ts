import { describe, expect, it } from '@jest/globals';
import { parseAmountInput } from './amountInput';

describe('parseAmountInput with a comma keyboard', () => {
  it('reads an unambiguous decimal comma', () => {
    expect(parseAmountInput('12,50', 'TRY')).toEqual({ minor: 1250 });
    expect(parseAmountInput('12,5', 'EUR')).toEqual({ minor: 1250 });
  });
  it('still refuses text that could be a thousands group', () => {
    expect(parseAmountInput('1,234', 'EUR')).toHaveProperty('error');
  });
});
