# Receipt parsing

- `heuristicParser.ts`: `createHeuristicParser()`. Pure and deterministic (ADR-003). Uses `ctx.today` and `ctx.locale`, no I/O.
- `keywords/`: language data. `en.ts` is the English set. Add `<lang>.ts` with the same `KeywordSet` shape.
- `stubOcrEngine.ts`: returns fixed lines. Stands in for OCR until the ADR-002 spike is done.
- Native OCR (Apple Vision, ML Kit) needs a dev build and is NOT implemented here.
- Amounts are integer minor-unit strings, no float math. Zero-decimal currencies (JPY, KRW, ...) use exponent 0.
- Lines with "total incl. tax" still count as totals. Only "total tax", "tax total", "total vat" and "subtotal" are excluded.
- A bare "$" resolves to the default currency when that currency is USD, AUD, CAD, NZD, MXN, SGD or HKD, and to USD otherwise.
- Tests in `heuristicParser.test.ts` use synthetic fixtures. They are not a real-receipt benchmark.
