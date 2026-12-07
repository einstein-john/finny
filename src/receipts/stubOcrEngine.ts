import type { OcrEngine, OcrResult } from '../contracts/receipts';

/**
 * Stand-in OCR engine that returns fixed lines, used until the native engine spike (ADR-002) is done.
 * The image URI is ignored.
 */
export function createStubOcrEngine(lines: string[]): OcrEngine {
  const fixed = [...lines];
  return {
    id: 'stub',
    async recognize(): Promise<OcrResult> {
      return { lines: fixed.map((text) => ({ text })) };
    },
  };
}
