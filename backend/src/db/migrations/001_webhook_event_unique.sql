-- Migration 001: Add UNIQUE constraint on payment_events.provider_event_id
-- Reason: Without this, duplicate webhook deliveries insert multiple rows with
-- the same providerEventId, making ON CONFLICT DO NOTHING non-functional and
-- allowing the same payment event to be processed multiple times.
ALTER TABLE payment_events
  ADD CONSTRAINT payment_events_provider_event_id_unique
  UNIQUE (provider_event_id);
