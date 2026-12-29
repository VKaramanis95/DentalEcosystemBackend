# Chair rentals (rent-a-chair module, 21 Dec 2026)

A verified dentist asks to rent a chair found in Find a chair; the clinic owner accepts or declines.
An accepted rental is also how a dentist works at another dentist's clinic for that period.

## Rules

| Rule | Where |
| --- | --- |
| Only a verified dentist asks, for a published chair at an approved, active address of another clinic (`OWN_CHAIR`) | `RentalsService.request` |
| The period is in the address's local time: whole hours of one day, whole days (start and end included) or whole calendar months; it becomes `[startsAt, endsAt)` in UTC (daylight saving handled) | `toRentalPeriod`, `platform/utils/zoned-time.ts` |
| The unit must be offered (`RENTAL_PERIOD`, `UNIT_NOT_OFFERED`) and the period at least the chair's minimum for it (`RENTAL_MINIMUM`) | `ChairRental.request` |
| It starts in the future and within a year; at most 366 days or 24 months | `ChairRental.request`, DTO |
| The price is frozen from the current price version (unit price × quantity, VAT flag) | `ChairRental.request` |
| The optional message and a decline reason refuse phone numbers, emails and links (`RENTAL_CONTACT_DETAILS`) | model |
| A time already given to someone is refused (`CHAIR_NOT_AVAILABLE`); the same renter cannot ask twice for overlapping time (`RENTAL_DUPLICATE`) | `RentalsService.request` |
| Requesting and accepting lock the chair row (`SELECT … FOR UPDATE`), so two acceptances for one chair run one after the other | `RentalsRepository.lockChair` |
| PENDING → ACCEPTED or DECLINED (owner), WITHDRAWN (renter); a request that starts unanswered becomes EXPIRED | `ChairRental` |
| On acceptance, other waiting requests for overlapping time are declined automatically (`autoDeclined`, audit `rentals.auto_declined`) | `RentalsService.accept` |
| Before acceptance the renter sees the municipality and the owner's username; the owner sees the renter's username and that the licence is verified. After acceptance: names and emails both ways, and the clinic, exact address and phone for the renter | `toRentalResponse` |
| Waiting or current rentals block deleting the chair (`CHAIR_IN_USE`) and deactivating or deleting the address or clinic (`LOCATION_IN_USE`, blocker `CHAIR_RENTALS`, registered with practices) | `ChairsService.delete`, `container.ts` |
| Deleting a chair with only past rentals removes them with it | schema (cascade) |

## Ratings (21 Dec 2026)

| Rule | Where |
| --- | --- |
| After an ACCEPTED rental has ended, the owner rates the renter (subject RENTER) and the renter rates the owner who accepted (subject HOST), once each, within 14 days (`RENTAL_REVIEW_NOT_ALLOWED`, `RENTAL_REVIEW_EXISTS`) | `writeReview` |
| 1–5 stars and an optional comment without contact details | `writeReview`, DTO |
| A rating is shown once both sides have rated, or when the 14 days are over (`visibleAt`), so neither side answers the other | `writeReview`, `ReviewsRepository.makeVisible` |
| The owner sees the requester's rating as a renter on every request; the renter sees the owner's rating as a host in Find a chair and on the rental | `RentalsService.enrich`, `ChairsService.searchPublished` |

Not yet: payments and the Flexible fee, cancelling an accepted rental, calendars, messages, contracts.

## Endpoints

| Method | Path | Who |
| --- | --- | --- |
| POST | `/api/v1/chair-listings/{id}/rentals` | verified dentist |
| GET | `/api/v1/rentals/mine?status=` | renter |
| GET | `/api/v1/rentals/incoming?status=&chairId=` | clinic owner |
| GET | `/api/v1/rentals/{id}` | renter or owner |
| POST | `/api/v1/rentals/{id}/accept` | verified owner (`meta.autoDeclined`) |
| POST | `/api/v1/rentals/{id}/decline` | owner, optional `reason` |
| POST | `/api/v1/rentals/{id}/withdraw` | renter |
| POST | `/api/v1/rentals/{id}/review` | renter or owner, after the end, within 14 days |

