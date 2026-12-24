import { describe, expect, it } from '@jest/globals';
import { createHeuristicParser } from './heuristicParser';
import { layoutRows } from './layoutRows';
import { createNativeOcrEngine, type NativeOcrLine } from './nativeOcrEngine';

const line = (text: string, x: number, y: number, w = 100, h = 20): NativeOcrLine => ({ text, x, y, w, h });
const boxed = ({ text, x, y, w, h }: NativeOcrLine) => ({ text, box: { x, y, w, h } });
const texts = (lines: NativeOcrLine[]) => layoutRows(lines.map(boxed)).map((l) => l.text);

describe('layoutRows', () => {
  it('joins a label column and a price column into rows', () => {
    // Column order, as engines often return it: all labels, then all prices.
    expect(texts([
      line('Bread', 10, 100), line('TOTAL', 10, 130),
      line('2.00', 300, 102), line('2.00', 300, 133),
    ])).toEqual(['Bread  2.00', 'TOTAL  2.00']);
  });

  it('follows a tilted row across three columns', () => {
    expect(texts([line('A', 0, 100), line('B', 150, 108), line('C', 300, 116)])).toEqual(['A  B  C']);
  });

  it('keeps stacked lines apart even when they are close', () => {
    expect(texts([line('MARKET', 10, 10), line('MAIN STREET', 10, 18)])).toEqual(['MARKET', 'MAIN STREET']);
  });

  it('leaves lines without boxes unchanged', () => {
    expect(layoutRows([{ text: 'b' }, { text: 'a' }])).toEqual([{ text: 'b' }, { text: 'a' }]);
  });

  it('handles no lines', () => {
    expect(layoutRows([])).toEqual([]);
  });
});

describe('createNativeOcrEngine', () => {
  const ctx = { locale: 'en-GB', defaultCurrency: 'EUR', today: '2026-12-24' };

  it('lets the parser read totals from split columns', async () => {
    const native = {
      recognize: async () => [
        line('CORNER MARKET', 80, 10, 200), line('23/12/2026', 10, 50),
        line('Milk', 10, 100), line('Bread', 10, 130), line('Subtotal', 10, 160), line('TOTAL', 10, 190),
        line('1.20', 300, 101), line('2.30', 300, 131), line('3.50', 300, 161), line('3.50', 300, 191),
      ],
    };
    const engine = createNativeOcrEngine(native, 'ml_kit');
    const draft = createHeuristicParser().parse(await engine.recognize('file:///r.jpg'), ctx);

    expect(engine.id).toBe('ml_kit');
    expect(draft).toMatchObject({ merchant: 'CORNER MARKET', date: '2026-12-23', totalMinor: 350 });
    expect(draft.items.map((i) => i.totalMinor)).toEqual([120, 230]);
  });

  it('propagates native failures so the caller can fall back to manual entry', async () => {
    const native = { recognize: async () => { throw new Error('boom'); } };
    await expect(createNativeOcrEngine(native, 'apple_vision').recognize('file:///r.jpg')).rejects.toThrow('boom');
  });
});
