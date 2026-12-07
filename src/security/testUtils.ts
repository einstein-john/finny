import type { SecureKeyValueStore } from '../contracts/security';

export class FakeStore implements SecureKeyValueStore {
  data = new Map<string, string>();
  async getItem(k: string) { return this.data.get(k) ?? null; }
  async setItem(k: string, v: string) { this.data.set(k, v); }
  async deleteItem(k: string) { this.data.delete(k); }
}

export function seqRandom(): (n: number) => Uint8Array {
  let c = 1;
  return (n) => Uint8Array.from({ length: n }, () => (c++ * 37) & 0xff);
}
