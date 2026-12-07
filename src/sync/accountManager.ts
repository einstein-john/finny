import type { SqlDb } from '../contracts/db';
import { SYNC_TABLES, type SyncReport, type SyncTransport, type TokenStore } from '../contracts/sync';
import { markAllPending } from '../db/syncHelpers';
import type { SyncEngine } from './engine';
import { bumpSyncEpoch, readSyncEpoch, resetSyncState } from './syncState';

export type AccountState = 'signed_out' | 'signed_in';
export type MigrationChoice = 'merge' | 'replace_local' | 'replace_account';

export type EnableResult =
  | { outcome: 'signed_out' }
  | { outcome: 'error'; code: string }
  | { outcome: 'synced'; report: SyncReport }
  /** Empty device, account has data (reinstall / new device). Call restoreFromAccount() after the user agrees. */
  | { outcome: 'restore_from_account' }
  /** Both sides have data. `options` are the choices currently implemented; replace_account is deferred (needs a server endpoint). */
  | { outcome: 'needs_choice'; needsChoice: readonly MigrationChoice[]; options: readonly MigrationChoice[] };

export type ApplyChoiceResult = { outcome: 'synced'; report: SyncReport } | { outcome: 'unsupported' } | { outcome: 'confirmation_required' } | { outcome: 'signed_out' } | { outcome: 'error'; code: string };

export interface AccountSyncDeps {
  db: SqlDb;
  transport: SyncTransport;
  engine: SyncEngine;
  tokenStore: TokenStore;
  now?: () => number;
}

const ENABLED_KEY = 'sync.enabled';
const OFFERED: readonly MigrationChoice[] = ['merge', 'replace_local'];

/**
 * ADR-007 account lifecycle. Sign-in/up is done by the UI via the Better Auth client, which hands the token to
 * onSignedIn(). The token lives only in the TokenStore.
 */
export class AccountSyncManager {
  private readonly now: () => number;
  constructor(private readonly d: AccountSyncDeps) { this.now = d.now ?? Date.now; }

  async state(): Promise<AccountState> { return (await this.d.tokenStore.get()) ? 'signed_in' : 'signed_out'; }

  /** True when the scheduler may sync: signed in AND sync was enabled on this device. */
  async isSyncActive(): Promise<boolean> { return (await this.state()) === 'signed_in' && this.isEnabled(); }

  isEnabled(): boolean {
    return this.d.db.get("SELECT 1 AS x FROM app_settings WHERE key = ?", [ENABLED_KEY]) !== undefined;
  }

  async onSignedIn(token: string): Promise<void> { await this.d.tokenStore.set(token); }

  async enableSyncOnThisDevice(): Promise<EnableResult> {
    if ((await this.state()) === 'signed_out') return { outcome: 'signed_out' };
    let serverHasData: boolean;
    try {
      const probe = await this.d.transport.pull({ cursor: null, limit: 1 }); // read-only; cursor is not stored
      serverHasData = probe.changes.length > 0;
    } catch (e) { return { outcome: 'error', code: errCode(e) }; }
    const localHasData = this.localHasData();

    if (!localHasData && serverHasData) return { outcome: 'restore_from_account' };
    if (localHasData && serverHasData) return { outcome: 'needs_choice', needsChoice: OFFERED, options: OFFERED };
    if (localHasData) this.queueEverything();
    this.setEnabled(true);
    return { outcome: 'synced', report: await this.d.engine.run() };
  }

  /** After 'restore_from_account': pulls the whole account into this (empty) device. */
  async restoreFromAccount(): Promise<ApplyChoiceResult> {
    if ((await this.state()) === 'signed_out') return { outcome: 'signed_out' };
    this.setEnabled(true);
    return { outcome: 'synced', report: await this.d.engine.run() };
  }

  /**
   * merge: every local row is pushed as an ordinary change; the server resolves by version/edited_at (ADR-014).
   *   Rows with different ids but the same meaning (e.g. two seeded 'Groceries' categories) are NOT deduplicated.
   * replace_local: DESTROYS local accounts/categories/transactions/budgets/recurring data, then pulls the account.
   *   Requires opts.confirmed === true (the caller shows the confirmation). Chat and receipts are kept.
   * replace_account: deferred (needs a server endpoint to wipe the account's data).
   */
  async applyChoice(choice: MigrationChoice, opts: { confirmed?: boolean } = {}): Promise<ApplyChoiceResult> {
    if ((await this.state()) === 'signed_out') return { outcome: 'signed_out' };
    if (choice === 'replace_account') return { outcome: 'unsupported' };
    if (choice === 'replace_local') {
      if (opts.confirmed !== true) return { outcome: 'confirmation_required' };
      this.wipeLocalUserData();
    } else if (choice === 'merge') {
      this.queueEverything();
    } else return { outcome: 'unsupported' };
    this.setEnabled(true);
    return { outcome: 'synced', report: await this.d.engine.run() };
  }

  /**
   * Keeps ALL local data on the device. Clears the token, cursor and sync_state, forgets the old account's
   * versions (base_version = 0, rows marked pending) and drops its queued outbox rows; enabling sync again
   * re-queues everything. Soft-deleted rows are not re-queued.
   */
  async signOut(): Promise<void> {
    await this.d.tokenStore.clear();
    const db = this.d.db;
    db.transaction(() => {
      db.run('DELETE FROM app_settings WHERE key = ?', [ENABLED_KEY]);
      resetSyncState(db, this.now());
      this.dropAccountBinding();
      bumpSyncEpoch(db, this.now()); // re-queued inserts after the next sign-in get fresh idempotency keys
    });
  }

  private localHasData(): boolean {
    return SYNC_TABLES.some((t) => this.d.db.get(`SELECT 1 AS x FROM ${t} LIMIT 1`) !== undefined);
  }

  private setEnabled(on: boolean): void {
    if (on) this.d.db.run("INSERT OR REPLACE INTO app_settings (key, value_json, updated_at) VALUES (?, 'true', ?)", [ENABLED_KEY, this.now()]);
    else this.d.db.run('DELETE FROM app_settings WHERE key = ?', [ENABLED_KEY]);
  }

  private clearOutbox(): void {
    this.d.db.run(`DELETE FROM outbox WHERE entity IN (${SYNC_TABLES.map(() => '?').join(',')})`, [...SYNC_TABLES]);
  }

  private dropAccountBinding(): void {
    const db = this.d.db;
    this.clearOutbox();
    for (const t of SYNC_TABLES) db.run(`UPDATE ${t} SET base_version = 0, sync_status = 'pending'`);
  }

  private queueEverything(): void {
    this.d.db.transaction(() => {
      resetSyncState(this.d.db, this.now());
      this.dropAccountBinding();
      markAllPending(this.d.db, this.now, readSyncEpoch(this.d.db));
    });
  }

  private wipeLocalUserData(): void {
    const db = this.d.db;
    db.transaction(() => {
      db.run('PRAGMA defer_foreign_keys = ON');
      db.run('UPDATE receipts SET transaction_id = NULL WHERE transaction_id IS NOT NULL');
      for (const t of [...SYNC_TABLES].reverse()) db.run(`DELETE FROM ${t}`);
      this.clearOutbox();
      resetSyncState(db, this.now());
    });
  }
}

function errCode(e: unknown): string {
  return e instanceof Error && 'kind' in e ? String((e as { kind: unknown }).kind) : 'unexpected';
}
