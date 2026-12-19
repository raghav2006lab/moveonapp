-- Disputes between the two sides of a booking, reviewed by support staff.
CREATE TABLE disputes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id),
  opened_by UUID NOT NULL REFERENCES users(id),
  against_user UUID NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('NO_SHOW','OVERCHARGED','SERVICE_ISSUE','PAYMENT_ISSUE','CANCELLATION','OTHER')),
  details TEXT NOT NULL CHECK (char_length(details) BETWEEN 10 AND 2000),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_REVIEW','RESOLVED','REJECTED')),
  outcome TEXT CHECK (outcome IN ('REFUND_FULL','NO_REFUND','MANUAL_FINANCE_REVIEW')),
  assigned_to UUID REFERENCES users(id),
  resolution_note TEXT,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (opened_by <> against_user)
);
-- One open dispute per person per booking.
CREATE UNIQUE INDEX uq_open_dispute ON disputes (booking_id, opened_by) WHERE status IN ('OPEN','IN_REVIEW');
CREATE INDEX idx_disputes_queue ON disputes (status, created_at);
CREATE INDEX idx_disputes_party ON disputes (opened_by, created_at DESC);
CREATE INDEX idx_disputes_against ON disputes (against_user, created_at DESC);

CREATE TABLE dispute_events (
  id BIGSERIAL PRIMARY KEY,
  dispute_id UUID NOT NULL REFERENCES disputes(id) ON DELETE CASCADE,
  actor_id UUID NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('MESSAGE','NOTE','DECISION')),
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  visible_to_users BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_dispute_events ON dispute_events (dispute_id, id);
