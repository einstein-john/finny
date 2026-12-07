# Digest: ADR-012 Multi-currency and conversion (Proposed, deferred past MVP)

Canonical: Project `claude/adr/adr-012-multi-currency-and-conversion.md`.

## Decisions made in review
- The account and the currency of a record are permanent; conversion never changes them.
- Conversion uses the **last known rate** for every transaction and budget, regardless of date; offline keeps the last rate.
- The user must always be told when a figure is converted, which rates, how old, and whether offline.
- Conversion is a presentation-time calculation; converted values are never stored. Rates provider is chosen at implementation time.

## Model changes (when built)
`transactions.account_amount_minor` (amount charged to the account when currencies differ); `exchange_rates` table (latest rate per currency, pivot storage, decimal-string rates);
settings `reporting_currency`, `rates_mode` (default `manual`: no network call until the user opts in). BigInt conversion with one rounding rule (half to even).
Currency exponents come from a bundled ISO 4217 list (JPY 0, USD 2, BHD 3).

## MVP status
**Not built.** The MVP is single-currency per account. What is already in place so this can be added without a rewrite:
exponent-aware money helpers, `currency` stored on accounts, transactions and budgets, and the service rules that a transaction's account and currency are not editable after creation.
