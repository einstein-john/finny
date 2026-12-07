import { describe, it, expect } from '@jest/globals';
import { createEnumRegistry, normalizeEnum, isValid, ENUMS } from './enums';

describe('default registry', () => {
  it('knows all codes', () => {
    expect(isValid('account_type', 'cash')).toBe(true);
    expect(isValid('flow_kind', 'transfer')).toBe(false);
    expect(isValid('transaction_kind', 'transfer')).toBe(true);
    expect(isValid('category_kind', 'transfer')).toBe(false);
    expect(isValid('transaction_source', 'recurring')).toBe(true);
    expect(isValid('llm_runtime', 'llama_rn')).toBe(true);
    expect(isValid('occurrence_status', 'skipped')).toBe(true);
    expect(isValid('rates_mode', 'auto')).toBe(true);
    expect(isValid('nope', 'x')).toBe(false);
    expect(Object.keys(ENUMS)).toHaveLength(15);
  });
  it('passes unknown codes through unchanged', () => {
    expect(normalizeEnum('account_type', 'crypto')).toBe('crypto');
    expect(normalizeEnum('unknown_enum', 'z')).toBe('z');
  });
});

describe('createEnumRegistry', () => {
  it('resolves chains to the final code', () => {
    const r = createEnumRegistry({
      e: [
        { code: 'a', deprecated: true, replacedBy: 'b' },
        { code: 'b', deprecated: true, replacedBy: 'c' },
        { code: 'c' },
      ],
    });
    expect(r.normalizeEnum('e', 'a')).toBe('c');
    expect(r.normalizeEnum('e', 'c')).toBe('c');
    expect(r.isValid('e', 'a')).toBe(true);
  });
  it('merges two codes into one', () => {
    const r = createEnumRegistry({
      e: [{ code: 'x', deprecated: true, replacedBy: 'z' }, { code: 'y', deprecated: true, replacedBy: 'z' }, { code: 'z' }],
    });
    expect(r.normalizeEnum('e', 'x')).toBe(r.normalizeEnum('e', 'y'));
  });
  it('deprecated without replacement is not valid for writes', () => {
    const r = createEnumRegistry({ e: [{ code: 'old', deprecated: true }] });
    expect(r.isValid('e', 'old')).toBe(false);
    expect(r.normalizeEnum('e', 'old')).toBe('old');
  });
  it('rejects cycles, self-cycles, dangling and duplicates', () => {
    expect(() => createEnumRegistry({ e: [{ code: 'a', replacedBy: 'b' }, { code: 'b', replacedBy: 'a' }] })).toThrow(/cycle/);
    expect(() => createEnumRegistry({ e: [{ code: 'a', replacedBy: 'a' }] })).toThrow(/cycle/);
    expect(() => createEnumRegistry({ e: [{ code: 'a', replacedBy: 'zz' }] })).toThrow(/dangling/);
    expect(() => createEnumRegistry({ e: [{ code: 'a' }, { code: 'a' }] })).toThrow(/duplicate/);
  });
});
