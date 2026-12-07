# Digest: ADR-005 Chat, keyword mode (Proposed)

Canonical: Project `claude/adr/adr-005-phase-4a-chat-keyword-mode.md`.

## Decision
A `ChatEngine` interface and a deterministic **keyword engine** mapping messages to tool calls. **Every write goes through a draft card and needs the user's Confirm.** The engine never writes.

## Tools
`add_transaction` (confirm) · `edit_transaction` (confirm) · `delete_transaction` (always confirm) · `query_totals` · `list_transactions` · `set_budget` (confirm) · `scan_receipt` · `help`.

## Rules
- Intents from verbs: spent/paid/bought -> expense; got/received/salary -> income; how much/total/show -> query.
- Slots: amount, category (name, then synonyms, then fuzzy; several matches -> ask), date words (today, yesterday, weekdays, explicit, last week, this month), account (by name else default).
- Missing or ambiguous info: ask ONE short question. No match: reply with example phrases.
- Confirm creates the record via the service layer with `source = chat_keyword`.
- Analytics: counts only, never message text.

## Must handle
"spent 12 on lunch yesterday" · "got paid 2000 salary" · "how much did I spend on food this month" · "delete my last transaction" · "set groceries budget to 300".

## Acceptance
Examples produce the right draft/answer; nothing changes without Confirm; test corpus (about 100 phrases) passes with failures recorded as known gaps; works offline from first launch.

## Deviation in this MVP
`edit_transaction` is not built (open question in the ADR on how to refer to a transaction). Chat history is in memory only for now (ADR-000 later makes chat sessions synced).
