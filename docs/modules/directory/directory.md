# Find a dentist (25 Dec 2026)

The public directory patients use without signing in: search, map and each dentist's page. Read only.

## Who is listed

- A user with `accountType = DENTIST`, `verificationStatus = VERIFIED`, `status = ACTIVE` and a dentist profile,
- with at least one address of their own clinic (`DentistLocation` OWNED, APPROVED) that staff approved (`reviewState = APPROVED`) and the owner has not deactivated (`active = true`).
- Only those addresses are shown. Anyone else gets 404 on the profile, with no hint whether the account exists.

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
- Dentists who work at another clinic without owning one (with bookings, per the specification).
