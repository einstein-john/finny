/** Enum registry (ADR-010, MVP subset). The enum_values table + reconcile hash are deferred. */
export const ACCOUNT_TYPE = { cash: 'cash', bank: 'bank', card: 'card', savings: 'savings', other: 'other' } as const;
export const FLOW_KIND = { expense: 'expense', income: 'income' } as const;
export const TRANSACTION_SOURCE = {
  manual: 'manual', chat_keyword: 'chat_keyword', chat_llm: 'chat_llm', receipt_ocr: 'receipt_ocr',
} as const;
export const RECEIPT_PARSE_STATUS = {
  pending: 'pending', parsed: 'parsed', failed: 'failed', confirmed: 'confirmed',
} as const;
export const CHAT_ROLE = { user: 'user', assistant: 'assistant', system: 'system' } as const;
export const CHAT_ENGINE = { keyword: 'keyword', llm: 'llm' } as const;
export const CHAT_DRAFT_STATUS = { proposed: 'proposed', confirmed: 'confirmed', discarded: 'discarded' } as const;

export const ENUMS = {
  account_type: ACCOUNT_TYPE,
  flow_kind: FLOW_KIND,
  transaction_source: TRANSACTION_SOURCE,
  receipt_parse_status: RECEIPT_PARSE_STATUS,
  chat_role: CHAT_ROLE,
  chat_engine: CHAT_ENGINE,
  chat_draft_status: CHAT_DRAFT_STATUS,
} as const;

export type EnumName = keyof typeof ENUMS;

export interface EnumEntry {
  code: string;
  deprecated?: boolean;
  /** Code that supersedes this one; chains are followed to the final code. */
  replacedBy?: string;
}

export interface EnumRegistry {
  /** Resolves deprecated->replacedBy chains. Unknown codes (from newer versions) pass through unchanged. */
  normalizeEnum(name: string, code: string): string;
  /** True only for known, non-deprecated codes (after resolving chains). Use for validating writes. */
  isValid(name: string, code: string): boolean;
}

/** Builds a registry, rejecting dangling replacedBy targets, cycles and duplicate codes. */
export function createEnumRegistry(entries: Readonly<Record<string, readonly EnumEntry[]>>): EnumRegistry {
  const resolved = new Map<string, Map<string, string>>(); // enum -> code -> final code
  const known = new Map<string, Map<string, EnumEntry>>();
  for (const [name, list] of Object.entries(entries)) {
    const byCode = new Map<string, EnumEntry>();
    for (const e of list) {
      if (byCode.has(e.code)) throw new Error(`Enum ${name}: duplicate code ${e.code}`);
      byCode.set(e.code, e);
    }
    const finals = new Map<string, string>();
    for (const e of list) {
      const seen = new Set<string>([e.code]);
      let cur = e;
      while (cur.replacedBy !== undefined) {
        const next = byCode.get(cur.replacedBy);
        if (!next) throw new Error(`Enum ${name}: ${cur.code} replacedBy dangling code ${cur.replacedBy}`);
        if (seen.has(next.code)) throw new Error(`Enum ${name}: replacedBy cycle at ${next.code}`);
        seen.add(next.code);
        cur = next;
      }
      finals.set(e.code, cur.code);
    }
    known.set(name, byCode);
    resolved.set(name, finals);
  }
  return {
    normalizeEnum: (name, code) => resolved.get(name)?.get(code) ?? code,
    isValid: (name, code) => {
      const final = resolved.get(name)?.get(code);
      if (final === undefined) return false;
      return known.get(name)?.get(final)?.deprecated !== true;
    },
  };
}

const defaultEntries: Record<string, EnumEntry[]> = {};
for (const [name, map] of Object.entries(ENUMS)) {
  defaultEntries[name] = Object.values(map).map((code) => ({ code }));
}
export const enumRegistry: EnumRegistry = createEnumRegistry(defaultEntries);
export const normalizeEnum = enumRegistry.normalizeEnum;
export const isValid = enumRegistry.isValid;
