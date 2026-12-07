-- Idempotency records carry a hash of the payload they answered, so a REPEATED key with a DIFFERENT payload is
-- evaluated as a new change instead of replaying a stale result. Legacy rows (NULL) are never replayed.
ALTER TABLE idempotency ADD COLUMN payload_hash TEXT;
