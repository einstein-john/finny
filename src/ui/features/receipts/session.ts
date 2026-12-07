import type { ReceiptDraft } from '../../../contracts/receipts';
import type { OcrEngine } from '../../../contracts/receipts';
import { uuidv4 } from '../../../domain/ids';
import { createHeuristicParser } from '../../../receipts/heuristicParser';
import { createStubOcrEngine } from '../../../receipts/stubOcrEngine';
import { track } from '../shared/deps';

/**
 * In-memory hand-off between ReceiptScan and ReceiptReview. Receipt images and text never leave the device
 * and are not persisted in the MVP (receipt storage is ADR-013, later).
 */
export interface ReceiptSession {
  id: string;
  imageUri: string | null;
  draft: ReceiptDraft;
  /** True when on-device OCR actually produced text that the parser worked on. */
  fromOcr: boolean;
  engineId: OcrEngine['id'];
}

let current: ReceiptSession | null = null;
export const getReceiptSession = (): ReceiptSession | null => current;
export const clearReceiptSession = (): void => { current = null; };

/**
 * The native engines (Apple Vision / ML Kit, ADR-002) need a development build and are not built yet,
 * so this is the stub engine returning no lines: the user is sent down the manual-entry path.
 */
export function getOcrEngine(): OcrEngine {
  return createStubOcrEngine([]);
}

export function emptyDraft(currency: string): ReceiptDraft {
  return { merchant: null, date: null, totalMinor: null, currency, items: [], confidence: { merchant: 0, date: 0, total: 0 } };
}

/** OCR (on device) -> heuristic parse -> session. Never throws: any failure becomes the manual-entry path. */
export async function startReceiptSession(imageUri: string | null, currency: string, today: string): Promise<ReceiptSession> {
  const engine = getOcrEngine();
  let session: ReceiptSession = { id: uuidv4(), imageUri, draft: emptyDraft(currency), fromOcr: false, engineId: engine.id };
  if (imageUri) {
    try {
      const ocr = await engine.recognize(imageUri);
      if (ocr.lines.length > 0) {
        const draft = createHeuristicParser().parse(ocr, { locale: 'en-US', defaultCurrency: currency, today });
        session = { ...session, draft, fromOcr: true };
        track('receipt_parse_succeeded');
      } else {
        track('receipt_parse_failed');
      }
    } catch {
      track('receipt_parse_failed');
    }
  }
  current = session;
  return session;
}
