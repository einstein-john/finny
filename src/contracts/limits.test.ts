import { describe, it, expect } from '@jest/globals';
import { migrate } from '../db/migrate';
import { openMemoryDb } from '../db/testing/betterSqliteAdapter';
import { createServices, ValidationError } from '../services';
import { FIELD_LIMITS } from './limits';
import { WIRE_COLUMNS } from '../sync/columns';

function services() {
  const db = openMemoryDb(); migrate(db);
  let n = 0;
  return { db, s: createServices(db, { now: () => 1_700_000_000_000, newId: () => `aaaaaaaa-0000-4000-8000-${String(++n).padStart(12, '0')}` }) };
}

describe('shared field limits (client side)', () => {
  it('rejects a 150-char account name with a clear validation result (the server limit is the same)', () => {
    const { s } = services();
    const call = () => s.accounts.create({ name: 'x'.repeat(150), type: 'cash', currency: 'USD' });
    expect(call).toThrow(ValidationError);
    expect(call).toThrow('Name is too long');
    expect(s.accounts.create({ name: 'x'.repeat(FIELD_LIMITS.name), type: 'cash', currency: 'USD' }).name).toHaveLength(FIELD_LIMITS.name);
  });
  it('applies to category names/icon/color and to renames', () => {
    const { s } = services();
    expect(() => s.categories.create({ name: 'y'.repeat(150), kind: 'expense' })).toThrow('Name is too long');
    expect(() => s.categories.create({ name: 'ok', kind: 'expense', icon: 'i'.repeat(FIELD_LIMITS.icon + 1) })).toThrow('too long');
    expect(() => s.categories.create({ name: 'ok', kind: 'expense', color: 'c'.repeat(FIELD_LIMITS.color + 1) })).toThrow('too long');
    const a = s.accounts.create({ name: 'Cash', type: 'cash', currency: 'USD' });
    expect(() => s.accounts.update(a.id, { name: 'z'.repeat(101) })).toThrow('Name is too long');
  });
  it('existing longer data keeps working: a patch that does not touch the name is accepted', () => {
    const { s, db } = services();
    const a = s.accounts.create({ name: 'Cash', type: 'cash', currency: 'USD' });
    db.run('UPDATE accounts SET name = ? WHERE id = ?', ['L'.repeat(180), a.id]); // legacy value written before the limit
    expect(s.accounts.update(a.id, { sortOrder: 3 }).name).toHaveLength(180);
  });
  it('every limited column is a wire column', () => {
    expect(WIRE_COLUMNS.accounts).toContain('name');
    expect(WIRE_COLUMNS.categories).toEqual(expect.arrayContaining(['icon', 'color']));
    expect(WIRE_COLUMNS.transactions).toEqual(expect.arrayContaining(['merchant', 'note']));
  });
});
