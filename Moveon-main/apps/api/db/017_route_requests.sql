ALTER TABLE bookings ADD COLUMN boarding_stop uuid REFERENCES listing_stops(id),
 ADD COLUMN alighting_stop uuid REFERENCES listing_stops(id);
CREATE TABLE route_requests(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 origin text NOT NULL, destination text NOT NULL,
 from_lat double precision NOT NULL, from_lng double precision NOT NULL,
 to_lat double precision NOT NULL, to_lng double precision NOT NULL,
 seats smallint NOT NULL CHECK(seats BETWEEN 1 AND 6),
 category text, travel_day text, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,from_lat,from_lng,to_lat,to_lng)
);
CREATE INDEX route_requests_by_user ON route_requests(user_id,created_at);
