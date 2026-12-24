import type { OcrEngine, OcrResult } from '../contracts/receipts';
import { layoutRows } from './layoutRows';

/** Shape returned by the `FinnyOcr` native module (modules/finny-ocr). Coordinates are image pixels. */
export interface NativeOcrLine { text: string; x: number; y: number; w: number; h: number }
export interface NativeOcrModule { recognize(uri: string): Promise<NativeOcrLine[]> }

export function createNativeOcrEngine(native: NativeOcrModule, id: 'apple_vision' | 'ml_kit'): OcrEngine {
  return {
    id,
    async recognize(imageUri: string): Promise<OcrResult> {
      const lines = await native.recognize(imageUri);
      return { lines: layoutRows(lines.map(({ text, x, y, w, h }) => ({ text, box: { x, y, w, h } }))) };
    },
  };
}
