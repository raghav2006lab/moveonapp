ALTER TABLE listings ADD COLUMN commute_series uuid CHECK (commute_series IS NULL OR category='OFFICE_COMMUTE');
CREATE INDEX listings_commute_dates ON listings(commute_series,departs_at) WHERE commute_series IS NOT NULL;
INSERT INTO city_categories(city_id,category,enabled,legal_note)
SELECT cc.city_id,k.category,true,'MoveOn UAT only. No real transport.'
FROM city_categories cc JOIN cities c ON cc.city_id=c.id
CROSS JOIN (VALUES ('OFFICE_COMMUTE'::category),('TAXI'::category),('BUS'::category)) k(category)
WHERE current_database()='moveon_uat' AND c.active AND cc.enabled AND cc.category='CAR_POOL'
ON CONFLICT (city_id,category) DO NOTHING;
