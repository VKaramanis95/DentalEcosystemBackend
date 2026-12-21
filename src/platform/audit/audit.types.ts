import type { DbClient } from "@/platform/database/transaction";

/** Actions written to the audit log. Add new actions here – never free-text strings at call sites. */
export const AUDIT_ACTIONS = {
  userSignedUp: "auth.sign_up",
  userLoggedIn: "auth.login",
  emailVerified: "auth.email_verified",
  passwordReset: "auth.password_reset",
  passwordChanged: "auth.password_changed",
  userStatusChanged: "users.status_changed",
  userVerificationChanged: "users.verification_changed",
  staffRoleAssigned: "staff.role_assigned",
  staffRoleRevoked: "staff.role_revoked",
  userDeleted: "users.deleted",
  licenceSubmitted: "licences.submitted",
  licenceCorrected: "licences.corrected",
  licenceReviewed: "licences.reviewed",
  dentistProfileSaved: "dentist_profiles.saved",
  clinicCreated: "clinics.created",
  clinicUpdated: "clinics.updated",
  locationAdded: "locations.added",
  locationUpdated: "locations.updated",
  locationReviewed: "locations.reviewed",
  locationDeactivated: "locations.deactivated",
  locationReactivated: "locations.reactivated",
  locationDeleted: "locations.deleted",
  clinicDeactivated: "clinics.deactivated",
  clinicReactivated: "clinics.reactivated",
  clinicDeleted: "clinics.deleted",
  practiceRequested: "practices.requested",
  practiceDecided: "practices.decided",
  practiceEnded: "practices.ended",
  chairCreated: "chairs.created",
  chairUpdated: "chairs.updated",
  chairRatesChanged: "chairs.rates_changed",
  chairPublished: "chairs.published",
  chairUnpublished: "chairs.unpublished",
  chairDeleted: "chairs.deleted",
  chairReviewed: "chairs.reviewed",
  usernameRequested: "usernames.requested",
  usernameReviewed: "usernames.reviewed",
} as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

/** Metadata is a flat set of non-sensitive values. Never put passwords, tokens or medical data here. */
export type AuditMetadata = Record<string, string | number | boolean | null>;

export interface AuditEntry {
  action: AuditAction;
  entityType: string;
  entityId?: string | null;
  actorUserId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: AuditMetadata;
}

/** What other modules depend on. */
export interface AuditRecorder {
  record(entry: AuditEntry, db?: DbClient): Promise<void>;
}
