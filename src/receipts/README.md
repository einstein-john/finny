# Receipt parsing

- `heuristicParser.ts`: `createHeuristicParser()`. Pure and deterministic (ADR-003). Uses `ctx.today` and `ctx.locale`, no I/O.
- `keywords/`: language data (en, tr, de, es, fr), merged in `keywords/index.ts`. Terms are accent-folded.
- `nativeOcrEngine.ts`: Apple Vision / ML Kit through `modules/finny-ocr`. Needs a development build.
- `layoutRows.ts`: rebuilds printed rows from OCR boxes, so split label and price columns stay together.
- `stubOcrEngine.ts`: fallback for builds without the native module.
- Amounts are integer minor-unit strings, no float math. Zero-decimal currencies (JPY, KRW, ...) use exponent 0.
- Lines with "total incl. tax" still count as totals. Only "total tax", "tax total", "total vat" and "subtotal" are excluded.
- A bare "$" resolves to the default currency when that currency is USD, AUD, CAD, NZD, MXN, SGD or HKD, and to USD otherwise.
- Tests in `heuristicParser.test.ts` use synthetic fixtures. They are not a real-receipt benchmark.
