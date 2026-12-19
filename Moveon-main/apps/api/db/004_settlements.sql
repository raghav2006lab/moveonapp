-- Payouts & settlement release
CREATE TABLE payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payee_user_id UUID REFERENCES users(id),
  operator_id UUID REFERENCES bus_operators(id),
  amount BIGINT NOT NULL CHECK (amount > 0),
  reference TEXT UNIQUE NOT NULL,          -- gateway/bank transfer reference (prevents duplicate payouts)
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((payee_user_id IS NOT NULL) <> (operator_id IS NOT NULL))
);

ALTER TABLE settlements
  ADD COLUMN payout_id UUID REFERENCES payouts(id),
  ADD COLUMN available_at TIMESTAMPTZ;

CREATE INDEX idx_settlements_payee ON settlements (payee_user_id, status);
CREATE INDEX idx_settlements_operator ON settlements (operator_id, status);
