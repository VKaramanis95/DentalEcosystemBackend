import type { NotificationData, NotificationType } from "../models/notification.model";

/**
 * Email text for each notification type (Greek, the platform's language for now). Placeholder wording: it must be
 * approved, and the user's language stored, before emails are switched on (NOTIFICATION_EMAILS=true).
 */
const SUBJECTS: Record<NotificationType, string> = {
  LICENCE_APPROVED: "Η άδεια ασκήσεως επαγγέλματος επαληθεύτηκε",
  LICENCE_REJECTED: "Η άδεια ασκήσεως επαγγέλματος δεν εγκρίθηκε",
  USERNAME_APPROVED: "Το όνομα χρήστη εγκρίθηκε",
  USERNAME_REJECTED: "Το όνομα χρήστη δεν εγκρίθηκε",
  LOCATION_APPROVED: "Η διεύθυνση του ιατρείου εγκρίθηκε",
  LOCATION_REJECTED: "Η διεύθυνση του ιατρείου δεν εγκρίθηκε",
  CHAIR_TAKEN_DOWN: "Η αγγελία έδρας απενεργοποιήθηκε",
  CHAIR_REACTIVATED: "Η αγγελία έδρας ενεργοποιήθηκε ξανά",
  CHAIRS_PUBLISHED: "Οι έδρες σας δημοσιεύτηκαν",
  CHAIRS_READY_TO_PUBLISH: "Η διεύθυνση εγκρίθηκε: δημοσιεύστε τις έδρες σας",
  RENTAL_REQUESTED: "Νέο αίτημα ενοικίασης έδρας",
  RENTAL_ACCEPTED: "Το αίτημα ενοικίασης έγινε δεκτό",
  RENTAL_DECLINED: "Το αίτημα ενοικίασης απορρίφθηκε",
  RENTAL_AUTO_DECLINED: "Η ώρα που ζητήσατε δόθηκε σε άλλον",
  RENTAL_WITHDRAWN: "Ένα αίτημα ενοικίασης αποσύρθηκε",
  RENTAL_CANCELLED: "Μια ενοικίαση ακυρώθηκε",
  RENTAL_REVIEWED: "Λάβατε αξιολόγηση",
  RENTAL_BLOCKED: "Προσωρινός περιορισμός λόγω ακυρώσεων",
  APPOINTMENT_BOOKED: "Νέο ραντεβού ασθενή",
  APPOINTMENT_CONFIRMED: "Το ραντεβού σας επιβεβαιώθηκε",
  APPOINTMENT_CANCELLED: "Ένα ραντεβού ακυρώθηκε",
  APPOINTMENT_NO_SHOW: "Καταγράφηκε μη προσέλευση στο ραντεβού",
  APPOINTMENT_REMINDER: "Υπενθύμιση ραντεβού",
  DENTIST_DAY_SUMMARY: "Τα σημερινά σας ραντεβού",
  REVIEW_INVITE: "Πώς πήγε το ραντεβού σας;",
  APPOINTMENT_RESCHEDULED: "Ένας ασθενής άλλαξε την ώρα του ραντεβού του",
  REVIEW_RECEIVED: "Νέα αξιολόγηση από ασθενή",
  REVIEW_REJECTED: "Το κείμενο της αξιολόγησης δεν εγκρίθηκε",
  ADMIN_REVIEW_TO_CHECK: "Αξιολόγηση για έλεγχο",
  ADMIN_LICENCE_SUBMITTED: "Νέα άδεια για έλεγχο",
  ADMIN_LOCATION_SUBMITTED: "Νέα διεύθυνση για έλεγχο",
  ADMIN_CHAIR_PUBLISHED: "Νέα αγγελία έδρας για έλεγχο",
  ADMIN_USERNAME_REQUESTED: "Νέο όνομα χρήστη για έλεγχο",
};

/** Readable labels for the details of appointment and review emails; other keys stay as they are. */
const LABELS: Record<string, string> = {
  startsAt: "Ημερομηνία και ώρα",
  previousStartsAt: "Προηγούμενη ώρα",
  service: "Υπηρεσία",
  dentist: "Οδοντίατρος",
  patient: "Ασθενής",
  clinic: "Ιατρείο",
  address: "Διεύθυνση",
  reason: "Αιτιολογία",
  rating: "Αστέρια",
  count: "Ραντεβού",
  first: "Πρώτο ραντεβού",
  times: "Ώρες",
  date: "Ημερομηνία",
};
/** Keys that steer the site's wording, not meant for the reader. */
const HIDDEN = new Set(["by", "cause", "part", "when"]);

/** "2026-12-29T14:00:00.000Z" → "Τρίτη 29 Δεκεμβρίου 2026, 16:00" (Greek time). */
const greekDateTime = (iso: string) =>
  new Intl.DateTimeFormat("el-GR", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Athens" }).format(new Date(iso));

/** "2026-12-30" → "Τετάρτη 30 Δεκεμβρίου 2026". */
const greekDate = (date: string) =>
  new Intl.DateTimeFormat("el-GR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));

const show = (key: string, value: unknown) => {
  if ((key === "startsAt" || key === "previousStartsAt") && typeof value === "string") return greekDateTime(value);
  if (key === "date" && typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return greekDate(value);
  return value;
};

export function renderEmail(type: NotificationType, data: NotificationData, link: string, websiteUrl: string, name: string) {
  const details = Object.entries(data)
    .filter(([key, value]) => value !== null && value !== "" && !HIDDEN.has(key))
    .map(([key, value]) => `${LABELS[key] ?? key}: ${show(key, value)}`)
    .join("\n");
  return {
    subject: SUBJECTS[type],
    text: [`Γεια σας ${name},`, "", SUBJECTS[type] + ".", details, "", `${websiteUrl}/gr/el${link}`].filter((line) => line !== undefined).join("\n"),
  };
}
