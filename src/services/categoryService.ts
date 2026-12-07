import type { Category, CategoryService, FlowKind, NewCategory, SyncStatus } from '../contracts/services';
import { isValid, normalizeEnum } from '../domain/enums';
import {
  Ctx, NotFoundError, ValidationError, enqueue, nextStamp, optionalText, requireText, snapshot,
} from './support';

interface Row {
  id: string; name: string; kind: string; parent_id: string | null; icon: string | null; color: string | null;
  is_archived: number; sort_order: number; updated_at: number; sync_status: string;
}

export const toCategory = (r: Row): Category => ({
  id: r.id, name: r.name, kind: r.kind as FlowKind, parentId: r.parent_id, icon: r.icon, color: r.color,
  isArchived: r.is_archived === 1, sortOrder: r.sort_order, syncStatus: r.sync_status as SyncStatus,
});

export function createCategoryService(ctx: Ctx): CategoryService {
  const { db } = ctx;
  const getRow = (id: string) => db.get<Row>('SELECT * FROM categories WHERE id = ? AND deleted_at IS NULL', [id]);
  const mustGet = (id: string) => {
    const r = getRow(id);
    if (!r) throw new NotFoundError('Category not found');
    return r;
  };

  /** Parent must exist, share the kind, not be the category itself or one of its descendants. */
  function checkParent(parentId: string, kind: string, selfId: string | null): void {
    const parent = getRow(parentId);
    if (!parent) throw new NotFoundError('Parent category not found');
    if (parent.kind !== kind) throw new ValidationError('Parent category must have the same kind');
    if (selfId !== null) {
      let cur: Row | undefined = parent;
      for (let hops = 0; cur && hops < 100; hops++) {
        if (cur.id === selfId) throw new ValidationError('Category cannot be its own ancestor');
        cur = cur.parent_id ? getRow(cur.parent_id) : undefined;
      }
    }
  }

  return {
    list(opts) {
      const where = ['deleted_at IS NULL'];
      const params: string[] = [];
      if (opts?.kind) { where.push('kind = ?'); params.push(opts.kind); }
      if (!opts?.includeArchived) where.push('is_archived = 0');
      return db.all<Row>(`SELECT * FROM categories WHERE ${where.join(' AND ')} ORDER BY sort_order, name, id`, params)
        .map(toCategory);
    },

    create(input: NewCategory) {
      const name = requireText(input.name, 'Name');
      const kind = normalizeEnum('category_kind', input.kind);
      if (!isValid('category_kind', kind)) throw new ValidationError(`Invalid kind: ${input.kind}`);
      const icon = optionalText(input.icon, 'Icon', 64);
      const color = optionalText(input.color, 'Color', 32);
      return db.transaction(() => {
        if (input.parentId) checkParent(input.parentId, kind, null);
        const id = ctx.newId();
        const ts = ctx.now();
        const sort = db.get<{ n: number }>('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM categories')!.n;
        db.run(
          `INSERT INTO categories (id, name, kind, parent_id, icon, color, is_archived, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
          [id, name, kind, input.parentId ?? null, icon, color, sort, ts, ts]);
        enqueue(ctx, 'categories', id, 'insert', snapshot(ctx, 'categories', id), ts);
        return toCategory(mustGet(id));
      });
    },

    update(id, patch) {
      return db.transaction(() => {
        const cur = mustGet(id);
        const next = { ...cur };
        if (patch.name !== undefined) next.name = requireText(patch.name, 'Name');
        if (patch.icon !== undefined) next.icon = optionalText(patch.icon, 'Icon', 64);
        if (patch.color !== undefined) next.color = optionalText(patch.color, 'Color', 32);
        if (patch.sortOrder !== undefined) {
          if (!Number.isSafeInteger(patch.sortOrder)) throw new ValidationError('sortOrder must be an integer');
          next.sort_order = patch.sortOrder;
        }
        if (patch.parentId !== undefined) {
          if (patch.parentId !== null) checkParent(patch.parentId, cur.kind, id);
          next.parent_id = patch.parentId;
        }
        const ts = nextStamp(ctx, cur.updated_at);
        db.run(
          `UPDATE categories SET name=?, icon=?, color=?, sort_order=?, parent_id=?, updated_at=?, sync_status='pending' WHERE id=?`,
          [next.name, next.icon, next.color, next.sort_order, next.parent_id, ts, id]);
        enqueue(ctx, 'categories', id, 'update', snapshot(ctx, 'categories', id), ts);
        return toCategory(mustGet(id));
      });
    },

    archive(id) {
      db.transaction(() => {
        const cur = mustGet(id);
        if (cur.is_archived === 1) return;
        const ts = nextStamp(ctx, cur.updated_at);
        db.run("UPDATE categories SET is_archived=1, updated_at=?, sync_status='pending' WHERE id=?", [ts, id]);
        enqueue(ctx, 'categories', id, 'update', snapshot(ctx, 'categories', id), ts);
      });
    },
  };
}
