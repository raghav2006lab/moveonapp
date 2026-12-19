-- Search helpers
CREATE OR REPLACE FUNCTION haversine_km(lat1 float8, lng1 float8, lat2 float8, lng2 float8)
RETURNS float8 AS $$
  SELECT 6371.0 * 2 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)))
$$ LANGUAGE sql IMMUTABLE;

CREATE INDEX IF NOT EXISTS idx_listings_departs ON listings (departs_at) WHERE trip_status = 'SCHEDULED';
CREATE INDEX IF NOT EXISTS idx_reviews_reviewee ON reviews (reviewee_id);
