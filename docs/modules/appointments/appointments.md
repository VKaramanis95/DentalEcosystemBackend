# Appointments

Patients book listed dentists (27 Dec 2026). Follows the v2.5 rules: instant booking with no acceptance step, a
dentist never booked twice at the same time, service, duration and price frozen at booking, cancellation by either side,
and completion or no-show by the dentist. Who and where can be booked comes from "Find a dentist" (directory), so the
public profile and the booking always agree.

## Where and when

| Address | Working windows |
| --- | --- |
| Own (the dentist owns the clinic) | The address's weekly patient hours, on each date |
| Rented chair | The accepted rental's working times (`rentalId` is stored on the visit) |

- Free starts: a 15-minute step from each window's start; the visit (service duration) fits inside the window.
- Every CONFIRMED visit of the dentist at any address is taken out.
- At least 2 hours ahead, at most 8 weeks ahead (as far as "Find a dentist" shows rental days).
- `GET /api/v1/dentists/{slug}/availability?locationId&serviceId&from&days` (public, up to 14 days). `serviceId` is
  the service `id` on the public profile.

## Booking

- `POST /api/v1/appointments` `{ dentistId, locationId, serviceId, date, time, note? }`: patient accounts only (403
  `APPOINTMENT_PATIENTS_ONLY`).
- The dentist's and patient's users rows are locked (stable order), the free times are computed again in the same
  transaction, and the start must be one of them (409 `SLOT_NOT_AVAILABLE`). Parallel requests for one time: one wins.
- The patient has no overlapping visit (409 `APPOINTMENT_OVERLAP`) and at most 5 upcoming (409 `APPOINTMENT_LIMIT`).
- The note has no phone numbers, emails or links (400 `APPOINTMENT_CONTACT_DETAILS`). No clinical details asked.
- A price the dentist keeps for the practice (HIDDEN) is stored as null.
- Notifications: APPOINTMENT_BOOKED to the dentist (with the patient's name), APPOINTMENT_CONFIRMED to the patient.

## After booking

| Action | Who | When |
| --- | --- | --- |
| Cancel `POST /appointments/{id}/cancel { reason? }` | patient or dentist | until the start; from 30 minutes before, late (reason required, `lateCancellation`) |
| Complete `POST /appointments/{id}/complete` | dentist | from the start |
| No-show `POST /appointments/{id}/no-show` | dentist | 30 minutes after the start (patient told) |

Lists: `GET /appointments/mine` (patient) and `GET /appointments/dentist` (dentist), `scope=upcoming|past`.
Each response gives local date and times at the address, `cancel.canCancel`, `cancel.lateFrom`, `canComplete`,
`canMarkNoShow`. The dentist sees the patient's name; no contact details either way (in-app only).

## With other modules

- Practices: upcoming visits block hiding or deleting an address (`APPOINTMENTS`); any past visit blocks deleting it
  (`APPOINTMENT_HISTORY`, hide it instead), because visits are kept as history.
- Rent a chair: cancelling an accepted rental cancels the renter's upcoming visits at that chair in the same
  transaction and tells the patients (`data.cause = RENTAL_CANCELLED`; by the renter = DENTIST, by the host =
  SYSTEM). Rental responses give `appointments` (upcoming visits) and the cancel response `meta.appointmentsCancelled`.
- Hooks register when the appointments and rent-a-chair containers load; every API route imports
  `src/composition/wiring.ts` so they are in place whichever route a new server process serves first.

## Not yet

Rescheduling (consent-based), patient reviews, disputes of a no-show (48 hours), dentist time off, Reserved Capacity
and paid booking plans, reminders.
