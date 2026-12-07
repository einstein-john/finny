/**
 * LLM chat engine (ADR-006). It only PROPOSES decisions; it never executes tools. Feature is OFF by default
 * until the device spike (promptSet/spikeHarness) has been run and meets the ADR-006 bar.
 */
import type { AsyncChatEngine, ChatContext, ChatEngine } from '../contracts/chat';
import { buildPrompt, buildRetryPrompt } from './prompt';
import type { LlmRuntime } from './runtime';
import { TOOL_JSON_SCHEMA } from './toolSchema';
import { validateModelOutput } from './validate';

export const LLM_FEATURE_ENABLED_BY_DEFAULT = false;
export const LLM_MAX_TOKENS = 160;

export function createLlmEngine(deps: { runtime: LlmRuntime; fallback: ChatEngine }): AsyncChatEngine {
  const { runtime, fallback } = deps;
  const useFallback = (message: string, ctx: ChatContext) =>
    ({ ...fallback.handle(message, ctx), engine: 'keyword' as const, fellBack: true as const });

  return {
    async handleAsync(message, ctx, opts) {
      const signal = opts?.signal;
      if (signal?.aborted || !runtime.isLoaded()) return useFallback(message, ctx);
      let reason = '';
      try {
        for (let attempt = 0; attempt < 2; attempt++) {
          const prompt = attempt === 0 ? buildPrompt(message, ctx) : buildRetryPrompt(message, ctx, reason);
          const text = await runtime.generate(prompt.user, {
            system: prompt.system, jsonSchema: TOOL_JSON_SCHEMA, maxTokens: LLM_MAX_TOKENS, temperature: 0, signal,
          });
          if (signal?.aborted) return useFallback(message, ctx);
          const result = validateModelOutput(text, ctx);
          if (result.ok) return { ...result.decision, engine: 'llm' as const };
          reason = result.reason;
        }
      } catch {
        // runtime error or abort: fall through to the keyword engine
      }
      return useFallback(message, ctx);
    },
  };
}
