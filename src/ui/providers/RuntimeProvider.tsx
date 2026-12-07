import React, { createContext, useContext } from 'react';
import type { AsyncChatEngine } from '../../contracts/chat';
import type { BackupService } from '../../contracts/backup';
import type { AppRuntime } from './bootstrap';
import type { LlmController } from './llmController';
import type { SyncRuntime } from './syncRuntime';

const RuntimeContext = createContext<AppRuntime | null>(null);

/** Supplies the backup service, sync runtime and Local AI controller built by the bootstrap (composition root). */
export function RuntimeProvider({ runtime, children }: { runtime: AppRuntime; children: React.ReactNode }) {
  return <RuntimeContext.Provider value={runtime}>{children}</RuntimeContext.Provider>;
}

export function useRuntime(): AppRuntime {
  const v = useContext(RuntimeContext);
  if (!v) throw new Error('useRuntime must be used inside <RuntimeProvider>');
  return v;
}
export const useBackup = (): BackupService => useRuntime().backup;
export const useSync = (): SyncRuntime => useRuntime().sync;
export const useLlm = (): LlmController => useRuntime().llm;
/** Async chat engine (local model with keyword fallback), or null while the Local AI flag or chat toggle is off. */
export const useChatEngine = (): AsyncChatEngine | null => useRuntime().llm.chatEngine();
