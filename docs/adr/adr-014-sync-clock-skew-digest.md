# ADR-014 digest: Sync clock skew and conflict resolution

Status in the Project: Proposed (2026-11-15). Canonical text: Project BUDGET APP, `claude/adr/adr-014-sync-clock-skew-and-conflict-resolution.md`.

Problem: last-write-wins by device clock lets a phone with a wrong clock win conflicts it should lose.

Decision (four mechanisms, no real-time connection needed):
1. **Versions detect conflicts, not clocks.** Each row has `base_version` (the server version it was based on). `base_version == server_version` is accepted with no clock comparison. Only `base_version < server_version` is a real concurrent edit.
2. **Clock-offset handshake** each batch: `offset = server_time - (t_sent + t_received) / 2`; `edited_at = updated_at + offset`. Warn at >2 min, stronger at >1 h; sync still proceeds.
3. **Future cap on the server:** `edited_at` more than 5 min ahead is clamped to receipt time (clamped, not rejected).
4. **Never lose an edit silently:** the losing version is kept in a conflict log (30 days) and the losing device gets a notice.

Rules: concurrent edit vs edit, and delete vs edit, are decided by the later corrected edit time over the whole row (a later edit revives a deleted row). Order is by server sequence, never by clocks. Per-row `updated_at = max(now, previous + 1)`. Push idempotency keys are stored 14 days; outbox keys are the record id for inserts and `<id>:<base_version>:<operation>` for update/delete, so several local edits collapse into one push.

Open questions kept in the Project ADR: thresholds, revive-vs-delete-wins, notice visibility, blocking sync at extreme skew.
