-- Verified beneficiaries are provisioned by finance after account ownership checks.
CREATE TABLE payout_beneficiaries (
  user_id uuid PRIMARY KEY REFERENCES users(id),
  beneficiary_id text NOT NULL UNIQUE,
  verified_at timestamptz NOT NULL,
  revoked_at timestamptz
);
-- All amounts in paise. No credit from a redirect, QR, simulated trip or client balance.
CREATE TABLE money_requests (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  kind text NOT NULL CHECK(kind IN ('deposit','tip','withdraw')),
  amount bigint NOT NULL CHECK(amount>0),
  recipient uuid REFERENCES users(id),
  trip uuid,
  beneficiary text,
  tip_portion bigint NOT NULL DEFAULT 0 CHECK(tip_portion BETWEEN 0 AND amount),
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','confirmed','failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind='tip')=(recipient IS NOT NULL) AND (kind='tip')=(trip IS NOT NULL)),
  CHECK ((kind='withdraw')=(beneficiary IS NOT NULL)),
  CHECK (recipient IS DISTINCT FROM user_id)
);
CREATE UNIQUE INDEX one_tip_per_trip ON money_requests(trip) WHERE kind='tip' AND state<>'failed';
CREATE UNIQUE INDEX one_open_payment ON money_requests(user_id) WHERE state='pending';
CREATE INDEX money_owner ON money_requests(user_id,created_at);
CREATE INDEX money_recipient ON money_requests(recipient) WHERE recipient IS NOT NULL;
ALTER TABLE settlements ADD COLUMN withdrawal_id uuid REFERENCES money_requests(id);
