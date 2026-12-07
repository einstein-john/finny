import { describe, it, expect } from '@jest/globals';
import { uuidv4, uuidv5, setRandomSource, APP_NAMESPACE } from './ids';

const DNS = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
const RE = /^[0-9a-f]{8}-[0-9a-f]{4}-([45])[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('ids', () => {
  it('v4 is unique and well-formed', () => {
    const a = uuidv4();
    expect(RE.exec(a)?.[1]).toBe('4');
    expect(uuidv4()).not.toBe(a);
  });
  it('v5 matches published RFC vector', () => {
    expect(uuidv5('python.org', DNS)).toBe('886313e1-3b8a-5372-9b90-0c9aee199e5d');
    expect(uuidv5('www.example.com', DNS)).toBe('2ed6657d-e927-568b-95e1-2665a8aea6a2');
  });
  it('v5 handles long and non-ascii names', () => {
    expect(uuidv5('é'.repeat(100))).toBe('b3fce1c7-ab7c-5943-b0b1-1c9ef1cddcef'); // vs uuid pkg
    expect(uuidv5('日本')).toBe(uuidv5('日本'));
  });
  it('v5 is deterministic and name-sensitive', () => {
    expect(uuidv5('receipt:1')).toBe(uuidv5('receipt:1'));
    expect(uuidv5('receipt:1')).not.toBe(uuidv5('receipt:2'));
    expect(uuidv5('x', APP_NAMESPACE)).toBe(uuidv5('x'));
    expect(() => uuidv5('x', 'bad')).toThrow();
  });
});

describe('uuidv4 random source (Hermes has no global crypto)', () => {
  const g = globalThis as { crypto?: unknown };
  it('falls back to the injected source when the global is missing, and throws when neither exists', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true, writable: true });
    try {
      setRandomSource(null);
      expect(() => uuidv4()).toThrow('No secure random source');
      setRandomSource((n) => new Uint8Array(n).fill(0xab));
      expect(uuidv4()).toMatch(/^abababab-abab-4bab-abab-abababababab$/);
      setRandomSource(() => new Uint8Array(3)); // wrong length is refused, never used
      expect(() => uuidv4()).toThrow('No secure random source');
    } finally {
      setRandomSource(null);
      if (original) Object.defineProperty(globalThis, 'crypto', original); else delete g.crypto;
    }
  });
});
