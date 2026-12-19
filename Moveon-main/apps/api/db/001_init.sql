-- MoveOn PostgreSQL schema v1
-- All money is stored as BIGINT paise. Ledgers are append-only.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ===== ENUMS =====
CREATE TYPE category AS ENUM ('CAR_POOL','TAXI','BUS','BIKE_POOL','OFFICE_COMMUTE');
CREATE TYPE role_type AS ENUM ('PASSENGER','CARPOOL_PUBLISHER','TAXI_DRIVER','BIKE_PUBLISHER','BUS_OPERATOR','COMMUTE_COORDINATOR','ADMIN','SUPPORT','VERIFICATION_STAFF');
CREATE TYPE verification_status AS ENUM ('NOT_SUBMITTED','PENDING','VERIFIED','REJECTED','EXPIRED');
CREATE TYPE booking_status AS ENUM ('REQUESTED','CONFIRMED','REJECTED','CANCELLED','NO_SHOW','COMPLETED');
CREATE TYPE payment_status AS ENUM ('PENDING','SUCCESS','FAILED','REFUND_PROCESSING','REFUNDED');
CREATE TYPE trip_status AS ENUM ('SCHEDULED','STARTED','IN_PROGRESS','COMPLETED','CANCELLED');
CREATE TYPE settlement_status AS ENUM ('NOT_DUE','PENDING','AVAILABLE','PAID','ADJUSTED');
CREATE TYPE cashback_status AS ENUM ('NOT_ELIGIBLE','ELIGIBLE','PENDING_COMPLETION','EARNED','USED','EXPIRED','REVERSED');
CREATE TYPE seat_state AS ENUM ('AVAILABLE','LOCKED','BOOKED','UNAVAILABLE');
CREATE TYPE fee_rule_kind AS ENUM ('PERCENT','FLAT_PER_SEAT','OPERATOR_PERCENT','OPERATOR_FIXED');
CREATE TYPE group_visibility AS ENUM ('PUBLIC','ORGANISATION_ONLY','PRIVATE','INVITATION_ONLY');
CREATE TYPE report_status AS ENUM ('RECEIVED','EVIDENCE_COLLECTION','INVESTIGATING','TEMP_RESTRICTED','ACTION_TAKEN','APPEALED','DISMISSED');

-- ===== USERS & ROLES =====
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  full_name TEXT,
  photo_url TEXT,
  city_id UUID,
  device_fingerprint TEXT,           -- duplicate-account detection
  flagged_duplicate BOOLEAN NOT NULL DEFAULT FALSE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE, -- demo data must be identifiable
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE user_roles (
  user_id UUID NOT NULL REFERENCES users(id),
  role role_type NOT NULL,
  status verification_status NOT NULL DEFAULT 'NOT_SUBMITTED',
  granted_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, role)
);

CREATE TABLE emergency_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  phone TEXT NOT NULL
);

CREATE TABLE cities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  state TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT FALSE
);

-- Category activation per city (e.g. disable BIKE_POOL where not legal)
CREATE TABLE city_categories (
  city_id UUID NOT NULL REFERENCES cities(id),
  category category NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  legal_note TEXT,
  PRIMARY KEY (city_id, category)
);

-- ===== VERIFICATION & VEHICLES =====
CREATE TABLE vehicles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES users(id),
  vehicle_type TEXT NOT NULL,
  registration_number TEXT UNIQUE NOT NULL,
  is_commercial BOOLEAN NOT NULL DEFAULT FALSE,
  seats SMALLINT NOT NULL CHECK (seats > 0),
  status verification_status NOT NULL DEFAULT 'NOT_SUBMITTED'
);

CREATE TABLE documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  vehicle_id UUID REFERENCES vehicles(id),
  doc_type TEXT NOT NULL, -- ID, LICENCE, RC, INSURANCE, PERMIT
  storage_key TEXT NOT NULL,
  status verification_status NOT NULL DEFAULT 'PENDING',
  expires_on DATE,
  reviewed_by UUID REFERENCES users(id),
  reject_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ===== LISTINGS =====
CREATE TABLE bus_operators (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES users(id),
  company_name TEXT NOT NULL,
  status verification_status NOT NULL DEFAULT 'PENDING'
);

