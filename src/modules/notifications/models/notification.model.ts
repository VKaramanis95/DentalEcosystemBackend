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
  // Staff: something waits for a check
  ADMIN_LICENCE_SUBMITTED: { email: false },
  ADMIN_LOCATION_SUBMITTED: { email: false },
  ADMIN_CHAIR_PUBLISHED: { email: false },
  ADMIN_USERNAME_REQUESTED: { email: false },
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
  adminVerification: "/admin/verification",
} as const;
