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
  userRenamed: "users.renamed",
  accountClosureRequested: "users.closure_requested",
  accountErased: "users.erased",
  dataExported: "users.data_exported",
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
  locationHoursUpdated: "locations.hours_updated",
  locationServicesUpdated: "locations.services_updated",
  dentistServicesUpdated: "dentists.services_updated",
  locationPinSet: "locations.pin_set",
  chairPublishWaiting: "chairs.publish_waiting",
  clinicDeactivated: "clinics.deactivated",
  clinicReactivated: "clinics.reactivated",
  clinicDeleted: "clinics.deleted",
  chairCreated: "chairs.created",
  chairUpdated: "chairs.updated",
  chairRatesChanged: "chairs.rates_changed",
  commissionUpdated: "platform.commission_updated",
  chairHoursUpdated: "chairs.hours_updated",
  chairPublished: "chairs.published",
  chairUnpublished: "chairs.unpublished",
  chairDeleted: "chairs.deleted",
  rentalRequested: "rentals.requested",
  rentalAccepted: "rentals.accepted",
  rentalDeclined: "rentals.declined",
  rentalAutoDeclined: "rentals.auto_declined",
  rentalWithdrawn: "rentals.withdrawn",
  rentalDirectoryChanged: "rentals.directory_changed",
  rentalReviewed: "rentals.reviewed",
  rentalCancelled: "rentals.cancelled",
  rentalBlocked: "rentals.blocked",
  appointmentBooked: "appointments.booked",
  appointmentCancelled: "appointments.cancelled",
  appointmentRescheduled: "appointments.rescheduled",
  patientPhoneChanged: "appointments.patient_phone_changed",
  appointmentCompleted: "appointments.completed",
  appointmentNoShow: "appointments.no_show",
  timeOffAdded: "appointments.time_off_added",
  timeOffRemoved: "appointments.time_off_removed",
  reviewCreated: "reviews.created",
  reviewReplied: "reviews.replied",
  reviewModerated: "reviews.moderated",
  reviewHidden: "reviews.hidden",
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