CREATE TABLE listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category category NOT NULL,
  publisher_id UUID REFERENCES users(id),
  operator_id UUID REFERENCES bus_operators(id),
  vehicle_id UUID REFERENCES vehicles(id),
  city_id UUID REFERENCES cities(id),
  origin_name TEXT NOT NULL,
  origin_lat DOUBLE PRECISION NOT NULL,
  origin_lng DOUBLE PRECISION NOT NULL,
  dest_name TEXT NOT NULL,
  dest_lat DOUBLE PRECISION NOT NULL,
  dest_lng DOUBLE PRECISION NOT NULL,
  departs_at TIMESTAMPTZ NOT NULL,
  total_seats SMALLINT NOT NULL CHECK (total_seats > 0),
  price_per_seat BIGINT NOT NULL CHECK (price_per_seat >= 0),
  allows_full_vehicle BOOLEAN NOT NULL DEFAULT FALSE,
  trip_status trip_status NOT NULL DEFAULT 'SCHEDULED',
  recurrence_rule TEXT,           -- office commute (RRULE)
  group_id UUID,
  preferences JSONB NOT NULL DEFAULT '{}',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((publisher_id IS NOT NULL) <> (operator_id IS NOT NULL))
);
CREATE INDEX idx_listings_search ON listings (category, departs_at, trip_status);

CREATE TABLE listing_stops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  seq SMALLINT NOT NULL,
  name TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  is_boarding BOOLEAN NOT NULL DEFAULT TRUE,
  is_dropping BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (listing_id, seq)
);

-- ===== SEAT INVENTORY (double-booking protection) =====
CREATE TABLE seats (
  listing_id UUID NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  seat_label TEXT NOT NULL,
  state seat_state NOT NULL DEFAULT 'AVAILABLE',
  locked_until TIMESTAMPTZ,
  booking_id UUID,
  PRIMARY KEY (listing_id, seat_label)
);

-- ===== FEE RULES (configurable & audited) =====
CREATE TABLE fee_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category category NOT NULL,
  city_id UUID REFERENCES cities(id),
  vehicle_type TEXT,
  operator_id UUID REFERENCES bus_operators(id),
  campaign_id UUID,
  kind fee_rule_kind NOT NULL,
  basis_points INT,
  flat_amount BIGINT,
  active_from TIMESTAMPTZ NOT NULL DEFAULT now(),
  active_to TIMESTAMPTZ,
  created_by UUID REFERENCES users(id),
  -- BUS must be operator-specific; never a universal default
  CHECK (category <> 'BUS' OR operator_id IS NOT NULL)
);

-- ===== BOOKINGS (statuses are SEPARATE columns) =====
CREATE TABLE bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES listings(id),
  passenger_id UUID NOT NULL REFERENCES users(id),
  category category NOT NULL,
  seats_count SMALLINT NOT NULL CHECK (seats_count > 0),
  full_vehicle BOOLEAN NOT NULL DEFAULT FALSE,
  base_amount BIGINT NOT NULL CHECK (base_amount >= 0),
  platform_fee BIGINT NOT NULL DEFAULT 0,
  taxes BIGINT NOT NULL DEFAULT 0,
  discount BIGINT NOT NULL DEFAULT 0,
  cashback_applied BIGINT NOT NULL DEFAULT 0,
  payable BIGINT NOT NULL CHECK (payable >= 0),
  fee_rule_snapshot JSONB NOT NULL,          -- frozen at confirmation
  booking_status booking_status NOT NULL DEFAULT 'REQUESTED',
  payment_status payment_status NOT NULL DEFAULT 'PENDING',
  settlement_status settlement_status NOT NULL DEFAULT 'NOT_DUE',
  trip_otp_hash TEXT,
  completion_verified BOOLEAN NOT NULL DEFAULT FALSE,
  completed_at TIMESTAMPTZ,
  idempotency_key TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_bookings_passenger ON bookings (passenger_id, created_at DESC);

CREATE TABLE booking_passengers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  age SMALLINT,
  gender TEXT,
  seat_label TEXT
);

