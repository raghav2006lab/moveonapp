ALTER TABLE bookings ADD COLUMN dropped_at timestamptz, ADD COLUMN cancelled_by uuid REFERENCES users,
 ADD COLUMN new_stop text, ADD COLUMN proposal jsonb;
ALTER TABLE settlements ADD COLUMN cash_received bigint NOT NULL DEFAULT 0,
 ADD COLUMN carried_in bigint NOT NULL DEFAULT 0, ADD COLUMN carried_out bigint NOT NULL DEFAULT 0;
CREATE TABLE commission_due(payee text PRIMARY KEY, amount bigint NOT NULL CHECK(amount>=0));
CREATE TABLE ride_reports(
 booking_id uuid PRIMARY KEY REFERENCES bookings, reporter uuid NOT NULL REFERENCES users,
 subject uuid NOT NULL REFERENCES users, reason text NOT NULL, note text NOT NULL,
 created_at timestamptz DEFAULT now(), reviewed_by uuid REFERENCES users, decision text,
 fine integer CHECK(fine IN (0,2000,3000)), CHECK(reporter<>subject));
