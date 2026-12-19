# Mobile search and results

Home has a search card. Pick a start city and a destination city, choose how many seats you need, and tap Search. The Results screen calls the server (`GET /search`) and shows only what it returns.

## What you can do on Results
- Choose Any day, Today or Tomorrow (India time).
- Turn on Verified only.
- Sort by Best match, Lowest price, Earliest, Top rated or Shortest detour.
- Pull down to refresh. If the request fails, a message and a Try again button appear.
- Tap a type on Home first to search only in that type (car pool, taxi, bus, bike pool, office commute).

## Cards
Each card shows route, departure time, seats left, distance from your pickup and drop, whether the owner is verified, rating (or New), and price per seat. Nothing is made up. Demo rows from the server are labelled. Cards are not tappable yet: the booking screen is the next step.

## API SLOT: places
`src/places.ts` holds a short list of cities with approximate centre points, so search works at city level (25 km around each centre). To search by street or landmark, connect a maps service by writing a `PlaceProvider` and using it as `placeProvider`.

## Still to do here
- Booking from a result (seat choice, passenger details, payment).
- Choosing a time of day, and filters for price and rating.
- Showing the results on a map.
