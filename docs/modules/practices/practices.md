# Module: practices (clinics, addresses, where dentists practise)

Follows the specification's Organization / OrganizationMembership / Location / DentistLocation, simplified for
step A (19 Dec 2026). Chairs are in [chairs.md](../rent-a-chair/chairs.md); opening hours, services and the public "find a dentist" come in later steps.

| Table | What it holds |
|---|---|
| `organizations` | The clinic as a business: public name, private legal name (kind `CLINIC` only for now). |
| `organization_memberships` | Team role in the clinic; only `OWNER` for now. Management authority, not access to patients. |
| `locations` | One practice address in Greece (postal code, municipality, phone) and its premises review state. |
| `dentist_locations` | A dentist's right to practise at an address: `OWNED`, `HOST_ASSIGNMENT` (associate) or later `CHAIR_RENTAL`. |

## Rules (decided 19 Dec 2026)

| Rule | Where |
|---|---|
| Only dentists with a VERIFIED licence create clinics, add addresses, ask to work somewhere or decide requests (`PROFESSIONAL_NOT_VERIFIED`) | `PracticesService` |
| Everything can be prepared privately at once; an address is public only after an admin approves the premises (`verification.review`) | `Location.review()` |
| Changing the address lines, postal code or municipality, raising the number of chairs, or editing a rejected address, sends it back to PENDING; label, phone or fewer chairs do not | `Location.edit()` |
| Every address declares its number of chairs (`chairCount`, 1–30, added 20 Dec 2026); the owner lists at most that many chairs there | `Location`, `ChairsService.create` |
| A rejection needs a reason the owner sees; staff cannot review their own clinic | model + service |
| The creator becomes the owner, with an APPROVED `OWNED` link to every address they add | `PracticesRepository.createClinic/addLocation` |
| Working at another practice: the dentist asks (approved addresses only, not their own), the owner approves or declines | `requestToPractise`, `decideRequest` |
| The associate can withdraw or leave (`WITHDRAWN`, allowed even if their licence lapsed); the owner can revoke an approved associate (`REVOKED`); the owner's own link cannot be removed | `PracticeLink.end()` |
| After a decline, revoke or withdrawal the dentist may ask again (the same row is reopened) | `PracticeLink.reopen()` |
| Associates do not see the clinic's legal name | `toMyPracticeResponse()` |
| The owner can take an address, or the whole clinic, off public view (`active: false`; out of the practice search, its chairs out of Find a chair, no new requests) and turn it on again; deactivating needs no valid licence, reactivating does. Not while it has appointments with patients or rented chairs (`LOCATION_IN_USE`, `details.blockers`) (20 Dec 2026) | `Location.deactivate()`, `PracticesService.setLocationActive/setClinicActive` |
| Deleting an address or clinic is permanent and only allowed when nothing is attached: no appointments, rentals, chairs or associates (PENDING/APPROVED). The clinic's only address cannot be deleted on its own (`LAST_LOCATION`) | `PracticesService.deleteLocation/deleteClinic` |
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
| GET | `/api/v1/locations?q=` | verified dentist; approved addresses only |
| POST | `/api/v1/locations/{id}/practice-requests` | verified dentist |
| GET | `/api/v1/practice-requests?state=` | owner |
| PATCH | `/api/v1/practice-requests/{id}` | owner: `APPROVED` or `DECLINED` |
| DELETE | `/api/v1/practice-requests/{id}` | the dentist (withdraw/leave) or the owner (revoke) |
| GET | `/api/v1/locations/reviews?state=` | `verification.review` |
| PATCH | `/api/v1/locations/{id}/review` | `verification.review`: `APPROVED`, or `REJECTED` with `reason` |

## Not built yet (next steps)

- Opening hours and services per location; scheduling and appointments.
- Map point, administrative areas and markets as reference tables; the address is free text for now.
- Evidence documents for premises authority (needs file storage).
- More team roles (practice manager etc.) and admin tools to hide a clinic.
