# Module: practices (clinics, addresses, where dentists practise)

Follows the specification's Organization / OrganizationMembership / Location / DentistLocation, simplified for
step A (19 Dec 2026). Chairs are in [chairs.md](../rent-a-chair/chairs.md); opening hours, services and the public "find a dentist" come in later steps.

| Table | What it holds |
|---|---|
| `organizations` | The clinic as a business: public name, private legal name (kind `CLINIC` only for now). |
| `organization_memberships` | Team role in the clinic; only `OWNER` for now. Management authority, not access to patients. |
| `locations` | One practice address in Greece (postal code, municipality, phone) and its premises review state. |
| `dentist_locations` | A dentist's right to practise at an address: `OWNED` (the clinic owner); later `CHAIR_RENTAL`. Associates (`HOST_ASSIGNMENT`) were removed on 21 Dec 2026. |

## Rules (decided 19 Dec 2026)

| Rule | Where |
|---|---|
| Only dentists with a VERIFIED licence create clinics, add addresses, ask to work somewhere or decide requests (`PROFESSIONAL_NOT_VERIFIED`) | `PracticesService` |
| Everything can be prepared privately at once; an address is public only after an admin approves the premises (`verification.review`) | `Location.review()` |
| Changing the address lines, postal code or municipality, raising the number of chairs, or editing a rejected address, sends it back to PENDING; label, phone or fewer chairs do not | `Location.edit()` |
| Every address declares its number of chairs (`chairCount`, 1–30, added 20 Dec 2026); the owner lists at most that many chairs there | `Location`, `ChairsService.create` |
| A rejection needs a reason the owner sees; staff cannot review their own clinic | model + service |
| The creator becomes the owner, with an APPROVED `OWNED` link to every address they add | `PracticesRepository.createClinic/addLocation` |
| After a decline, revoke or withdrawal the dentist may ask again (the same row is reopened) | `PracticeLink.reopen()` |
| The owner can take an address, or the whole clinic, off public view (`active: false`; its chairs out of Find a chair) and turn it on again; deactivating needs no valid licence, reactivating does. Not while it has appointments with patients or rented chairs (`LOCATION_IN_USE`, `details.blockers`) (20 Dec 2026) | `Location.deactivate()`, `PracticesService.setLocationActive/setClinicActive` |
| Deleting an address or clinic is permanent and only allowed when nothing is attached: no appointments, rentals or chairs. The clinic's only address cannot be deleted on its own (`LAST_LOCATION`) | `PracticesService.deleteLocation/deleteClinic` |
| Appointments and chair rentals are checked through `LocationUsageCheck`s that their modules add to the practices container when they are built; none exist yet | `PracticesServiceDeps.usageChecks` |
| Every change is in the audit log (`clinics.*`, `locations.*`, `practices.*`) | `PracticesService` |

## Endpoints

| Method | Path | Who |
|---|---|---|
| GET | `/api/v1/practices/mine` | dentist |
| POST | `/api/v1/clinics` | verified dentist |
| PATCH | `/api/v1/clinics/{id}` | owner |
| POST | `/api/v1/clinics/{id}/locations` | owner |
| PATCH | `/api/v1/locations/{id}` | owner (`meta.backToReview`) |
| DELETE | `/api/v1/locations/{id}` | owner (nothing attached; not the last address) |
| POST | `/api/v1/locations/{id}/deactivate` · `/reactivate` | owner (reactivate: verified) |
| DELETE | `/api/v1/clinics/{id}` | owner (nothing attached at any address) |
| POST | `/api/v1/clinics/{id}/deactivate` · `/reactivate` | owner (reactivate: verified) |
| GET | `/api/v1/locations/reviews?state=` | `verification.review` |
| PATCH | `/api/v1/locations/{id}/review` | `verification.review`: `APPROVED`, or `REJECTED` with `reason` |

## Not built yet (next steps)

- Opening hours and services per location; scheduling and appointments.
- Map point, administrative areas and markets as reference tables; the address is free text for now.
- Evidence documents for premises authority (needs file storage).
- More team roles (practice manager etc.) and admin tools to hide a clinic.

## Opening hours and services per address (22 Dec 2026)

Needed for patient appointments later. The clinic owner keeps them; changing them does not send the address back to review.

**Patient hours** – `GET|PUT /api/v1/locations/{id}/hours` (23 Dec 2026): what the address offers the dentist's own patients, together with the services. Chairs for rent have their own hours (`PUT /api/v1/chairs/{id}/hours`); the patient hours never affect them.

- Weekly, per weekday (1 = Monday … 7 = Sunday), up to 2 intervals a day, e.g. 09:00–14:00 and 17:00–21:00.
- HH:MM in the address's timezone, 5-minute steps, `24:00` allowed for closing. Days not listed are closed.
- No holidays or exceptions yet.
- 400 `OPENING_HOURS_INVALID` with `details.reason` (WEEKDAY, DUPLICATE_DAY, TOO_MANY_INTERVALS, TIME, STEP, ORDER, OVERLAP) and `details.weekday`.

**Services** – `GET|PUT /api/v1/locations/{id}/services`, catalogue `GET /api/v1/service-catalog`
- Each is a catalogue code (CHECKUP, CLEANING, FILLING, ROOT_CANAL, EXTRACTION, WISDOM_TOOTH, IMPLANT, CROWN, DENTURES, WHITENING, PERIODONTAL, ORTHODONTIC_CONSULT, PEDIATRIC, XRAY, EMERGENCY) or a custom name (2–80 characters).
- Duration 5–480 minutes in 5-minute steps; optional price "from" in cents. At most 40, kept in the order given; no duplicates.
- 400 `LOCATION_SERVICES_INVALID` with `details.reason` (TOO_MANY, NAME, DUPLICATE, DURATION, PRICE) and `details.index`.
- Audit: `locations.hours_updated`, `locations.services_updated`.

## Hourly rentals and opening hours (21 Dec 2026)

- (Superseded on 22 Dec 2026 by the separate chair rental hours above.) Hourly chair rentals are accepted only inside the address's opening hours, once it has them (400 `RENTAL_PERIOD`, reason OUTSIDE_HOURS). Day and month rentals are not limited. Find a chair shows the opening hours.
- Each dentist's own hours were tried and withdrawn on 21 Dec 2026 to keep things simple: only the clinic's opening hours exist (migration `20261222120000_remove_dentist_hours` drops the table).
