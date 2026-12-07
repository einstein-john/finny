/**
 * Model download manager (ADR-006). Wi-Fi only by default, https only, SHA-256 verified before a model is marked ready.
 * File/network/hash access goes through ModelFilePort so the logic is unit-testable; expoModelFiles.ts is the real adapter.
 */
import { isHttpsUrl, isSafeModelId, validateCatalogEntry, type ModelCatalogEntry } from './modelCatalog';
import type { LlmModelsRepo } from './modelsRepo';

export type ModelErrorCode = 'insecure_url' | 'invalid_entry' | 'wifi_required' | 'checksum_mismatch' | 'cancelled' | 'download_failed' | 'not_found' | 'already_downloading';

export class ModelError extends Error {
  constructor(public readonly code: ModelErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'ModelError';
  }
}

export interface DownloadHandle {
  /** Resolves 'completed' when done, 'paused' if paused (resumeToken then available). Rejects on failure/cancel. */
  done: Promise<'completed' | 'paused'>;
  cancel(): void;
  /** Pauses and returns an opaque resume token, or null if the platform cannot resume. */
  pause(): Promise<string | null>;
}

export interface ModelFilePort {
  startDownload(url: string, partPath: string, onProgress: (written: number, total: number) => void, resumeToken?: string): DownloadHandle;
  /** Streams the file; must not load it fully in memory. Returns lowercase hex sha256. */
  sha256(path: string): Promise<string>;
  size(path: string): number;
  move(from: string, to: string): void;
  /** No-op if missing. */
  remove(path: string): void;
}

export interface ModelManagerDeps {
  repo: LlmModelsRepo;
  files: ModelFilePort;
  isOnWifi: () => Promise<boolean>;
  /** Directory (no trailing slash) for model files. */
  modelsDir: string;
  now: () => number;
}

export interface DownloadOptions {
  onProgress?: (written: number, total: number) => void;
  /** Default false: refuse unless on Wi-Fi. */
  allowCellular?: boolean;
}

interface Active { entry: ModelCatalogEntry; opts: DownloadOptions; handle?: DownloadHandle; resumeToken?: string; cancelled: boolean }

export function createModelManager(deps: ModelManagerDeps) {
  const { repo, files, isOnWifi, modelsDir, now } = deps;
  const active = new Map<string, Active>();
  const pathsFor = (id: string) => {
    if (!isSafeModelId(id)) throw new ModelError('invalid_entry', 'unsafe model id');
    return { final: `${modelsDir}/${id}.gguf`, part: `${modelsDir}/${id}.gguf.part` };
  };

  async function run(state: Active): Promise<string> {
    const { entry } = state;
    const { final, part } = pathsFor(entry.id);
    // Size cap: a server (or a swapped URL) must not fill the disk beyond the catalog's declared size (+2%).
    const maxBytes = Math.ceil(entry.sizeBytes * 1.02);
    let tooLarge = false;
    const handle: DownloadHandle = files.startDownload(entry.url, part, (w, t) => {
      if (!tooLarge && (w > maxBytes || t > maxBytes)) { tooLarge = true; handle.cancel(); }
      state.opts.onProgress?.(w, t);
    }, state.resumeToken);
    state.handle = handle;
    let outcome: 'completed' | 'paused';
    try {
      outcome = await handle.done;
    } catch (e) {
      active.delete(entry.id);
      files.remove(part);
      if (tooLarge) { repo.setStatus(entry.id, 'failed'); throw new ModelError('download_failed', 'file larger than declared size'); }
      if (state.cancelled) { repo.delete(entry.id); throw new ModelError('cancelled'); }
      repo.setStatus(entry.id, 'failed');
      throw new ModelError('download_failed', e instanceof Error ? e.message : String(e));
    }
    if (outcome === 'paused') {
      repo.setStatus(entry.id, 'paused');
      return entry.id;
    }
    active.delete(entry.id);
    const actual = (await files.sha256(part)).toLowerCase();
    if (actual !== entry.sha256.toLowerCase()) {
      files.remove(part);
      repo.setStatus(entry.id, 'failed');
      throw new ModelError('checksum_mismatch');
    }
    files.move(part, final);
    repo.upsert({
      id: entry.id, name: entry.name, runtime: entry.runtime, sizeBytes: files.size(final), sourceUrl: entry.url,
      checksum: entry.sha256, localPath: final, status: 'ready', createdAt: repo.get(entry.id)?.createdAt ?? now(), downloadedAt: now(),
    });
    return entry.id;
  }

  return {
    /** Downloads and verifies. Resolves with the model id once ready (or paused, see pause()). */
    async download(entry: ModelCatalogEntry, opts: DownloadOptions = {}): Promise<string> {
      if (!isHttpsUrl(entry.url)) throw new ModelError('insecure_url');
      const problems = validateCatalogEntry(entry);
      if (problems.length > 0) throw new ModelError('invalid_entry', problems.join('; '));
      if (active.has(entry.id)) throw new ModelError('already_downloading');
      if (!opts.allowCellular && !(await isOnWifi())) throw new ModelError('wifi_required');
      repo.upsert({
        id: entry.id, name: entry.name, runtime: entry.runtime, sizeBytes: entry.sizeBytes, sourceUrl: entry.url,
        checksum: entry.sha256, localPath: null, status: 'downloading', createdAt: repo.get(entry.id)?.createdAt ?? now(), downloadedAt: null,
      });
      const state: Active = { entry, opts, cancelled: false };
      active.set(entry.id, state);
      return run(state);
    },

    /** Cancels an in-flight or paused download, removes the partial file and the row. */
    cancel(id: string): void {
      const state = active.get(id);
      if (!state) return;
      state.cancelled = true;
      state.handle?.cancel();
      files.remove(pathsFor(id).part);
      repo.delete(id);
      active.delete(id);
    },

    /** Pauses; resume continues if the platform gave a token, otherwise resume restarts from zero. */
    async pause(id: string): Promise<boolean> {
      const state = active.get(id);
      if (!state?.handle) return false;
      state.resumeToken = (await state.handle.pause()) ?? undefined;
      if (!state.resumeToken) files.remove(pathsFor(id).part);
      return true;
    },

    async resume(id: string): Promise<string> {
      const state = active.get(id);
      if (!state) throw new ModelError('not_found');
      if (!state.opts.allowCellular && !(await isOnWifi())) throw new ModelError('wifi_required');
      repo.setStatus(id, 'downloading');
      return run(state);
    },

    /** Deletes the model file and row; frees space. */
    delete(id: string): void {
      const row = repo.get(id);
      const paths = pathsFor(id);
      files.remove(row?.localPath ?? paths.final);
      files.remove(paths.part);
      repo.delete(id);
    },
  };
}

export type ModelManager = ReturnType<typeof createModelManager>;
