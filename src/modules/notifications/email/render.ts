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
  REVIEW_RECEIVED: "Νέα αξιολόγηση από ασθενή",
  REVIEW_REJECTED: "Το κείμενο της αξιολόγησης δεν εγκρίθηκε",
  ADMIN_REVIEW_TO_CHECK: "Αξιολόγηση για έλεγχο",
  ADMIN_LICENCE_SUBMITTED: "Νέα άδεια για έλεγχο",
  ADMIN_LOCATION_SUBMITTED: "Νέα διεύθυνση για έλεγχο",
  ADMIN_CHAIR_PUBLISHED: "Νέα αγγελία έδρας για έλεγχο",
  ADMIN_USERNAME_REQUESTED: "Νέο όνομα χρήστη για έλεγχο",
};

export function renderEmail(type: NotificationType, data: NotificationData, link: string, websiteUrl: string, name: string) {
  const details = Object.entries(data)
    .filter(([, value]) => value !== null && value !== "")
    .map(([key, value]) => `${key}: ${value}`)
    .join("\n");
  return {
    subject: SUBJECTS[type],
    text: [`Γεια σας ${name},`, "", SUBJECTS[type] + ".", details, "", `${websiteUrl}/gr/el${link}`].filter((line) => line !== undefined).join("\n"),
  };
}
