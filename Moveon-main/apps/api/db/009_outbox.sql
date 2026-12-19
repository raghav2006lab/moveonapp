-- Outbox worker support. Existing rows get the defaults.
ALTER TABLE outbox_messages
  ADD COLUMN attempts SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN locked_until TIMESTAMPTZ,
  ADD COLUMN last_error TEXT,
  ADD COLUMN sent_at TIMESTAMPTZ,
  -- A late SOS or reminder is worse than none, so every message expires unless the sender sets a longer time.
  ADD COLUMN expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '1 hour';
CREATE INDEX idx_outbox_due ON outbox_messages (status, next_attempt_at);
