import { describe, it, expect, jest } from '@jest/globals';
import { createLockController } from './lockController';

describe('LockController', () => {
  it('starts locked and unlocks', () => {
    const c = createLockController();
    expect(c.state()).toBe('locked');
    c.unlock();
    expect(c.state()).toBe('unlocked');
  });
  it('stays unlocked within grace, locks at/after grace (default 30s)', () => {
    const c = createLockController();
    c.unlock(); c.onBackground(1000); c.onForeground(30_999);
    expect(c.state()).toBe('unlocked');
    c.onBackground(40_000); c.onForeground(70_000);
    expect(c.state()).toBe('locked');
  });
  it('honours custom grace and fails closed on clock rollback or missing background', () => {
    const c = createLockController({ graceMs: 5000 });
    c.unlock(); c.onBackground(1000); c.onForeground(7000);
    expect(c.state()).toBe('locked');
    c.unlock(); c.onBackground(10_000); c.onForeground(5000);
    expect(c.state()).toBe('locked');
    c.unlock(); c.onForeground(5000);
    expect(c.state()).toBe('locked');
  });
});
