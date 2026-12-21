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
- Payments and refunds are not part of this yet.
