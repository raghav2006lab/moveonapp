ALTER TABLE users ADD COLUMN invite_code text UNIQUE NOT NULL DEFAULT upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
CREATE TABLE invites (
 friend uuid PRIMARY KEY REFERENCES users, inviter uuid NOT NULL REFERENCES users,
 joined_at timestamptz NOT NULL DEFAULT now(), qualifying uuid UNIQUE REFERENCES bookings,
 reversed boolean NOT NULL DEFAULT false, CHECK(friend<>inviter)
);
CREATE TABLE favourites (
 user_id uuid REFERENCES users, listing_id uuid REFERENCES listings, seats int NOT NULL CHECK(seats BETWEEN 1 AND 100),
 saved_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,listing_id)
);
CREATE VIEW trip_parties AS
 SELECT b.id,b.passenger_id,coalesce(l.publisher_id,o.owner_user_id) AS host,l.origin_name,l.dest_name,
 b.booking_status,b.payment_status,b.completion_verified,l.departs_at,l.is_demo
 FROM bookings b JOIN listings l ON l.id=b.listing_id LEFT JOIN bus_operators o ON o.id=l.operator_id;

CREATE TABLE push_devices(token text PRIMARY KEY,user_id uuid NOT NULL REFERENCES users,registered timestamptz NOT NULL DEFAULT now());
CREATE TABLE ride_alerts (
 id bigserial PRIMARY KEY, booking uuid NOT NULL REFERENCES bookings, recipient uuid NOT NULL REFERENCES users,
 kind text NOT NULL, due timestamptz NOT NULL, attempts int DEFAULT 0, done boolean DEFAULT false,
 UNIQUE(booking,recipient,kind)
);
CREATE INDEX pending_alerts ON ride_alerts(due) WHERE NOT done;
CREATE FUNCTION queue_ride_alert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE trip trip_parties%ROWTYPE;
BEGIN
 IF NEW.booking_status=OLD.booking_status THEN RETURN NEW; END IF;
 SELECT * INTO trip FROM trip_parties WHERE id=NEW.id;
 IF trip.is_demo OR NEW.booking_status NOT IN ('CONFIRMED','CANCELLED','COMPLETED') THEN RETURN NEW; END IF;
 INSERT INTO ride_alerts(booking,recipient,kind,due)
 SELECT NEW.id,person,NEW.booking_status::text,now() FROM unnest(ARRAY[trip.passenger_id,trip.host]) person
 WHERE person IS NOT NULL AND (NEW.booking_status<>'CANCELLED' OR OLD.booking_status='CONFIRMED' OR person=trip.passenger_id)
 ON CONFLICT DO NOTHING;
 IF NEW.booking_status='CONFIRMED' AND trip.departs_at>now()+interval '30 minutes' THEN
 INSERT INTO ride_alerts(booking,recipient,kind,due)
 SELECT NEW.id,person,'REMINDER',trip.departs_at-interval '30 minutes' FROM unnest(ARRAY[trip.passenger_id,trip.host]) person
 WHERE person IS NOT NULL ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER booking_alert AFTER UPDATE OF booking_status ON bookings FOR EACH ROW EXECUTE FUNCTION queue_ride_alert();

-- Redemption is tied to verified completion, in the same transaction as settlement.
CREATE FUNCTION apply_invite() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE payee uuid;
BEGIN
 IF NEW.booking_status='COMPLETED' AND NEW.completion_verified AND NEW.payment_status='SUCCESS' AND NEW.payable>=20000 THEN
 UPDATE invites i SET qualifying=NEW.id FROM users f,users a,trip_parties t
 WHERE i.friend=NEW.passenger_id AND i.qualifying IS NULL AND i.joined_at<=NEW.created_at
 AND t.id=NEW.id AND t.host NOT IN(i.inviter,i.friend) AND NOT t.is_demo
 AND f.id=i.friend AND a.id=i.inviter AND NOT (f.flagged_duplicate OR a.flagged_duplicate OR f.is_demo OR a.is_demo)
 AND (f.device_fingerprint IS NULL OR f.device_fingerprint IS DISTINCT FROM a.device_fingerprint)
 AND NOT EXISTS(SELECT FROM bookings b WHERE b.passenger_id=f.id AND b.id<>NEW.id AND b.completed_at IS NOT NULL)
 RETURNING i.inviter INTO payee;
 IF FOUND THEN
 INSERT INTO ledger_entries(ledger,entry_type,amount,user_id,booking_id,reference,idempotency_key) VALUES
 ('CASHBACK_EXPENSE','DEBIT',2000,payee,NEW.id,'referral','invite-cost-'||NEW.id),
 ('WALLET','CREDIT',2000,payee,NEW.id,'referral','invite-credit-'||NEW.id);
 END IF;
 ELSIF NEW.payment_status='REFUNDED' OR NEW.booking_status='CANCELLED' OR NOT NEW.completion_verified THEN
 UPDATE invites SET reversed=true WHERE qualifying=NEW.id AND NOT reversed RETURNING inviter INTO payee;
 IF FOUND THEN
 INSERT INTO ledger_entries(ledger,entry_type,amount,user_id,booking_id,reference,idempotency_key) VALUES
 ('CASHBACK_EXPENSE','CREDIT',2000,payee,NEW.id,'referral-reversal','invite-return-'||NEW.id),
 ('WALLET','DEBIT',2000,payee,NEW.id,'referral-reversal','invite-reverse-'||NEW.id);
 END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER invite_credit AFTER UPDATE OF booking_status,payment_status,completion_verified ON bookings FOR EACH ROW EXECUTE FUNCTION apply_invite();
