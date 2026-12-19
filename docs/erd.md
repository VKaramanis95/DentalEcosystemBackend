# Entity relationship diagram

Updated with every module. Current: Auth + Users + Professional licences + Dentist profiles.

```mermaid
erDiagram
  User ||--o{ Session : "has"
  User ||--o{ Account : "signs in with"
  User |o--o{ AuditLog : "acts in"
  User ||--o{ PlatformRoleAssignment : "holds staff role"
  User |o--o{ PlatformRoleAssignment : "assigned by"
  User ||--o| DentistProfile : "has"
  User ||--o{ ProfessionalLicence : "submits"
  User |o--o{ ProfessionalLicence : "reviews"

  User {
    string id PK
    string email UK
    string name "First Last (built from the two fields)"
    string firstName
    string lastName
    boolean emailVerified
    AccountType accountType "PATIENT | DENTIST | DENTAL_TECHNICIAN | DENTAL_SERVICES | DENTAL_BUSINESS | null (staff)"
    UserStatus status "PENDING | ACTIVE | RESTRICTED | SUSPENDED | CLOSURE_PENDING | CLOSED | ANONYMIZED"
    VerificationStatus verificationStatus "NOT_REQUIRED | PENDING | VERIFIED | REJECTED"
    datetime lastLoginAt
    datetime closureRequestedAt
    datetime closedAt
    datetime anonymizedAt
  }
  DentistProfile {
    string userId PK "and FK to User"
    string displayName
    string city
    DentalSpecialty specialty
    string phone "optional"
    string_array languages "ISO 639-1"
    string biography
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
