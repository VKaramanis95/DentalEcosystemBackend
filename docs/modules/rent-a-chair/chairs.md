# Module: chairs (Rent a Chair, step B – listings)

Follows the specification's ChairResource / ChairListing / ChairRateVersion (19 Dec 2026). Listing only:
rental requests, bookings and payments come in a later step.

| Table | What it holds |
|---|---|
| `chair_resources` | The physical chair at an address; a name (`code`) unique per address. |
| `chair_listings` | The rentable offer: description, conditions, exclusions, state and the staff check. One per chair. |
| `chair_listing_facilities` | Standard facilities, each `INCLUDED` or `EXTRA` with a fixed price in cents. |
| `chair_rate_versions` | Price history per unit (hour, day, calendar month). The newest version of a unit is its price; an inactive version means the unit is no longer offered. |

## Rules

| Rule | Where |
|---|---|
| Only a verified dentist who owns the address's clinic manages its chairs (`PROFESSIONAL_NOT_VERIFIED`, `FORBIDDEN`) | `ChairsService.ownedLocation` |
| A new chair is a private `DRAFT`; it can be prepared before the address is approved. Its description needs 20+ characters from the start (`CHAIR_DESCRIPTION_TOO_SHORT`) | `ChairListing.draft()`, DTOs |
| An address holds at most the number of chairs it declares (`chairCount`, checked in the premises review) (`CHAIR_LIMIT_REACHED`, `details.limit`) | `ChairsService.create` |
| Published at once (changed 19 Dec 2026) with an APPROVED address, a price, hours and a 20+ character description (`CHAIR_NOT_READY`, `details.missing`) | `ChairListing.publish()` |
| Publish while the address waits for review (25 Dec 2026): the request is kept (`publishWhenApproved`, `meta.waitingForAddress`, audit `chairs.publish_waiting`) and the chair goes live when staff approve the address, inside their review transaction. The owners get `CHAIRS_PUBLISHED`; drafts still to publish (or a waiting chair that lost its hours or price) give `CHAIRS_READY_TO_PUBLISH`. Unpublish cancels the wait | `ChairsService.publishAfterAddressApproval` (registered with practices' `registerLocationApprovedHandler`) |
| Texts with phone numbers (10+ digits), emails, links, @handles or messenger names are refused on create, edit and publish (`CHAIR_CONTACT_DETAILS`, `details.fields`) | `containsContactDetails()` |
| Staff (`verification.review`) check published listings afterwards: mark checked, or deactivate (`REJECTED`) with a reason; not for their own clinic | `ChairListing.review()`, `ChairsService.review` |
| A deactivated listing can be edited by the owner but published again only by staff (`APPROVED` reactivates it; the owner gets `CHAIR_DEACTIVATED`) (20 Dec 2026) | `ChairListing.publish()/review()` |
| A content change keeps the listing public and puts it back on the staff check list (`reviewedAt` cleared); price changes do not | `ChairListing.edit()`, `rateChanges()` |
| Listings still `PENDING_REVIEW` from before the change: staff approve (publish) or reject, or the owner publishes them | `ChairListing.review()/publish()` |
| Public = `PUBLISHED` listing at an `APPROVED` address (`isPublic`) | `toChairResponse()` |
| The owner can take a listing down (`UNPUBLISHED`) and publish it again later | `ChairListing.unpublish()` |
| Amounts are integer cents in EUR | DTOs |
| Every change is in the audit log (`chairs.*`) | `ChairsService` |

## Endpoints

| Method | Path | Who |
|---|---|---|
| GET, POST | `/api/v1/locations/{id}/chairs` | clinic owner |
| PATCH, DELETE | `/api/v1/chairs/{id}` | clinic owner |
| PUT | `/api/v1/chairs/{id}/rates` | clinic owner |
| POST | `/api/v1/chairs/{id}/publish` | clinic owner |
| POST | `/api/v1/chairs/{id}/unpublish` | clinic owner |
| GET | `/api/v1/chairs/reviews?toCheck=true` | staff, `verification.review` |
| PATCH | `/api/v1/chairs/{id}/review` | staff, `verification.review` |
| GET | `/api/v1/chair-listings?q&facilities&unit&maxPriceMinor&priceUnit&sort` | verified dentist (Find a chair) |
| GET | `/api/v1/chair-listings/{id}` | verified dentist |

## Find a chair

Published listings at APPROVED addresses of clinics the searcher does not own, newest first. The response has the
municipality and the owner's approved username (`host.username`, null = anonymous) – never the exact address,
clinic name or private names (specification: "approved username, approximate area"). Filters:

- `q`: municipality (contains, ignoring accents, capitals and final sigma: "μαρουσι" finds "Μαρούσι") or postal code (starts with).
- `facilities`: comma list; every one must be offered (included or extra).
- `unit`: only chairs rentable per hour, day or month.
- `maxPriceMinor` + `priceUnit`: at most this price (cents) per unit; `priceUnit` defaults to `unit`, else DAY.
- `sort`: `newest` (default) or `price` (lowest first in `priceUnit`; chairs without that unit last).

Area, price and sort run on the current price versions after reading at most 500 published chairs with the facilities
(`CHAIR_SEARCH_CAP`); move this into SQL (with a folded municipality column) when listings grow.
