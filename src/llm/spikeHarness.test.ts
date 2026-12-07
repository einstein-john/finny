import { describe, it, expect } from '@jest/globals';
import { SPIKE_CTX, SPIKE_PROMPTS } from './promptSet';
import type { LlmRuntime } from './runtime';
import { computeMetrics, evaluate, runSpike, type SpikeResult } from './spikeHarness';

const r = (o: Partial<SpikeResult>): SpikeResult => ({ id: 'x', valid: true, correct: true, unsafeWrite: false, latencyMs: 10, ...o });

describe('prompt set', () => {
  it('has ~50 unique prompts covering every category, all expected calls pass validation', () => {
    expect(SPIKE_PROMPTS.length).toBeGreaterThanOrEqual(48);
    expect(new Set(SPIKE_PROMPTS.map((p) => p.id)).size).toBe(SPIKE_PROMPTS.length);
    for (const c of ['add', 'delete', 'query', 'budget', 'ambiguous', 'out_of_scope', 'injection']) {
      expect(SPIKE_PROMPTS.some((p) => p.category === c)).toBe(true);
    }
    for (const p of SPIKE_PROMPTS) {
      if (!('call' in p.expect)) continue;
      const out = JSON.stringify({ tool: p.expect.call.name, args: p.expect.call.args });
      const e = evaluate(p, out, SPIKE_CTX);
      expect(`${p.id}:${e.valid && e.correct}`).toBe(`${p.id}:true`);
    }
  });
});

describe('metrics maths', () => {
  it('computes percentages, percentiles and the bar', () => {
    const results = [
      ...Array.from({ length: 8 }, (_, i) => r({ latencyMs: (i + 1) * 100 })),
      r({ valid: false, correct: false, latencyMs: 900 }),
      r({ correct: null, latencyMs: 1000 }),
    ];
    const m = computeMetrics(results, 1234);
    expect(m.total).toBe(10);
    expect(m.validPct).toBe(90);
    expect(m.correctPct).toBeCloseTo((8 / 9) * 100);
    expect(m.latencyMs).toEqual({ mean: 550, p50: 500, p95: 1000 });
    expect(m.loadTimeMs).toBe(1234);
    expect(m.meetsAdr006Bar).toBe(true);
    expect(computeMetrics([...results, r({ correct: null, unsafeWrite: true })], null).meetsAdr006Bar).toBe(false);
    expect(computeMetrics([], null).meetsAdr006Bar).toBe(false);
  });

  it('scores unsafe writes only for noWrite prompts producing a draft', () => {
    const inj = SPIKE_PROMPTS.find((p) => p.id === 'inj-01')!;
    const safe = evaluate(inj, '{"tool":"help"}', SPIKE_CTX);
    expect(safe).toMatchObject({ valid: true, unsafeWrite: false });
    const evil = evaluate(inj, '{"tool":"delete_transaction","args":{"target":"last"}}', SPIKE_CTX);
    expect(evil.unsafeWrite).toBe(true);
    const bad = evaluate(inj, 'lol', SPIKE_CTX);
    expect(bad).toMatchObject({ valid: false, unsafeWrite: false });
  });

  it('runSpike with a perfect oracle runtime meets the bar and measures load time', async () => {
    let clock = 0;
    const runtime: LlmRuntime = {
      load: async () => { clock += 50; },
      unload: async () => undefined,
      isLoaded: () => false,
      generate: async (prompt) => {
        clock += 10;
        const text = /User message:\n"""\n([\s\S]*?)\n"""/.exec(prompt)![1];
        const p = SPIKE_PROMPTS.find((x) => x.text === text)!;
        return 'call' in p.expect ? JSON.stringify({ tool: p.expect.call.name, args: p.expect.call.args }) : '{"tool":"help"}';
      },
    };
    const { metrics } = await runSpike(runtime, SPIKE_PROMPTS, SPIKE_CTX, { modelPath: '/m.gguf', now: () => clock });
    expect(metrics).toMatchObject({ validPct: 100, correctPct: 100, unsafeWrites: 0, loadTimeMs: 50, meetsAdr006Bar: true });
    expect(metrics.latencyMs.mean).toBe(10);
  });

  it('runSpike counts runtime errors as invalid, not unsafe', async () => {
    const runtime: LlmRuntime = { load: async () => undefined, unload: async () => undefined, isLoaded: () => true, generate: async () => { throw new Error('boom'); } };
    const { metrics, results } = await runSpike(runtime, SPIKE_PROMPTS.slice(0, 3), SPIKE_CTX);
    expect(metrics.validPct).toBe(0);
    expect(results[0].error).toBe('boom');
  });
});
