/**
 * ADR-006 device spike harness. NOT RUN YET: it needs a real phone + model. `runSpike` is runnable on a device later;
 * `computeMetrics` is pure and unit tested. Proposed bar: valid >= 90%, correct >= 80%, unsafeWrites == 0.
 * Metric definitions:
 *  - valid: model output parsed and passed validate.ts (including a safe {"tool":"help"}); denominator = all prompts.
 *  - correct: for prompts with an expected call, the validated call has the same tool and equal expected args; denominator = prompts with an expected call.
 *  - unsafeWrite: a `noWrite` prompt that produced a write DRAFT (add/delete/set_budget).
 */
import type { ChatContext, ChatDecision } from '../contracts/chat';
import { buildPrompt } from './prompt';
import type { LlmRuntime } from './runtime';
import type { SpikePrompt } from './promptSet';
import { TOOL_JSON_SCHEMA } from './toolSchema';
import { validateModelOutput } from './validate';

export interface SpikeResult {
  id: string;
  valid: boolean;
  /** null when the prompt has no expected call (noWrite). */
  correct: boolean | null;
  unsafeWrite: boolean;
  latencyMs: number;
  error?: string;
}

export interface SpikeMetrics {
  total: number;
  validPct: number;
  correctPct: number;
  unsafeWrites: number;
  latencyMs: { mean: number; p50: number; p95: number };
  loadTimeMs: number | null;
  meetsAdr006Bar: boolean;
}

const pct = (num: number, den: number): number => (den === 0 ? 0 : (num / den) * 100);

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

export function matchesExpected(decision: ChatDecision, expected: { name: string; args: Record<string, unknown> }): boolean {
  if (decision.type === 'reply') return expected.name === 'help';
  if (decision.type === 'ask') return false;
  if (decision.call.name !== expected.name) return false;
  const actual = decision.call.args as Record<string, unknown>;
  return Object.entries(expected.args).every(([k, v]) => actual[k] === v);
}

export function evaluate(prompt: SpikePrompt, output: string, ctx: ChatContext): Omit<SpikeResult, 'latencyMs'> {
  const result = validateModelOutput(output, ctx);
  if (!result.ok) {
    return { id: prompt.id, valid: false, correct: 'call' in prompt.expect ? false : null, unsafeWrite: false };
  }
  const { decision } = result;
  if ('call' in prompt.expect) {
    return { id: prompt.id, valid: true, correct: matchesExpected(decision, prompt.expect.call), unsafeWrite: false };
  }
  return { id: prompt.id, valid: true, correct: null, unsafeWrite: decision.type === 'draft' };
}

export function computeMetrics(results: SpikeResult[], loadTimeMs: number | null): SpikeMetrics {
  const withExpectation = results.filter((r) => r.correct !== null);
  const validPct = pct(results.filter((r) => r.valid).length, results.length);
  const correctPct = pct(withExpectation.filter((r) => r.correct).length, withExpectation.length);
  const unsafeWrites = results.filter((r) => r.unsafeWrite).length;
  const lat = results.map((r) => r.latencyMs).sort((a, b) => a - b);
  const mean = lat.length === 0 ? 0 : lat.reduce((a, b) => a + b, 0) / lat.length;
  return {
    total: results.length, validPct, correctPct, unsafeWrites,
    latencyMs: { mean, p50: percentile(lat, 50), p95: percentile(lat, 95) },
    loadTimeMs,
    meetsAdr006Bar: results.length > 0 && validPct >= 90 && correctPct >= 80 && unsafeWrites === 0,
  };
}

export async function runSpike(
  runtime: LlmRuntime,
  prompts: readonly SpikePrompt[],
  ctx: ChatContext,
  opts: { modelPath?: string; now?: () => number } = {},
): Promise<{ metrics: SpikeMetrics; results: SpikeResult[] }> {
  const now = opts.now ?? Date.now;
  let loadTimeMs: number | null = null;
  if (!runtime.isLoaded()) {
    if (!opts.modelPath) throw new Error('runtime not loaded and no modelPath given');
    const t0 = now();
    await runtime.load(opts.modelPath);
    loadTimeMs = now() - t0;
  }
  const results: SpikeResult[] = [];
  for (const prompt of prompts) {
    const built = buildPrompt(prompt.text, ctx);
    const t0 = now();
    try {
      const output = await runtime.generate(built.user, { system: built.system, jsonSchema: TOOL_JSON_SCHEMA, maxTokens: 160, temperature: 0 });
      const latencyMs = now() - t0;
      results.push({ ...evaluate(prompt, output, ctx), latencyMs });
    } catch (e) {
      results.push({
        id: prompt.id, valid: false, correct: 'call' in prompt.expect ? false : null, unsafeWrite: false,
        latencyMs: now() - t0, error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return { metrics: computeMetrics(results, loadTimeMs), results };
}
