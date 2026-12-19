# Module: public usernames

Individual professionals appear in Marketplace and Rent a Chair under a username, never their private name
(specification v2.5, privacy rules). Decided 19 Dec 2026.

| Table | What it holds |
|---|---|
| `public_usernames` | One row per user: the latest requested name and its review state, and the approved name shown publicly. Both lower-case forms are unique across all users. |

The specification keeps `username` on `users`; a separate table keeps the review state and the approved name while a change waits.

## Rules

| Rule | Where |
|---|---|
| Any non-staff account may choose one | `UsernamesService.assertAllowed` |
| 3–30 characters: Latin letters, digits and single `.` `_` `-`; starts with a letter, does not end with a separator | `usernameProblem()` |
| Not the real first or last name (also written in Greek), no staff-like words (admin, support…), no 6+ digits or links | `usernameProblem()` |
| Unique without regard to case, also against names already approved for others | `UsernamesRepository.isTaken` |
| New or changed names wait for staff (`verification.review`); the approved one stays public meanwhile; a rejection needs a reason | `PublicUsername.change/review` |
| Going back to the approved name cancels a pending change without a review | `PublicUsername.change` |
| Every request and decision is in the audit log (`usernames.*`) | `UsernamesService` |

## Endpoints

| Method | Path | Who |
|---|---|---|
| GET, PUT | `/api/v1/users/me/username` | signed-in, non-staff |
| GET | `/api/v1/usernames/reviews` | staff, `verification.review` |
| PATCH | `/api/v1/usernames/{userId}/review` | staff, `verification.review` |
