import { describe, it, expect } from '@jest/globals';
import { JsonNumberLexeme, parseJsonPreservingNumbers } from './rawJson';

describe('parseJsonPreservingNumbers', () => {
  it('keeps numbers as their exact lexemes', () => {
    const value = parseJsonPreservingNumbers('[1.10, 0.1, 1497.290123456789012345]') as JsonNumberLexeme[];

    expect(value.map((n) => n.lexeme)).toEqual(['1.10', '0.1', '1497.290123456789012345']);
    expect(value[0]).toBeInstanceOf(JsonNumberLexeme);
  });

  it('parses strings, literals, nested objects and escapes like JSON', () => {
    const value = parseJsonPreservingNumbers('{"a":"x\\"y\\u0041","b":[true,false,null],"c":{}}');

    expect(value).toEqual({ a: 'x"yA', b: [true, false, null], c: {} });
  });

  it('keeps a "__proto__" key as plain data', () => {
    const value = parseJsonPreservingNumbers('{"__proto__":"safe"}') as Record<string, unknown>;

    expect(Object.getPrototypeOf(value)).toBeNull();
    expect(value.__proto__).toBe('safe');
  });

  it.each([
    ['empty input', ''],
    ['unterminated array', '[1,2'],
    ['leading zero', '[01]'],
    ['bare plus sign', '[+1]'],
    ['unterminated string', '"abc'],
    ['raw control character in string', '"a\nb"'],
    ['trailing comma', '[1,]'],
    ['bad literal', 'tru'],
    ['bad escape', '"\\x"'],
  ])('throws a SyntaxError for %s', (_label, text) => {
    expect(() => parseJsonPreservingNumbers(text)).toThrow(SyntaxError);
  });
});
