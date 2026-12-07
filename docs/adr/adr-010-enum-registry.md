# Digest: ADR-010 App-wide enum registry (Proposed)

Canonical: Project `claude/adr/adr-010-app-wide-enum-registry.md`.

## Decision
1. Store immutable lowercase `snake_case` **codes**, never display names (labels live in i18n).
2. A local-only `enum_values` table records every enum value ever shipped with `active`/`deprecated` + `replaced_by`.
3. One generic **normalizer** rewrites deprecated codes in old local rows, incoming sync data and imported backups.
4. Registry-managed columns **drop their CHECK constraints**; validation moves to the service layer. `sync_status`, `outbox.operation`, `outbox.status` keep CHECKs.
5. Source of truth is a typed `as const` map in code; the table is a reconciled copy refreshed when a registry hash changes.

## Rules
Retired codes are never reused. Chains resolve to the final code; cycles and dangling `replaced_by` are rejected. Normalization does not touch `updated_at`, `sync_status` or the outbox.
Unknown codes from newer versions are kept raw and shown as "Unknown". After sync, renames ship in two releases.
Splitting a value or retiring one with no replacement needs a custom migration.

## MVP status
Implemented: typed registries, chain resolution, cycle/dangling rejection, `normalizeEnum`, service-layer validation.
**Deferred:** the `enum_values` table, the reconcile hash and the normalizer over stored rows (nothing to normalize before the first release).
The ADR itself calls the code-only variant an acceptable fallback.
