/**
 * Thin adapter over llama.rn (llama.cpp, GGUF). Type-checked only: needs a native build, so it is not unit tested.
 * llama.rn 0.13: `json_schema` is passed as a JSON string and converted to a grammar natively; `grammar` overrides it.
 * Everything runs on-device; no network calls here.
 */
import { initLlama, type LlamaContext } from 'llama.rn';
import { GenerationAbortedError, type GenerateOptions, type LlmRuntime } from './runtime';

export interface LlamaRnRuntimeOptions {
  contextSize?: number;
  /** 0 = CPU only. Tune per device in the spike. */
  gpuLayers?: number;
}

export function createLlamaRnRuntime(options: LlamaRnRuntimeOptions = {}): LlmRuntime {
  let context: LlamaContext | null = null;

  return {
    isLoaded: () => context !== null,

    async load(modelPath: string): Promise<void> {
      if (context) await this.unload();
      context = await initLlama({
        model: modelPath,
        n_ctx: options.contextSize ?? 2048,
        n_gpu_layers: options.gpuLayers ?? 0,
        use_mlock: false,
      });
    },

    async unload(): Promise<void> {
      const current = context;
      context = null;
      if (current) await current.release();
    },

    async generate(prompt: string, opts: GenerateOptions): Promise<string> {
      const active = context;
      if (!active) throw new Error('model not loaded');
      if (opts.signal?.aborted) throw new GenerationAbortedError();

      const onAbort = (): void => { void active.stopCompletion(); };
      opts.signal?.addEventListener('abort', onAbort, { once: true });
      try {
        const result = await active.completion({
          ...(opts.system !== undefined
            ? { messages: [{ role: 'system', content: opts.system }, { role: 'user', content: prompt }] }
            : { prompt }),
          n_predict: opts.maxTokens,
          temperature: opts.temperature,
          ...(opts.grammar !== undefined
            ? { grammar: opts.grammar }
            : opts.jsonSchema !== undefined
              ? { json_schema: JSON.stringify(opts.jsonSchema) }
              : {}),
        });
        if (opts.signal?.aborted) throw new GenerationAbortedError();
        return result.text;
      } finally {
        opts.signal?.removeEventListener('abort', onAbort);
      }
    },
  };
}
