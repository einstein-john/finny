/** Receipt contracts (ADR-002, ADR-003, build-plan D2/D5). OCR is on-device; parsing is a separate step. */
export interface OcrLine { text: string; box?: { x: number; y: number; w: number; h: number } }
export interface OcrResult { lines: OcrLine[] }

export interface OcrEngine {
  readonly id: 'apple_vision' | 'ml_kit' | 'tesseract' | 'paddle' | 'stub';
  recognize(imageUri: string): Promise<OcrResult>;
}

export interface ParseContext { locale: string; defaultCurrency: string; today: string }
export interface FieldConfidence { merchant: number; date: number; total: number } // 0..1

export interface ReceiptDraft {
  merchant: string | null;
  /** YYYY-MM-DD or null when not found. */
  date: string | null;
  totalMinor: number | null;
  currency: string;
  items: { description: string; quantity: number; totalMinor: number }[];
  confidence: FieldConfidence;
}

export interface ReceiptParser {
  parse(ocr: OcrResult, ctx: ParseContext): ReceiptDraft;
}
