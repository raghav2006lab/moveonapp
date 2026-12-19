# Listings & Search

## Publishing rules (enforced server-side)
| Rule | Where |
|------|-------|
| Publisher must hold the **VERIFIED** role for the category (read from DB, not the token) | `ListingsService.publish` |
| Vehicle must be owned by the user and `VERIFIED` | same |
| TAXI requires a commercial vehicle; private categories reject commercial vehicles | same |
| City must have the category enabled (e.g. bike pool off where not legal) | same |
| Seats ≤ vehicle seats − 1 (bike: 1 pillion) | same |
| **Cost-sharing cap** for car pool / bike pool / office commute: default ₹12 per km per seat (`COST_SHARE_MAX_PAISE_PER_KM`) | same |
| Daily private-journey limit (`MAX_PRIVATE_LISTINGS_PER_DAY`, default 6) | same |
| A fee rule must resolve; BUS requires an operator-specific rule | `PlatformFeesService.resolveRule` |

The cap and daily limit are **configurable heuristics** that help keep private carpooling separate from commercial taxi service. They are not legal determinations — have counsel set values per state.

## Search
`GET /search` returns only real, bookable inventory: SCHEDULED, future departure, category enabled in the city, publisher not blocked, enough available seats. Sorting: best match, lowest price, earliest, highest rated, shortest detour. Demo listings carry `isDemo: true` so the UI labels them.

`GET /listings/fee-preview` shows listed amount, platform fee and what the publisher receives before publishing.
