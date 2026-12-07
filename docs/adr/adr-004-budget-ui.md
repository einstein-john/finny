# Digest: ADR-004 Regular budget UI (Proposed)

Canonical: Project `claude/adr/adr-004-phase-3-budget-ui.md`.

## Decision
Standard budgeting screens on the Phase 0 services, fully offline, no direct DB access from UI, sync state shown per record.

## Scope
Navigation Home / Transactions / Budgets / Chat / Settings. Home summary (month income, expenses, remaining, recent). Transactions list grouped by day,
virtualized, filters (date, account, category, kind) and text search, add/edit/soft-delete with undo. Categories (one level nesting), accounts (balance derived),
monthly budgets per category plus overall, summaries by category and month, settings.
**Out of scope:** transfers, recurring, multi-currency conversion, rich charts.

## Acceptance
Works with airplane mode; totals match a hand-checked set in integer minor units; 5,000 rows scroll and filter smoothly; delete offers undo and is a soft delete;
budget numbers update right after a change; UI code has no DB calls.

## Risks
Month-boundary and time-zone bugs (mitigated by plain `occurred_on` dates). Large lists must be virtualized from the start.
