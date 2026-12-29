# Entity relationship diagram

Updated with every module. Current: Auth + Users + Public usernames + Professional licences + Dentist profiles + Practices + Chairs.

```mermaid
erDiagram
  User ||--o{ Session : "has"
  User ||--o{ Account : "signs in with"
  User |o--o{ AuditLog : "acts in"
  User ||--o{ PlatformRoleAssignment : "holds staff role"
  User |o--o{ PlatformRoleAssignment : "assigned by"
  User ||--o| DentistProfile : "has"
  Organization ||--o{ OrganizationMembership : "team"
  User ||--o{ OrganizationMembership : "member of"
  Organization ||--o{ Location : "addresses"
  Location ||--o{ DentistLocation : "dentists practising"
  User ||--o{ DentistLocation : "practises at"
  User ||--o{ ProfessionalLicence : "submits"
  User |o--o{ ProfessionalLicence : "reviews"
  Location ||--o{ ChairResource : "chairs"
  ChairResource ||--o| ChairListing : "listing"
  ChairListing ||--o{ ChairListingFacility : "facilities"
  ChairListing ||--o{ ChairRateVersion : "price history"
  User |o--o{ ChairListing : "reviews"
  User ||--o| PublicUsername : "is shown as"

  User {
    string id PK
    string email UK
    string name "First Last (built from the two fields)"
    string firstName
    string lastName
    string nameLatin "optional, English website"
    boolean emailVerified
    AccountType accountType "PATIENT | DENTIST | DENTAL_TECHNICIAN | DENTAL_SERVICES | DENTAL_BUSINESS | null (staff)"
    UserStatus status "PENDING | ACTIVE | RESTRICTED | SUSPENDED | CLOSURE_PENDING | CLOSED | ANONYMIZED"
    VerificationStatus verificationStatus "NOT_REQUIRED | PENDING | VERIFIED | REJECTED"
    datetime lastLoginAt
    datetime closureRequestedAt
    datetime closedAt
    datetime anonymizedAt
  }
  Organization {
    string id PK
    OrganizationKind kind "CLINIC"
    string publicName
    string publicNameLatin "optional"
    string legalName "private"
  }
  OrganizationMembership {
    string organizationId FK
    string userId FK
    OrganizationRole role "OWNER"
    MembershipStatus status
  }
  Location {
    string id PK
    string organizationId FK
    string addressLine1
    string postalCode
    string municipality
    PremisesReviewState reviewState "PENDING | APPROVED | REJECTED"
  }
  DentistLocation {
    string dentistId FK
    string locationId FK
    PracticeSource source "OWNED | HOST_ASSIGNMENT | CHAIR_RENTAL"
    PracticeApprovalState approvalState
  }
  PublicUsername {
    string userId PK "and FK to User"
    string username "latest requested"
    string normalized UK
    UsernameState state "PENDING | APPROVED | REJECTED"
    string approvedUsername "shown publicly"
    string approvedNormalized UK
    string rejectionReason
  }
  ChairResource {
    string id PK
    string locationId FK
    string code "owner's name, unique per address"
    ChairType type "STATION"
  }
  ChairListing {
    string id PK
    string resourceId FK "one listing per chair"
    string description
    string conditions
    string exclusions
    ChairListingState state "DRAFT | PENDING_REVIEW | PUBLISHED | REJECTED | UNPUBLISHED"
    datetime submittedAt
    string reviewedById FK "verification admin"
    string rejectionReason
    datetime publishedAt
  }
  ChairListingFacility {
    string listingId FK
    string code "SUCTION, PARKING, ..."
    ChairFacilityAvailability availability "INCLUDED | EXTRA"
    int extraPriceMinor "cents, EXTRA only"
  }
  ChairRateVersion {
    string id PK
    string listingId FK
    ChairRateUnit unit "HOUR | DAY | CALENDAR_MONTH"
    boolean active "false = unit removed"
    int priceMinor "cents"
    string currency "EUR"
    int minimumUnits
    boolean taxIncluded
    datetime effectiveFrom
  }
  DentistProfile {
    string userId PK "and FK to User"
    string displayName
    string displayNameLatin "optional"
    string city
    DentalSpecialty specialty
    string phone "optional"
    string_array languages "ISO 639-1"
    string biography
    string biographyEn "optional"
  }
  ProfessionalLicence {
    string id PK
    string userId FK "owner (dentist or dental technician)"
    string registrationNumber
    string issuingBody
    string country "ISO code such as GR, or a country name"
    VerificationStatus status "PENDING | VERIFIED | REJECTED"
    datetime submittedAt
    datetime reviewedAt
    string reviewedById FK "verification admin"
    string rejectionReason
  }
  PlatformRoleAssignment {
    string id PK
    string userId FK
    PlatformRole role "SUPER_ADMIN | ADMIN | VERIFICATION_ADMIN | CATALOGUE_ADMIN | SUPPORT_ADMIN"
    string assignedById FK
    datetime grantedAt
    datetime revokedAt "null = active"
  }
  Session {
    string id PK
    string token UK
    string userId FK
    datetime expiresAt
    string ipAddress
    string userAgent
  }
  Account {
    string id PK
    string userId FK
    string providerId
    string accountId
    string password "hashed, email/password only"
  }
  Verification {
    string id PK
    string identifier
    string value
    datetime expiresAt
  }
  RateLimit {
    string id PK
    string key UK
    int count
    bigint lastRequest
  }
  AuditLog {
    string id PK
    string actorUserId FK
    string action
    string entityType
    string entityId
    json metadata
    datetime createdAt
  }
```

Cardinalities: a user has 0..n sessions and 1..n accounts (one per sign-in method). Deleting a user deletes its
sessions and accounts (cascade); audit rows keep their history with `actorUserId` set to null.
A user holds 0..n staff roles; revoking sets revokedAt and keeps the history.
Indexes: users(email) unique, platform_role_assignments(userId, revokedAt), users(accountType, status), sessions(token) unique, sessions(userId),
accounts(providerId, accountId) unique, accounts(userId), verifications(identifier), audit_logs by actor, entity and action.
