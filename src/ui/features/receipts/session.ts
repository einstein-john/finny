import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import type { OcrEngine, ReceiptDraft } from '../../../contracts/receipts';
import { uuidv4 } from '../../../domain/ids';
import { createHeuristicParser } from '../../../receipts/heuristicParser';
import { createNativeOcrEngine, type NativeOcrModule } from '../../../receipts/nativeOcrEngine';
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
 * Apple Vision / ML Kit through the local `FinnyOcr` module (ADR-002). Builds without it (Expo Go, web) get the
 * stub engine, which returns no lines and sends the user down the manual-entry path.
 */
export function getOcrEngine(): OcrEngine {
  const native = requireOptionalNativeModule<NativeOcrModule>('FinnyOcr');
  if (!native) return createStubOcrEngine([]);
  return createNativeOcrEngine(native, Platform.OS === 'ios' ? 'apple_vision' : 'ml_kit');
}

/** Decides day/month order for dates such as 03/04/2026. */
const deviceLocale = (): string => Intl.DateTimeFormat().resolvedOptions().locale || 'en-US';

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
        const draft = createHeuristicParser().parse(ocr, { locale: deviceLocale(), defaultCurrency: currency, today });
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
