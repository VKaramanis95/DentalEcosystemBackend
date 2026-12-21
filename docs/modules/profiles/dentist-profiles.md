# Module: dentist profiles

A dentist's own profile: the name, city, specialty, phone, languages and biography that patients will see.
One row per dentist (`dentist_profiles`), created on the first save and deleted with the account.

## Rules and where they live

| Rule | Where |
|---|---|
| Only `DENTIST` accounts have a profile (`PROFILE_NOT_AVAILABLE` otherwise) | `DentistProfilesService` |
| Text is trimmed and spaces collapsed; the biography keeps paragraph breaks | `normalizeDentistProfile()` in `src/modules/profiles/models/dentist-profile.model.ts` |
| Specialty is one of `GENERAL`, `ORTHODONTICS`, `PERIODONTICS`, `SURGERY`, `PEDIATRIC` | `DENTAL_SPECIALTIES` |
| Languages are ISO 639-1 codes from `PROFILE_LANGUAGES`, no duplicates | model + DTO |
| Phone is optional, 7–15 digits, only digits, spaces, `+ - ( )` | `isValidPhone()` |
| Every save is in the audit log (`dentist_profiles.saved`, `metadata.created` on the first) | `DentistProfilesService.saveMine()` |
| The profile will be shown publicly only once the licence is VERIFIED | not built yet: the "find a dentist" area |

## Endpoints

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/api/v1/users/me/dentist-profile` | dentist (also PENDING / RESTRICTED) | `{ profile, suggestedDisplayName, professionallyVerified }`; `profile` is null before the first save. |
| PUT | `/api/v1/users/me/dentist-profile` | dentist (also PENDING / RESTRICTED) | Whole profile each time: `displayName` (2–120), `city` (2–100), `specialty`, `phone?`, `languages?`, `biography?` (≤ 600). |

## Not built yet

- Practice locations, opening hours and services (separate pages in the dentist dashboard).
- Profile photo (needs file storage).
- Public profile page and the "find a dentist" search.