-- ===== PAYMENTS =====
CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id),
  amount BIGINT NOT NULL,
  method TEXT,                      -- UPI / CARD / NETBANKING
  gateway_order_id TEXT UNIQUE,
  gateway_payment_id TEXT UNIQUE,   -- prevents duplicate payment capture
  status payment_status NOT NULL DEFAULT 'PENDING',
  idempotency_key TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES payments(id),
  booking_id UUID NOT NULL REFERENCES bookings(id),
  amount BIGINT NOT NULL CHECK (amount > 0),
  status payment_status NOT NULL DEFAULT 'REFUND_PROCESSING',
  reason TEXT,
  gateway_refund_id TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ===== CASHBACK =====
CREATE TABLE cashback_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  reward_amount BIGINT NOT NULL DEFAULT 10000,   -- INR 100
  min_booking_value BIGINT NOT NULL DEFAULT 0,
  eligible_categories category[] NOT NULL,
  expiry_days INT,
  budget_total BIGINT,
  budget_used BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE cashback_grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  campaign_id UUID NOT NULL REFERENCES cashback_campaigns(id),
  qualifying_booking_id UUID REFERENCES bookings(id),
  status cashback_status NOT NULL,
  amount BIGINT NOT NULL,
  earned_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- HARD GUARANTEE: at most ONE welcome cashback per user per campaign, ever.
CREATE UNIQUE INDEX uq_one_cashback_per_user ON cashback_grants (user_id, campaign_id);

-- ===== LEDGERS (append-only, separated) =====
CREATE TABLE ledger_entries (
  id BIGSERIAL PRIMARY KEY,
  ledger TEXT NOT NULL CHECK (ledger IN (
    'PLATFORM_REVENUE','CASHBACK_EXPENSE','WALLET','PUBLISHER_EARNINGS',
    'OPERATOR_EARNINGS','PAYMENT_COLLECTION','REFUND','SETTLEMENT_ADJUSTMENT')),
  entry_type TEXT NOT NULL,         -- CREDIT / DEBIT
  amount BIGINT NOT NULL CHECK (amount > 0),
  user_id UUID REFERENCES users(id),
  booking_id UUID REFERENCES bookings(id),
  reference TEXT,
  idempotency_key TEXT UNIQUE NOT NULL,   -- prevents duplicate postings
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_ledger_user ON ledger_entries (ledger, user_id);

-- Block UPDATE/DELETE on ledgers
CREATE OR REPLACE FUNCTION forbid_ledger_mutation() RETURNS trigger AS $$
BEGIN RAISE EXCEPTION 'ledger_entries is append-only'; END; $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_ledger_immutable BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION forbid_ledger_mutation();

-- ===== SETTLEMENTS =====
CREATE TABLE settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL UNIQUE REFERENCES bookings(id),  -- no duplicate settlement
  payee_user_id UUID REFERENCES users(id),
  operator_id UUID REFERENCES bus_operators(id),
  gross BIGINT NOT NULL,
  platform_fee BIGINT NOT NULL,
  net BIGINT NOT NULL,
  status settlement_status NOT NULL DEFAULT 'PENDING',
  paid_at TIMESTAMPTZ
);

-- ===== OFFICE COMMUTE GROUPS =====
CREATE TABLE commute_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  owner_id UUID NOT NULL REFERENCES users(id),
  visibility group_visibility NOT NULL DEFAULT 'PRIVATE',
  organisation TEXT,
  invite_code TEXT UNIQUE,
  working_days SMALLINT[] NOT NULL DEFAULT '{1,2,3,4,5}'
);
CREATE TABLE commute_members (
  group_id UUID NOT NULL REFERENCES commute_groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id),
  paused BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (group_id, user_id)
);

-- ===== TRUST & SAFETY =====
CREATE TABLE reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id),
  reviewer_id UUID NOT NULL REFERENCES users(id),
  reviewee_id UUID NOT NULL REFERENCES users(id),
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT,
  UNIQUE (booking_id, reviewer_id)
);

CREATE TABLE reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES users(id),
  subject_user_id UUID REFERENCES users(id),
  listing_id UUID REFERENCES listings(id),
  kind TEXT NOT NULL,   -- SUSPECTED_COMMERCIAL, SAFETY, FRAUD, OTHER
  details TEXT,
  status report_status NOT NULL DEFAULT 'RECEIVED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE user_blocks (
  blocker_id UUID NOT NULL REFERENCES users(id),
  blocked_id UUID NOT NULL REFERENCES users(id),
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_id UUID REFERENCES users(id),
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  before JSONB,
  after JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
