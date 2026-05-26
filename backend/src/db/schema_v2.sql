-- Migration v2: add uniqueness constraints required for idempotency and deduplication

-- Deduplicate webhook events by provider_event_id
ALTER TABLE payment_events
  ADD CONSTRAINT payment_events_provider_event_id_unique
  UNIQUE (provider_event_id);

-- Ensure each idempotency key is only used once in payments
CREATE UNIQUE INDEX IF NOT EXISTS payments_idempotency_key_unique
  ON payments (idempotency_key)
  WHERE idempotency_key IS NOT NULL;
