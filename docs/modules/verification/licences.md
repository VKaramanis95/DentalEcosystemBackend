# Module: professional licences

Dentists and dental technicians submit their licence details; a verification admin approves or rejects them.
The decision is copied to the user's `verificationStatus`, which the rest of the platform reads
(`professionallyVerified` in `/api/v1/users/me`).

## Rules and where they live

| Rule | Where |
|---|---|
| Only `DENTIST` and `DENTAL_TECHNICIAN` have a licence (`LICENCE_NOT_REQUIRED` otherwise) | `User.requiresLicenceVerification()` in `src/modules/identity/models/user.model.ts` |
| A new submission starts `PENDING`; while `PENDING` the owner may correct it | `src/modules/verification/models/licence.model.ts` |
| A `PENDING` licence is reviewed once: `VERIFIED`, or `REJECTED` with a reason | `Licence.review()` |
| After a rejection the owner submits a **new** row; the old one stays as history | `LicencesService.submit()` |
| A `VERIFIED` licence cannot be changed by the owner (`LICENCE_ALREADY_VERIFIED`) – changes go through support | `Licence.correct()`, `LicencesService.submit()` |
| Staff cannot review their own licence | `LicencesService.review()` |
| Every submission, correction and review is in the audit log (`licences.submitted`, `licences.corrected`, `licences.reviewed`) | `LicencesService` |

The older endpoint `PATCH /api/v1/users/{id}/verification` (from NestJS) still sets `verificationStatus` directly,
without a licence row. Prefer `PATCH /api/v1/licences/{id}`, which keeps the review with the details that were checked.

## Endpoints

| Method | Path | Who | Body / query | Notes |
|---|---|---|---|---|
| GET | `/api/v1/users/me/licence` | signed in (also PENDING / RESTRICTED) | – | `{ required, licence }`; `licence` is the newest submission or `null`. |
| PUT | `/api/v1/users/me/licence` | dentist, dental technician (also PENDING) | `registrationNumber` (1–40), `issuingBody` (2–120), `country` (2–56; two letters are stored upper-case) | New submission, or a correction while PENDING. 403 `LICENCE_NOT_REQUIRED`, 409 `LICENCE_ALREADY_VERIFIED`. |
| GET | `/api/v1/licences` | `verification.review` | `status` (PENDING / VERIFIED / REJECTED, optional), `page`, `limit` | Oldest first, with the owner's name, email and account type. |
| PATCH | `/api/v1/licences/{id}` | `verification.review` | `{ "decision": "VERIFIED" }` or `{ "decision": "REJECTED", "reason": "..." }` (3–500) | 409 `LICENCE_NOT_PENDING` when already reviewed. |

The professional never sees who reviewed their licence; staff see `reviewedById`.

## Not built yet

- Uploading documents (photo of the licence, CV): needs a file-storage decision.
- Emails to the professional when a licence is approved or rejected: needs the email provider.
- Checking the number automatically against an official register.
