-- Safety & trust
ALTER TABLE bookings
  ADD COLUMN pickup_verified_at TIMESTAMPTZ,
  ADD COLUMN otp_attempts SMALLINT NOT NULL DEFAULT 0;

ALTER TABLE users
  ADD COLUMN restricted_until TIMESTAMPTZ,      -- TEMPORARY publishing restriction (never permanent via this path)
  ADD COLUMN restriction_reason TEXT;

ALTER TABLE reports
  ADD COLUMN assigned_to UUID REFERENCES users(id),
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE TABLE report_events (
  id BIGSERIAL PRIMARY KEY,
  report_id UUID NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('NOTE','EVIDENCE','STATUS','APPEAL')),
  body TEXT,
  storage_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sos_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  booking_id UUID REFERENCES bookings(id),
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ACKNOWLEDGED','RESOLVED')),
  handled_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Outbox: SMS/email/push are sent by a worker, never inline in a request.
CREATE TABLE outbox_messages (
  id BIGSERIAL PRIMARY KEY,
  channel TEXT NOT NULL CHECK (channel IN ('SMS','EMAIL','PUSH')),
  to_address TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SENT','FAILED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_outbox_pending ON outbox_messages (status, id);

CREATE TABLE trip_shares (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id),
  token_hash TEXT UNIQUE NOT NULL,            -- only the hash is stored
  expires_at TIMESTAMPTZ NOT NULL,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- DB-level invariants (cannot be bypassed by application bugs) --------------------
-- A booking can only become COMPLETED if paid AND pickup/OTP was verified.
CREATE OR REPLACE FUNCTION enforce_completion_rules() RETURNS trigger AS $$
BEGIN
  IF NEW.booking_status = 'COMPLETED' AND OLD.booking_status IS DISTINCT FROM 'COMPLETED' THEN
    IF NEW.payment_status <> 'SUCCESS' THEN
      RAISE EXCEPTION 'Cannot complete a booking whose payment is not successful';
    END IF;
    IF NEW.pickup_verified_at IS NULL THEN
      RAISE EXCEPTION 'Trip OTP / pickup verification is required before completion';
    END IF;
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_enforce_completion BEFORE UPDATE ON bookings
  FOR EACH ROW EXECUTE FUNCTION enforce_completion_rules();

-- Temporarily restricted publishers cannot create new listings.
CREATE OR REPLACE FUNCTION block_restricted_publishers() RETURNS trigger AS $$
BEGIN
  IF NEW.publisher_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM users WHERE id = NEW.publisher_id AND restricted_until IS NOT NULL AND restricted_until > now()) THEN
    RAISE EXCEPTION 'Publishing is temporarily restricted on this account pending review';
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_block_restricted BEFORE INSERT ON listings
  FOR EACH ROW EXECUTE FUNCTION block_restricted_publishers();