## Cancelling an accepted rental (22 Dec 2026)

- Either side can cancel an ACCEPTED rental: the renter or the clinic owner (host).
- Deadline: up to **48 hours before the start** (`cancel.deadline`). After that: 409 `RENTAL_CANCEL_TOO_LATE`.
- An optional reason, without contact details. The status becomes CANCELLED and the time is free again.
- **3 cancellations within 90 days** by the same person on the same side → that side is **blocked for 14 days** (`rental_blocks`):
  - renter: no new rental requests (403 `RENTAL_BLOCKED`, `details.until`);
  - host: every chair of theirs is hidden from Find a chair and takes no requests. Rentals already accepted stay.
- `GET /api/v1/rentals/standing` shows the count and any block for each side; `POST /api/v1/rentals/{id}/cancel` returns it in `meta.standing`.
- Audit: `rentals.cancelled`, `rentals.blocked`.
- The renter's upcoming patient visits at that chair are cancelled with it and the patients told (27 Dec 2026, see [appointments](../appointments/appointments.md)); `appointments` on each rental shows how many there are, `meta.appointmentsCancelled` how many were cancelled.
- Payments and refunds are not part of this yet.

## Suspended or closed accounts (29 Dec 2026)

When staff suspend or close a dentist's account (any status in which they can no longer sign in), in the same
transaction:

- accepted rentals not ended yet, as renter or as owner, are **cancelled by the platform** at any time (the 48-hour rule
  does not apply): `cancelledSide` is null and `cancelledById` the staff member, so it never counts towards anyone's
  3-in-90-days limit; the renter's patient visits at that chair are cancelled too (patients told); the other side gets
  RENTAL_CANCELLED with `by` PLATFORM;
- waiting requests are closed: the person's own requests are withdrawn (the owner is not told), requests to their chairs
  are declined (the renter gets RENTAL_DECLINED);
- their chairs disappear from Find a chair (a chair is shown only while its clinic has an owner who can still use the
  account).

`PATCH /users/{id}/status` returns `meta.rentalsCancelled` and `meta.rentalRequestsClosed`. Reactivating brings none of
it back.

## Hours: each chair has its own (23 Dec 2026)

- The address's opening hours (`/locations/{id}/hours`) are only what the dentist offers his own patients, with the services.
- **Each chair has its own hours** (`PUT /api/v1/chairs/{id}/hours`), set in the chair form: weekly, up to 2 intervals a day, independent of the patient hours. A chair is published only once it has them (`missingToPublish` HOURS). Migration `20261223170000_chair_hours_per_chair` gave every existing chair the rental hours its address had, and removed the second schedule from addresses.
- **By the hour** the renter picks the hours inside the chair's hours (otherwise 400 `RENTAL_PERIOD`, reason OUTSIDE_HOURS).
- **By the day or month** the renter works the chair's hours on each day they are set. A day rental is charged per such day; no such day in the period: reason NO_WORKING_DAYS.
- The chair's week at the request is frozen on day and month rentals (`workWeek`); the 48-hour cancellation counts from the first day's opening time. Overlaps compare actual working times.

## Platform commission (25 Dec 2026)

- One percentage for everyone, taken from the **owner's side**: the renter pays `totalMinor`, the owner receives `totalMinor − commissionMinor`.
- Set by a finance admin (`finance.manage`, super admin): `PUT /api/v1/commission { percent, note? }`, 0–50% with at most two decimals. Every change is a new row in `platform_commissions` (`GET /api/v1/commission/history`) and an audit entry `platform.commission_updated` with `{ from, to }` in basis points. With no row, the commission is 0.
- `GET /api/v1/commission` (any signed-in user) returns the rate now, so the chair form can show the owner what he will receive.
- Each rental freezes the rate of its request (`chair_rentals.commissionBasisPoints`, `commissionMinor`, rounded to whole cents); a later change applies to new requests only.
- In the rental response, `commission { percent, amountMinor, ownerNetMinor }` is filled for the owner and null for the renter.
- No payments yet: the commission is calculated and shown; collecting it comes with payments.

