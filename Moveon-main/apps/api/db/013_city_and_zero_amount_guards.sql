-- Security: city bans and zero-amount guards, enforced IN THE DATABASE so no code path can skip them.

-- ======================================================================================
-- 1. LISTINGS: a real listing must belong to a city where its category is enabled, and have a real price.
--    (Before: publishing without a cityId skipped the city check completely, and search/checkout treated
--     a listing with no city as allowed everywhere. Demo rows are exempt.)
--    Applies to INSERT only, so status updates on older rows keep working.
-- ======================================================================================
CREATE OR REPLACE FUNCTION guard_listing_city_and_price() RETURNS trigger AS $$
BEGIN
  IF NEW.is_demo THEN RETURN NEW; END IF;
  IF NEW.city_id IS NULL THEN
    RAISE EXCEPTION 'A listing must belong to a city' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM city_categories cc WHERE cc.city_id = NEW.city_id AND cc.category = NEW.category AND cc.enabled) THEN
    RAISE EXCEPTION 'This category is not available in this city' USING ERRCODE = '23514';
  END IF;
  IF NEW.price_per_seat < 100 THEN
    RAISE EXCEPTION 'Price per seat must be at least 1 rupee' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_guard_listing_city_price BEFORE INSERT ON listings
  FOR EACH ROW EXECUTE FUNCTION guard_listing_city_and_price();

-- ======================================================================================
-- 2. BOOKINGS: no new booking on a listing whose city/category is switched off (checked again at booking time,
--    so a ban applied after publishing also stops new bookings), and no free bookings.
--    base_amount (not payable) is used so wallet/cashback-covered bookings are unaffected.
-- ======================================================================================
CREATE OR REPLACE FUNCTION guard_booking_city_and_amount() RETURNS trigger AS $$
DECLARE
  l RECORD;
BEGIN
  SELECT city_id, category, is_demo INTO l FROM listings WHERE id = NEW.listing_id;
  IF NOT FOUND THEN RETURN NEW; END IF;      -- the foreign key reports the missing listing
  IF l.is_demo THEN RETURN NEW; END IF;
  IF l.city_id IS NULL OR NOT EXISTS (SELECT 1 FROM city_categories cc WHERE cc.city_id = l.city_id AND cc.category = l.category AND cc.enabled) THEN
    RAISE EXCEPTION 'This category is not available in this city' USING ERRCODE = '23514';
  END IF;
  IF NEW.base_amount < 100 THEN
    RAISE EXCEPTION 'Free bookings are not supported' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_guard_booking_city_amount BEFORE INSERT ON bookings
  FOR EACH ROW EXECUTE FUNCTION guard_booking_city_and_amount();

-- ======================================================================================
-- 3. WELCOME CASHBACK: a minimum booking value of 0 let a free or Re.1 ride earn INR 100.
--    Floor = INR 50 (5000 paise). Admins may raise the minimum, never lower it below the floor.
-- ======================================================================================
UPDATE cashback_campaigns SET min_booking_value = 5000 WHERE min_booking_value < 5000;
ALTER TABLE cashback_campaigns ADD CONSTRAINT chk_cashback_min_booking_floor CHECK (min_booking_value >= 5000);

-- Backstop on the grant itself: the qualifying booking must have collected real money through the gateway
-- (payments in SUCCESS state), at least the minimum. Otherwise the grant is silently skipped: the booking still
-- completes and the publisher is still settled, only the cashback is not credited.
CREATE OR REPLACE FUNCTION guard_cashback_grant() RETURNS trigger AS $$
DECLARE
  paid NUMERIC;
  floor_amt NUMERIC;
BEGIN
  IF NEW.qualifying_booking_id IS NULL THEN RETURN NEW; END IF;   -- manual/admin grants are handled elsewhere
  SELECT COALESCE(sum(p.amount), 0) INTO paid FROM payments p WHERE p.booking_id = NEW.qualifying_booking_id AND p.status = 'SUCCESS';
  SELECT GREATEST(COALESCE(c.min_booking_value, 0), 5000) INTO floor_amt FROM cashback_campaigns c WHERE c.id = NEW.campaign_id;
  IF paid < COALESCE(floor_amt, 5000) THEN RETURN NULL; END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_guard_cashback_grant BEFORE INSERT ON cashback_grants
  FOR EACH ROW EXECUTE FUNCTION guard_cashback_grant();
