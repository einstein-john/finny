/** On-device LLM runtime port (ADR-006). Implementations must never send text off the device. */

export interface GenerateOptions {
  /** JSON schema the output must conform to (grammar-constrained decoding). */
  jsonSchema?: object;
  /** Raw GBNF grammar; takes precedence over jsonSchema when both are set. */
  grammar?: string;
  maxTokens: number;
  temperature: number;
  /** Optional system message; runtimes apply the model's chat template when present. */
  system?: string;
  signal?: AbortSignal;
}

export interface LlmRuntime {
  load(modelPath: string): Promise<void>;
  unload(): Promise<void>;
  generate(prompt: string, opts: GenerateOptions): Promise<string>;
  isLoaded(): boolean;
}

export class GenerationAbortedError extends Error {
  constructor() {
    super('generation aborted');
    this.name = 'AbortError';
  }
}
