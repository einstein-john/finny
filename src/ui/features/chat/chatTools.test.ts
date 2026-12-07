import { describe, it, expect } from '@jest/globals';
import { setup } from '../../../services/testUtil';
import { chatTransactionId, executeRead, executeWrite } from './chatTools';
import type { ToolCall } from '../../../contracts/chat';

function fixture() {
  const s = setup();
  const account = s.services.accounts.create({ name: 'Main Card', type: 'card', currency: 'USD' });
  const food = s.services.categories.create({ name: 'Food', kind: 'expense' });
  const add = (amountMinor: number, occurredOn = '2026-11-14'): ToolCall => ({
    name: 'add_transaction',
    args: { kind: 'expense', amountMinor, currency: 'USD', accountId: account.id, categoryId: food.id, occurredOn },
  });
  return { ...s, account, food, add };
}

describe('chat tool execution', () => {
  it('creates once per message id even when Confirm is tapped twice', () => {
    const { services, add } = fixture();
    const first = executeWrite(add(1200), 'm1', services);
    const second = executeWrite(add(1200), 'm1', services);
    expect(first.status).toBe('done');
    expect(second).toMatchObject({ status: 'done', text: 'That was already saved.' });
    expect(services.transactions.list({}, { limit: 10, offset: 0 })).toHaveLength(1);
    expect(services.transactions.list({}, { limit: 1, offset: 0 })[0].id).toBe(chatTransactionId('m1'));
    expect(services.transactions.list({}, { limit: 1, offset: 0 })[0].source).toBe('chat_keyword');
  });

  it('reports a possible duplicate and saves only when confirmed', () => {
    const { services, add } = fixture();
    executeWrite(add(1200), 'm1', services);
    const dup = executeWrite(add(1200), 'm2', services);
    expect(dup.status).toBe('duplicate');
    expect(services.transactions.list({}, { limit: 10, offset: 0 })).toHaveLength(1);
    const ok = executeWrite(add(1200), 'm2', services, { confirmedNotDuplicate: true });
    expect(ok.status).toBe('done');
    expect(services.transactions.list({}, { limit: 10, offset: 0 })).toHaveLength(2);
  });

  it('refuses a currency that does not match the account and writes nothing', () => {
    const { services, account, food } = fixture();
    const out = executeWrite(
      { name: 'add_transaction', args: { kind: 'expense', amountMinor: 500, currency: 'EUR', accountId: account.id, categoryId: food.id, occurredOn: '2026-11-14' } },
      'm1', services,
    );
    expect(out.status).toBe('error');
    expect(services.transactions.list({}, { limit: 10, offset: 0 })).toHaveLength(0);
  });

  it('soft-deletes the target and supports undo', () => {
    const { services, add } = fixture();
    executeWrite(add(1200), 'm1', services);
    const out = executeWrite({ name: 'delete_transaction', args: { target: 'last' } }, 'm2', services);
    expect(out).toMatchObject({ status: 'done' });
    expect(services.transactions.list({}, { limit: 10, offset: 0 })).toHaveLength(0);
    if (out.status === 'done' && out.undoTransactionId) services.transactions.undoDelete(out.undoTransactionId);
    expect(services.transactions.list({}, { limit: 10, offset: 0 })).toHaveLength(1);
  });

  it('sets a budget and sums totals with integer money', () => {
    const { services, add, food } = fixture();
    executeWrite(add(1050), 'm1', services);
    executeWrite(add(2000, '2026-11-15'), 'm2', services);
    const set = executeWrite({ name: 'set_budget', args: { categoryId: food.id, amountMinor: 10000, currency: 'USD', periodStart: '2026-11-01' } }, 'm3', services);
    expect(set.status).toBe('done');
    const out = executeRead(
      { name: 'query_totals', args: { from: '2026-11-01', to: '2026-11-30', kind: 'expense', categoryId: food.id } },
      services, 'USD', (id) => (id === food.id ? 'Food' : 'x'),
    );
    expect(out).toMatchObject({ type: 'text' });
    if (out.type === 'text') {
      expect(out.text).toContain('$30.50');
      expect(out.budgetLine).toBe('31% of your $100.00 budget');
    }
  });
});
