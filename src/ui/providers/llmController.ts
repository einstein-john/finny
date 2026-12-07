import { Directory, Paths } from 'expo-file-system';
import type { AsyncChatEngine } from '../../contracts/chat';
import type { SqlDb } from '../../contracts/db';
import type { SettingsService } from '../../contracts/services';
import { createKeywordEngine } from '../../chat/keywordEngine';
import { createLlmEngine, LLM_FEATURE_ENABLED_BY_DEFAULT } from '../../llm/llmEngine';
import { createExpoModelFiles } from '../../llm/expoModelFiles';
import { createModelManager, type ModelManager } from '../../llm/modelManager';
import { MODEL_CATALOG, type DeviceInfo, type ModelCatalogEntry } from '../../llm/modelCatalog';
import { LlmModelsRepo } from '../../llm/modelsRepo';
import type { LlmRuntime } from '../../llm/runtime';
import type { Connectivity } from './connectivity';

/** app_settings keys for the Local AI feature. Nothing here is synced or exported. */
export const LLM_SETTING_KEYS = {
  enabled: 'llm.enabled',
  useForChat: 'llm.use_for_chat',
  wifiOnly: 'llm.wifi_only',
} as const;

export interface LlmController {
  readonly catalog: readonly ModelCatalogEntry[];
  readonly repo: LlmModelsRepo;
  readonly manager: ModelManager;
  readonly connectivity: Connectivity;
  /** Feature flag. Default OFF (ADR-006) until the device spike has run. */
  isEnabled(): boolean;
  setEnabled(on: boolean): Promise<void>;
  /** "Use local model for free-form requests". */
  useForChat(): boolean;
  setUseForChat(on: boolean): Promise<void>;
  wifiOnly(): boolean;
  setWifiOnly(on: boolean): void;
  /** Total RAM is not readable without expo-device (not installed): null means "could not be verified". */
  deviceInfo(): DeviceInfo | { totalRamBytes: null; freeStorageBytes: number | null };
  /** Null unless the flag AND the chat toggle are on. Falls back to the keyword engine while no model is loaded. */
  chatEngine(): AsyncChatEngine | null;
  /** Loads the active ready model when the flag and chat toggle are on; unloads otherwise. Never throws. */
  sync(): Promise<void>;
  /** Creates the models folder. Call before starting a download. */
  prepareDownload(): void;
  /** Deletes a model file and row, unloading it first when it is the active one. */
  deleteModel(id: string): Promise<void>;
  /** Unloads the model (e.g. before the app closes the database). */
  dispose(): Promise<void>;
}

export function createLlmController(deps: { db: SqlDb; settings: SettingsService; connectivity: Connectivity; now?: () => number }): LlmController {
  const { db, settings, connectivity } = deps;
  const repo = new LlmModelsRepo(db);
  const modelsDir = `${Paths.document.uri.replace(/\/$/, '')}/models`;
  const manager = createModelManager({
    repo, files: createExpoModelFiles(), isOnWifi: () => connectivity.isOnWifi(),
    modelsDir, now: deps.now ?? Date.now,
  });

  let runtime: LlmRuntime | null = null;
  let runtimePromise: Promise<LlmRuntime> | null = null;
  let engine: AsyncChatEngine | null = null;
  let loadedModelId: string | null = null;

  // llama.rn is a native module: it is only imported once the user has turned the feature on.
  const getRuntime = (): Promise<LlmRuntime> => {
    runtimePromise ??= import('../../llm/llamaRnRuntime').then((m) => { runtime = m.createLlamaRnRuntime(); return runtime; });
    return runtimePromise;
  };

  const flag = () => settings.get<boolean>(LLM_SETTING_KEYS.enabled) ?? LLM_FEATURE_ENABLED_BY_DEFAULT;
  const chatOn = () => settings.get<boolean>(LLM_SETTING_KEYS.useForChat) === true;

  const controller: LlmController = {
    catalog: MODEL_CATALOG,
    repo, manager, connectivity,
    isEnabled: flag,
    async setEnabled(on) {
      settings.set(LLM_SETTING_KEYS.enabled, on);
      if (!on) settings.set(LLM_SETTING_KEYS.useForChat, false);
      await controller.sync();
    },
    useForChat: () => flag() && chatOn(),
    async setUseForChat(on) {
      settings.set(LLM_SETTING_KEYS.useForChat, on);
      await controller.sync();
    },
    wifiOnly: () => settings.get<boolean>(LLM_SETTING_KEYS.wifiOnly) !== false,
    setWifiOnly: (on) => settings.set(LLM_SETTING_KEYS.wifiOnly, on),
    deviceInfo() {
      let free: number | null = null;
      try { free = Paths.availableDiskSpace; } catch { free = null; }
      return { totalRamBytes: null, freeStorageBytes: free };
    },
    chatEngine() {
      if (!(flag() && chatOn())) return null;
      if (!engine) {
        // Only reachable once the runtime exists; before that sync() has not run, so callers get the keyword engine.
        if (!runtime) return null;
        engine = createLlmEngine({ runtime, fallback: createKeywordEngine() });
      }
      return engine;
    },
    async sync() {
      try {
        const wanted = flag() && chatOn() ? repo.getActive() : undefined;
        if (!wanted || wanted.status !== 'ready' || !wanted.localPath) {
          if (runtime && loadedModelId !== null) { await runtime.unload(); loadedModelId = null; }
          return;
        }
        if (loadedModelId === wanted.id) return;
        const rt = await getRuntime();
        await rt.load(wanted.localPath);
        loadedModelId = wanted.id;
      } catch {
        loadedModelId = null; // failed loads leave the keyword engine in charge
      }
    },
    prepareDownload() { new Directory(modelsDir).create({ intermediates: true, idempotent: true }); },
    async deleteModel(id) {
      if (loadedModelId === id && runtime) { await runtime.unload(); loadedModelId = null; }
      manager.delete(id);
    },
    async dispose() {
      try { if (runtime) await runtime.unload(); } catch { /* best effort */ }
      loadedModelId = null;
    },
  };
  return controller;
}
