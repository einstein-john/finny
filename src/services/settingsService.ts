import type { SettingsService } from '../contracts/services';
import { Ctx, ValidationError, enqueue, nextStamp } from './support';

export function createSettingsService(ctx: Ctx): SettingsService {
  const { db } = ctx;
  return {
    get<T>(key: string): T | undefined {
      const r = db.get<{ value_json: string }>('SELECT value_json FROM app_settings WHERE key = ?', [key]);
      return r ? (JSON.parse(r.value_json) as T) : undefined;
    },
    set<T>(key: string, value: T) {
      if (typeof key !== 'string' || key === '') throw new ValidationError('Key is required');
      const json = JSON.stringify(value);
      if (json === undefined) throw new ValidationError('Value is not JSON-serializable');
      db.transaction(() => {
        const cur = db.get<{ updated_at: number }>('SELECT updated_at FROM app_settings WHERE key = ?', [key]);
        const ts = nextStamp(ctx, cur?.updated_at ?? null);
        db.run(
          `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
          [key, json, ts]);
        enqueue(ctx, 'app_settings', key, cur ? 'update' : 'insert', { key, value_json: json, updated_at: ts }, ts);
      });
    },
  };
}
