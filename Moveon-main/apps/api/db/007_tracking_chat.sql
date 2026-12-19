-- Live tracking + chat

-- ===== LIVE TRACKING =====
-- One session per listing (trip). Only the listing's owner can write to it; only passengers with a
-- CONFIRMED + paid booking on that listing can read it, and only while the session is active.
CREATE TABLE tracking_sessions (
  listing_id UUID PRIMARY KEY REFERENCES listings(id) ON DELETE CASCADE,
  driver_id UUID NOT NULL REFERENCES users(id),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ,
  last_lat DOUBLE PRECISION,
  last_lng DOUBLE PRECISION,
  last_speed_kmh REAL,
  last_heading SMALLINT,
  last_ping_at TIMESTAMPTZ
);

-- Location history. Short retention (see purge job); never exposed to passengers beyond the latest point.
CREATE TABLE location_pings (
  id BIGSERIAL PRIMARY KEY,
  listing_id UUID NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  lat DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN -180 AND 180),
  speed_kmh REAL,
  heading SMALLINT,
  accuracy_m REAL,
  recorded_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_pings_listing ON location_pings (listing_id, id DESC);
CREATE INDEX idx_pings_created ON location_pings (created_at);

-- ===== CHAT =====
-- BOOKING conversation: passenger (user_a) <-> publisher/operator owner (user_b), tied to one booking.
-- SUPPORT conversation: user (user_a) <-> support staff (user_b, NULL until a staff member claims it).
CREATE TABLE conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('BOOKING','SUPPORT')),
  booking_id UUID REFERENCES bookings(id),
  user_a UUID NOT NULL REFERENCES users(id),
  user_b UUID REFERENCES users(id),
  subject TEXT,
  closed_at TIMESTAMPTZ,
  last_message_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (kind <> 'BOOKING' OR (booking_id IS NOT NULL AND user_b IS NOT NULL))
);
CREATE UNIQUE INDEX uq_booking_conversation ON conversations (booking_id) WHERE kind = 'BOOKING';
CREATE INDEX idx_conv_a ON conversations (user_a, last_message_at DESC);
CREATE INDEX idx_conv_b ON conversations (user_b, last_message_at DESC);

CREATE TABLE messages (
  id BIGSERIAL PRIMARY KEY,
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES users(id),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
  client_id TEXT NOT NULL,                       -- idempotency: a retried send never creates a duplicate
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, sender_id, client_id)
);
CREATE INDEX idx_messages_conv ON messages (conversation_id, id DESC);
CREATE INDEX idx_messages_sender_recent ON messages (sender_id, created_at DESC);

CREATE TABLE conversation_reads (
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id),
  last_read_message_id BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (conversation_id, user_id)
);

-- Masked calling: we record who called whom (by booking) for abuse tracing. Real numbers never leave the server.
CREATE TABLE call_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id),
  caller_id UUID NOT NULL REFERENCES users(id),
  callee_id UUID NOT NULL REFERENCES users(id),
  provider_ref TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_calls_booking ON call_sessions (booking_id, caller_id, created_at DESC);
