import { describe, it, expect } from '@jest/globals';
import { openMemoryDb } from './betterSqliteAdapter';

describe('openMemoryDb', () => {
  it('runs, reads, and rolls back; nested transactions join the outer', () => {
    const db = openMemoryDb();
    db.run('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)');
    db.transaction(() => { db.run("INSERT INTO t (v) VALUES ('a')"); db.transaction(() => db.run("INSERT INTO t (v) VALUES ('b')")); });
    expect(db.all('SELECT * FROM t')).toHaveLength(2);
    expect(() => db.transaction(() => {
      db.run("INSERT INTO t (v) VALUES ('c')");
      db.transaction(() => { throw new Error('boom'); });
    })).toThrow('boom');
    expect(db.all('SELECT * FROM t')).toHaveLength(2);
    expect(db.get('SELECT * FROM t WHERE v = ?', ['zzz'])).toBeUndefined();
    db.transaction(() => db.run("INSERT INTO t (v) VALUES ('d')")); // depth reset after failure
    expect(db.all('SELECT * FROM t')).toHaveLength(3);
  });
});
