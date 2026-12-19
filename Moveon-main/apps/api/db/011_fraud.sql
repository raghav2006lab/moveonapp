-- Fraud flags: signals for a human to review. A flag never changes an account or a booking by itself.
CREATE TABLE fraud_flags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  booking_id UUID REFERENCES bookings(id),
  rule TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('LOW','MEDIUM','HIGH')),
  details JSONB NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','DISMISSED','CONFIRMED')),
  review_note TEXT,
  reviewed_by UUID REFERENCES users(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- The same signal is raised once per user (and booking), even if the scan runs again.
CREATE UNIQUE INDEX uq_fraud_flag ON fraud_flags (rule, user_id, COALESCE(booking_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX idx_fraud_open ON fraud_flags (status, severity, created_at DESC);
CREATE INDEX idx_fraud_user ON fraud_flags (user_id);
