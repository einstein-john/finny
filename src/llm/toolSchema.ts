/**
 * JSON schema for the 7 ToolCall variants (src/contracts/chat.ts). Used for grammar-constrained decoding.
 * llama.rn converts `json_schema` to a grammar natively, so no hand-written GBNF is needed.
 * The schema only constrains SHAPE; validate.ts enforces the real slot rules against the ChatContext.
 */
const DATE = { type: 'string', pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' } as const;
const NULLABLE_ID = { anyOf: [{ type: 'string' }, { type: 'null' }] } as const;
const KIND = { type: 'string', enum: ['expense', 'income'] } as const;
const NO_ARGS = { type: 'object', properties: {}, additionalProperties: false } as const;

function variant(tool: string, args: object, required: string[] | null): object {
  return required === null
    ? { type: 'object', properties: { tool: { const: tool } }, required: ['tool'], additionalProperties: false }
    : {
        type: 'object',
        properties: { tool: { const: tool }, args: { ...args, required } },
        required: ['tool', 'args'],
        additionalProperties: false,
      };
}

export const TOOL_NAMES = [
  'add_transaction', 'delete_transaction', 'set_budget', 'query_totals', 'list_transactions', 'scan_receipt', 'help',
] as const;

export const TOOL_JSON_SCHEMA: object = {
  oneOf: [
    variant('add_transaction', {
      type: 'object',
      properties: {
        kind: KIND,
        amountMinor: { type: 'integer' },
        currency: { type: 'string' },
        accountId: { type: 'string' },
        categoryId: NULLABLE_ID,
        occurredOn: DATE,
        merchant: { type: 'string' },
        note: { type: 'string' },
      },
      additionalProperties: false,
    }, ['kind', 'amountMinor', 'currency', 'accountId', 'categoryId', 'occurredOn']),
    variant('delete_transaction', {
      type: 'object', properties: { target: { const: 'last' } }, additionalProperties: false,
    }, ['target']),
    variant('set_budget', {
      type: 'object',
      properties: { categoryId: NULLABLE_ID, amountMinor: { type: 'integer' }, currency: { type: 'string' }, periodStart: DATE },
      additionalProperties: false,
    }, ['categoryId', 'amountMinor', 'currency', 'periodStart']),
    variant('query_totals', {
      type: 'object',
      properties: { from: DATE, to: DATE, kind: KIND, categoryId: NULLABLE_ID },
      additionalProperties: false,
    }, ['from', 'to', 'kind', 'categoryId']),
    variant('list_transactions', {
      type: 'object', properties: { limit: { type: 'integer' }, categoryId: NULLABLE_ID }, additionalProperties: false,
    }, ['limit', 'categoryId']),
    variant('scan_receipt', NO_ARGS, []),
    variant('help', {}, null),
  ],
};
