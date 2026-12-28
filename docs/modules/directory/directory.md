# Find a dentist (25 Dec 2026)

The public directory patients use without signing in: search, map and each dentist's page. Read only.

## Who is listed

- A user with `accountType = DENTIST`, `verificationStatus = VERIFIED`, `status = ACTIVE` and a dentist profile,
- with at least one address of their own clinic (`DentistLocation` OWNED, APPROVED) that staff approved (`reviewState = APPROVED`) and the owner has not deactivated (`active = true`).
- Only those addresses are shown. Anyone else gets 404 on the profile, with no hint whether the account exists.
- **Or** (25 Dec 2026) with upcoming rental days at a chair: an ACCEPTED rental not yet ended and starting within the next 8 weeks (`DIRECTORY_SCHEDULE_DAYS`), shown by the renter (`chair_rentals.shownInDirectory`, default on, switch on the rental card) and allowed by the chair's owner (`chair_listings.rentersInDirectory`, default on, switch in the chair form), at an approved, active address, once the renter has listed at least one service of their own (the rental card reminds them). A dentist can be both.

## Dentists who rent a chair

- The rented address appears with `kind: RENTED` and `sessions`: the dated working days of the next 8 weeks (hourly rentals: their hours; day and month rentals: the chair's hours on each open day), merged per day. Own addresses are `kind: OWN` with weekly patient hours.
- Their services there are their own (`dentist_services`, `GET/PUT /api/v1/users/me/services`, same rules and price visibility as an address's services); an address's services belong to its owner.
- The card shows `nextSession` (first upcoming day and area). Filters: area on the rented address, service on the dentist's own services.
- The days appear as soon as the owner accepts the rental; a cancellation removes them at once.
- Later, with patient appointments: a renter's free times will be the rental hours minus booked appointments, and cancelling a rental day with patient appointments will first show which appointments are lost, notify those patients and count towards the cancellation limit (3 in 90 days).

## What is shown

- Profile: display name, specialty, languages, biography (the card shows the first ~220 characters).
- Each listed address: clinic public name, label, address, postal code, municipality, map point (when found or placed), patient hours and services.
- Never: email, the profile's or address's phone, the clinic's legal name, chairs, rentals, commission.

## Prices

The dentist chooses per service (`priceVisibility`): `PUBLIC` everyone, `SIGNED_IN` signed-in users only, `HIDDEN` nobody. Each service's `price.access` is:

| access | meaning |
|---|---|
| VISIBLE | `priceFromMinor` ("from" price, cents) |
| SIGN_IN | the visitor is not signed in; the website offers "sign in to see the price" |
| ON_REQUEST | hidden, or no price entered: "price at the practice" |

`meta.signedIn` tells the website whether the caller was signed in (`optionalAuth`: a session with full access; anything else counts as a visitor).

The result card features one service: the one searched for, else a check-up, else the dentist's first; among addresses the lowest price the visitor may see.

## Search

`GET /api/v1/dentists?q=&area=&specialty=&service=&language=&page=&limit=` (public)

- `q`: dentist or clinic name; accents and case do not matter (matched in the application, not the database locale).
- `area`: a postal code or its first digits (2–5), or a municipality name (accent and case blind, part of the name is enough).
- `specialty` (GENERAL, ORTHODONTICS, PERIODONTICS, SURGERY, PEDIATRIC), `service` (catalogue code), `language` (ISO 639-1 from the profile list).
- Sorted by name; 10 per page (at most 30). Each card shows the addresses that matched.
- `pins`: the map points of every match (not only the page), at most 500.

`GET /api/v1/dentists/areas` – municipalities with listed dentists and how many (for the area filter).

`GET /api/v1/dentists/{slug}` – the profile. The link is `name-<id>` (Greek letters written in Latin, e.g. `maria-papadopoulou-<id>`); only the id at the end counts, so old links keep working after a name change.

## Not built yet

- Booking and messaging (the profile says "coming soon"); next availability on the card.
- Photos, ratings and reviews of dentists.
- "Near me" (distance) search: needs PostGIS or a distance query on the stored points.
- Dentists who work at a clinic outside the platform (their address would need the same approval as clinics).

## Renters' first services (25 Dec 2026)

When a rental is accepted and the renter has no services of their own yet, the practices module adds the usual ones
for their specialty (`DEFAULT_SERVICES_BY_SPECIALTY`, catalogue durations, no price → "price at the practice",
visible to everyone), in the same transaction (`ensureDentistServices`, audit `dentists.services_updated` with
`automatic: true`). So a renter appears in "Find a dentist" on their rental days without filling anything in. Hours are
never asked: they come from the rental. The renter checks and changes the services on "My rentals", in the box
"How patients see you"; with no services at all they are not listed.

## Map: several dentists at one practice (25 Dec 2026)

Each map point carries `kind` (OWN / RENTED), `addressLine1`, `languages` and, for renters, `nextSession` (their next
day there). The site shows one marker per practice with the number of dentists; choosing it opens a window listing
them (own practice first, then renters with their next day), each linking to their profile.

## For booking (27 Dec 2026)

Each service on the profile carries its `id` (address service, or the dentist's own service at a rented chair).
Internally each rented address also carries its rental blocks (UTC, with the rental id), which appointments uses for
free times; `getListedDentist(id)` gives the whole profile or null.

## Ratings (28 Dec 2026)

Cards and profiles carry `rating { average, count }` from patients' appointment reviews (hidden ones left out).
