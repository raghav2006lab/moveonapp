# Security fix: zero amounts at completion

**The problem.** Completing a booking posts two ledger rows (platform fee, driver or operator share), and the ledger rejects any amount of 0 or less. A zero amount made the whole completion fail, so the trip could never be completed and the driver was never settled. It could happen when:
- a taxi seat is priced at ₹20 or less (the ₹20 flat fee is capped at the fare, so the driver's share is 0), or
- an admin sets a fee rule to 0.

**The fix.** A ledger row is posted only when its amount is above 0. The booking, the settlement row and the cashback step are unchanged.

**For you to decide.** On a ₹10 taxi seat the platform keeps the whole fare and the driver gets ₹0. Consider a higher minimum price for taxi seats, or a fee that never exceeds a set share of the fare.

The older fixes are in `security-fixes.md` (login OTP and JWT secret) and `security-fixes-city-and-zero-amount.md` (city bans, tiny bookings and the welcome cashback).
