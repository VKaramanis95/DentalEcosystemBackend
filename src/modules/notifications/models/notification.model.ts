/**
 * Notifications (25 Dec 2026): what happened, for whom, and which page to open. The website turns `type` + `data` into
 * text in the reader's language; `email` marks the important ones that will also be emailed once a provider exists.
 */
export const NOTIFICATION_TYPES = {
  // The dentist's own account
  LICENCE_APPROVED: { email: true },
  LICENCE_REJECTED: { email: true },
  USERNAME_APPROVED: { email: false },
  USERNAME_REJECTED: { email: true },
  // His clinic and chairs
  LOCATION_APPROVED: { email: true },
  LOCATION_REJECTED: { email: true },
  CHAIR_TAKEN_DOWN: { email: true },
  CHAIR_REACTIVATED: { email: false },
  /** The address was approved and the chairs waiting for it were published (data.count, data.address). */
  CHAIRS_PUBLISHED: { email: true },
  /** The address was approved; chairs still to publish, e.g. drafts or something missing (data.count, data.address). */
  CHAIRS_READY_TO_PUBLISH: { email: true },
  // Chair rentals
  RENTAL_REQUESTED: { email: true },
  RENTAL_ACCEPTED: { email: true },
  RENTAL_DECLINED: { email: true },
  RENTAL_AUTO_DECLINED: { email: true },
  RENTAL_WITHDRAWN: { email: false },
  RENTAL_CANCELLED: { email: true },
  RENTAL_REVIEWED: { email: false },
  RENTAL_BLOCKED: { email: true },
  // Patient appointments (data: startsAt, service, clinic; never contact details)
  /** To the dentist: a patient booked (data.patient = name). */
  APPOINTMENT_BOOKED: { email: true },
  /** To the patient: the booking is confirmed (data.dentist, data.address). */
  APPOINTMENT_CONFIRMED: { email: true },
  /** To the other side (data.by PATIENT | DENTIST | SYSTEM, data.reason, data.cause RENTAL_CANCELLED). */
  APPOINTMENT_CANCELLED: { email: true },
  /** To the patient: the dentist marked that they did not come. */
  APPOINTMENT_NO_SHOW: { email: true },
  /** To the dentist: the patient moved the visit (data.startsAt the new time, data.previousStartsAt the old one). */
  APPOINTMENT_RESCHEDULED: { email: true },
  /** To the dentist, from 07:00 on a day with confirmed visits (data.date, data.count, data.first, data.times). */
  DENTIST_DAY_SUMMARY: { email: true },
  /** To the patient, from 10:00 the day after a completed visit with no review yet (data.dentist, data.startsAt). */
  REVIEW_INVITE: { email: true },
  /** To the patient: 24 hours (data.when DAY) or 2 hours (HOURS) before (data.dentist, data.clinic, data.address). */
  APPOINTMENT_REMINDER: { email: true },
  /** To the dentist: a patient reviewed a visit (data.rating, data.service). */
  REVIEW_RECEIVED: { email: true },
  /** To the author: staff did not approve the text (data.part COMMENT | REPLY, data.reason). */
  REVIEW_REJECTED: { email: true },
  // Staff: something waits for a check
  ADMIN_LICENCE_SUBMITTED: { email: false },
  ADMIN_LOCATION_SUBMITTED: { email: false },
  ADMIN_CHAIR_PUBLISHED: { email: false },
  ADMIN_USERNAME_REQUESTED: { email: false },
  /** To staff: a review comment or a reply waits for approval (data.part). */
  ADMIN_REVIEW_TO_CHECK: { email: false },
} as const;
export type NotificationType = keyof typeof NOTIFICATION_TYPES;
export const NOTIFICATION_TYPE_NAMES = Object.keys(NOTIFICATION_TYPES) as NotificationType[];

/** Values for the text, e.g. { code: "Chair 1", reason: "…" }; never contact details of the other side. */
export type NotificationData = Record<string, string | number | null>;

export interface NotificationEvent {
  type: NotificationType;
  data?: NotificationData;
  /** Website path without the language, e.g. "/dashboard/dentist/locations?view=owner". */
  link: string;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  type: NotificationType;
  data: NotificationData;
  link: string;
  readAt: Date | null;
  createdAt: Date;
}

/** One row per recipient; the same person is never notified twice of one event. */
export function rowsFor(userIds: readonly string[], event: NotificationEvent) {
  return [...new Set(userIds)].map((userId) => ({
    userId,
    type: event.type,
    data: event.data ?? {},
    link: event.link,
    emailWanted: NOTIFICATION_TYPES[event.type].email,
  }));
}

/** Website pages the notifications open (paths without the language). */
export const NOTIFICATION_LINKS = {
  verification: "/dashboard/dentist/verification",
  profile: "/dashboard/dentist/profile",
  myClinics: "/dashboard/dentist/locations?view=mine",
  chairRequests: "/dashboard/dentist/locations?view=owner",
  myRentals: "/dashboard/dentist/locations?view=rentals",
  dentistAppointments: "/dashboard/dentist/appointments",
  patientAppointments: "/dashboard/client/appointments",
  dentistReviews: "/dashboard/dentist/appointments?view=reviews",
  patientReviews: "/dashboard/client/reviews",
  adminVerification: "/admin/verification",
} as const;
