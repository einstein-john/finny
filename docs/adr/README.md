# Architecture Decision Records

The **canonical** ADRs (ADR-000 to ADR-018) and `build-plan.md` live in the Claude Project **BUDGET APP**
under `claude/adr/` and `claude/build-plan.md`. They are all **Proposed** until accepted.

This folder holds **implementation digests** of the ADRs the MVP builds on, plus the MVP scope decisions
(`mvp-0001`). A digest is a faithful summary of decisions, rules and acceptance criteria, not a verbatim copy.
When a digest and the Project ADR disagree, the Project ADR wins; fix the digest.

| Digest | Canonical ADR | Used by MVP |
|---|---|---|
| [adr-000-data-models.md](./adr-000-data-models.md) | ADR-000 Data models and ERD | Yes (schema, ids, idempotency) |
| [adr-001-foundations.md](./adr-001-foundations.md) | ADR-001 Phase 0 foundations | Partly (layers, DB, lock) |
| [adr-003-receipt-parsing.md](./adr-003-receipt-parsing.md) | ADR-003 Receipt parsing | Parser + review only |
| [adr-004-budget-ui.md](./adr-004-budget-ui.md) | ADR-004 Budget UI | Yes |
| [adr-005-chat-keyword-mode.md](./adr-005-chat-keyword-mode.md) | ADR-005 Chat, keyword mode | Yes |
| [adr-010-enum-registry.md](./adr-010-enum-registry.md) | ADR-010 Enum registry | Simplified |
| [adr-012-multi-currency.md](./adr-012-multi-currency.md) | ADR-012 Multi-currency | Yes (v2) |
| [adr-014-sync-clock-skew-digest.md](./adr-014-sync-clock-skew-digest.md) | ADR-014 Sync clock skew | Yes (v2) |
| [adr-019-dark-mode.md](./adr-019-dark-mode.md) | New (not in the Project) | Yes (theme tokens, user override) |
| [implementation-status.md](./implementation-status.md) | All ADRs | Status map, deviations, open decisions |
| [mvp-0001-scope-and-deviations.md](./mvp-0001-scope-and-deviations.md) | New | MVP scope, deviations |

## Not digested (read in the Project; status of each in implementation-status.md)
ADR-002 OCR spike (needs real devices and receipts) · ADR-006 local LLM chat · ADR-007 accounts and sync ·
ADR-008 payments · ADR-009 polish/backup · ADR-011 wallet capture · ADR-013 receipt image sync ·
ADR-015 synced preferences · ADR-016 recurring and transfers ·
ADR-017 currencies and languages · ADR-018 E2EE chat sync.
