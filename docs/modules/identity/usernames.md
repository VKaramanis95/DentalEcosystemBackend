# Module: public usernames

Individual professionals appear in Marketplace and Rent a Chair under a username, never their private name
(specification v2.5, privacy rules). Decided 19 Dec 2026; since 25 Dec 2026 it is chosen at sign-up and needs no staff approval.

| Table | What it holds |
|---|---|
| `public_usernames` | One row per user: the username (`username`, `normalized`) and the public copy (`approvedUsername`, `approvedNormalized`), now always the same. Both lower-case forms are unique across all users. `state` is APPROVED; PENDING/REJECTED rows from before were settled by the migration `20261225220000_usernames_without_review` (waiting names made public; a rejected change fell back to the earlier public name). |

## Rules

| Rule | Where |
|---|---|
| Any non-staff account has one; the registration form asks for it | `UsernamesService.assertAllowed`, website `/api/auth/register` |
| 3–30 characters: Latin letters, digits and single `.` `_` `-`; starts with a letter, does not end with a separator | `usernameProblem()` |
| Not the real first or last name (also written in Greek), no staff-like words (admin, support…), no 6+ digits or links | `usernameProblem()` |
| Unique without regard to case (409 `USERNAME_TAKEN`) | `UsernamesRepository.isTaken`, unique indexes |
| Public at once, also when changed; no staff approval (25 Dec 2026) | `PublicUsername.request/change` |
| Every choice is in the audit log (`usernames.requested`) | `UsernamesService` |

## Sign-up

The website checks the username before creating the account (`POST /api/v1/usernames/check`, public, with the first and last name typed), signs up, then sets it (`PUT /api/v1/users/me/username`, allowed with limited access). If someone took it in between, the account exists without one and the user chooses another on the profile page.

## Endpoints

| Method | Path | Who |
|---|---|---|
| POST | `/api/v1/usernames/check` | public (registration form) |
| GET, PUT | `/api/v1/users/me/username` | signed-in, non-staff |

The staff review endpoints (`/api/v1/usernames/reviews`, `/api/v1/usernames/{userId}/review`) were removed on 25 Dec 2026.
