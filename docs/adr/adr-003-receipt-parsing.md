# Digest: ADR-003 Receipt parsing pipeline (Proposed)

Canonical: Project `claude/adr/adr-003-phase-2-receipt-parsing.md`.

## Decision
OCR returns raw lines; parsing is a separate `ReceiptParser`. A **heuristic parser is the default** (always works offline);
an LLM parser may plug in later (ADR-006). The pipeline always ends at a review-and-confirm screen.

`photo -> receipts row (pending) -> OCR -> parser -> draft -> review -> confirm -> transaction (+ items)`

## Rules
- Heuristics: total from total-keywords near the largest amounts (prefer last strong match); date formats resolved with device locale; merchant from top lines, skipping addresses/phones; currency from symbol/code else account currency; items best effort (may be empty). Keyword lists are per-language data files.
- Nothing is written to `transactions` until the user confirms. Confirm = one DB transaction: transaction (`source = receipt_ocr`) + items + `receipts.transaction_id` + `parse_status = confirmed` + outbox rows. Transaction id derived from the receipt id (UUIDv5).
- Review screen: image beside editable fields, low-confidence fields highlighted, warning when items do not sum to total.
- Duplicate receipt warning via `image_hash`. A failure at any step leaves the receipt retryable.
- Analytics (UX only): `receipt_scan_started|parse_succeeded|parse_failed|confirmed|discarded`, duration only.

## Acceptance (proposed)
Total and date correct on at least 85% of the Phase 1 benchmark; failures show as low confidence, never confidently wrong. Works in airplane mode.
**Worst failure: a confidently wrong total.**

## Status in this repo
Parser, stub OCR engine and review UI exist. The **native OCR engine and the real-receipt benchmark (ADR-002) are not done**:
accuracy figures in tests are on synthetic fixtures only.
