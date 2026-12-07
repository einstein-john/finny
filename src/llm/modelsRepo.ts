import type { SqlDb } from '../contracts/db';

/** Reference DDL; the real migration is owned by the db layer. Partial unique index enforces at most one active model. */
export const LLM_MODELS_DDL = `
CREATE TABLE IF NOT EXISTS llm_models (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, runtime TEXT NOT NULL, size_bytes INTEGER, source_url TEXT,
  checksum TEXT, local_path TEXT, status TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, downloaded_at INTEGER
);`;

export type LlmModelStatus = 'downloading' | 'paused' | 'ready' | 'failed';

export interface LlmModelRow {
  id: string;
  name: string;
  runtime: string;
  sizeBytes: number | null;
  sourceUrl: string | null;
  checksum: string | null;
  localPath: string | null;
  status: LlmModelStatus;
  isActive: boolean;
  createdAt: number;
  downloadedAt: number | null;
}

interface Raw {
  id: string; name: string; runtime: string; size_bytes: number | null; source_url: string | null; checksum: string | null;
  local_path: string | null; status: LlmModelStatus; is_active: number; created_at: number; downloaded_at: number | null;
}

const toRow = (r: Raw): LlmModelRow => ({
  id: r.id, name: r.name, runtime: r.runtime, sizeBytes: r.size_bytes, sourceUrl: r.source_url, checksum: r.checksum,
  localPath: r.local_path, status: r.status, isActive: r.is_active === 1, createdAt: r.created_at, downloadedAt: r.downloaded_at,
});

export class LlmModelsRepo {
  constructor(private readonly db: SqlDb) {}

  get(id: string): LlmModelRow | undefined {
    const r = this.db.get<Raw>('SELECT * FROM llm_models WHERE id = ?', [id]);
    return r && toRow(r);
  }

  list(): LlmModelRow[] {
    return this.db.all<Raw>('SELECT * FROM llm_models ORDER BY created_at, id').map(toRow);
  }

  getActive(): LlmModelRow | undefined {
    const r = this.db.get<Raw>('SELECT * FROM llm_models WHERE is_active = 1');
    return r && toRow(r);
  }

  /** Insert, or update an existing row without touching is_active/created_at. */
  upsert(row: Omit<LlmModelRow, 'isActive'>): void {
    this.db.run(
      `INSERT INTO llm_models (id, name, runtime, size_bytes, source_url, checksum, local_path, status, is_active, created_at, downloaded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, runtime = excluded.runtime, size_bytes = excluded.size_bytes,
         source_url = excluded.source_url, checksum = excluded.checksum, local_path = excluded.local_path,
         status = excluded.status, downloaded_at = excluded.downloaded_at`,
      [row.id, row.name, row.runtime, row.sizeBytes, row.sourceUrl, row.checksum, row.localPath, row.status, row.createdAt, row.downloadedAt],
    );
  }

  setStatus(id: string, status: LlmModelStatus): void {
    this.db.run('UPDATE llm_models SET status = ? WHERE id = ?', [status, id]);
  }

  /** Activates a READY model and deactivates all others, atomically. */
  setActive(id: string): void {
    this.db.transaction(() => {
      const row = this.get(id);
      if (!row || row.status !== 'ready') throw new Error('only a ready model can be activated');
      this.db.run('UPDATE llm_models SET is_active = 0 WHERE is_active = 1 AND id <> ?', [id]);
      this.db.run('UPDATE llm_models SET is_active = 1 WHERE id = ?', [id]);
    });
  }

  clearActive(): void {
    this.db.run('UPDATE llm_models SET is_active = 0');
  }

  delete(id: string): void {
    this.db.run('DELETE FROM llm_models WHERE id = ?', [id]);
  }
}
