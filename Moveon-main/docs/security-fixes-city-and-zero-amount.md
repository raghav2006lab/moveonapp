# Security fixes: city bans and zero-amount bookings

## City ban bypass
**What was wrong**
- `cityId` was optional when publishing. Leaving it out skipped the "is this category allowed in this city" check completely, so a bike-pool rider in a city where bike pooling is off could publish anyway.
- Search and checkout both treated a listing with no city as allowed everywhere.

**What happens now**
- `cityId` is required and validated when publishing (`ListingsService.publish`).
- The database enforces it too, so no code path can skip it:
  - `listings` INSERT trigger: a real (non-demo) listing needs a city where the category is enabled, and a price of at least ₹1.
  - `bookings` INSERT trigger: no new booking on a listing whose city/category is switched off. This also stops new bookings on listings published before a ban was applied.
- Demo listings (`is_demo`) are exempt.

**Still open**
- `cityId` is whatever the publisher sends. Nothing yet checks that the origin really lies inside that city, so someone could claim an allowed city while starting in a banned one. Fixing that needs city boundaries (centre + radius or polygon) in the `cities` table, then a point-in-city check on origin.
- Existing real listings with no city can no longer be booked. Fine for test data.

## Zero / tiny amount completion
**What was wrong**
- The welcome-cashback minimum booking value defaulted to 0, so a free or ₹1 ride, once completed, earned ₹100 from the platform. Two accounts could farm it: one publishes a cheap ride, the other books and completes it.
- Eligibility looked at the listed amount, not at money actually collected.

**What happens now**
- Hard floor of **₹50** for the welcome cashback: in code (`MIN_WELCOME_BOOKING_PAISE`, used even if a campaign is set to 0), in the campaign table (`CHECK min_booking_value >= 5000`, existing campaigns raised to ₹50) and as a database trigger on the grant.
- The trigger also requires that the qualifying booking has **real gateway-confirmed payments (status SUCCESS) of at least the minimum**. If not, the grant is skipped quietly: the trip still completes and the publisher is still settled; only the cashback is not credited.
- Listings need a price of at least ₹10 (`MIN_PRICE_PER_SEAT_PAISE`, default 1000 paise; the database refuses anything under ₹1). A booking cannot be created with a listed amount under ₹1 (non-demo listings).

**Values to confirm (business decisions)**
- ₹50 cashback floor and ₹10 minimum price are my defaults. To make farming clearly unprofitable, consider setting the campaign minimum to ₹100 (the reward size) from the admin side.

**Still open**
- Two colluding accounts can still trade a real ₹50+ ride. The fraud rules (`011_fraud`) and manual review are the answer to that, not a price floor.

## Before you run it
- Apply migration `013_city_and_zero_amount_guards.sql`.
- If you have seed or demo SQL that inserts listings or bookings, make sure those rows set `is_demo = true`, otherwise the new triggers will reject them.
- Database errors from these triggers use check-violation code `23514`. The normal API checks fire first, so users see friendly messages; the triggers are the last line of defence.
