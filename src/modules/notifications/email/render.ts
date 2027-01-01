import type { NotificationData, NotificationType } from "../models/notification.model";
import type { Locale } from "@/platform/i18n/locale";
import { toLatin } from "@/platform/text/latin";

/**
 * Email text for each notification type, in the reader's language (29 Dec 2026): Greek or English. Names of people
 * and clinics are written in Latin characters in English emails (ELOT 743), like on the English website.
 */
const SUBJECTS: Record<Locale, Record<NotificationType, string>> = {
  el: {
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
  },
  en: {
    LICENCE_APPROVED: "Your licence has been verified",
    LICENCE_REJECTED: "Your licence was not approved",
    USERNAME_APPROVED: "Your username was approved",
    USERNAME_REJECTED: "Your username was not approved",
    LOCATION_APPROVED: "Your clinic address was approved",
    LOCATION_REJECTED: "Your clinic address was not approved",
    CHAIR_TAKEN_DOWN: "Your chair listing was taken down",
    CHAIR_REACTIVATED: "Your chair listing is active again",
    CHAIRS_PUBLISHED: "Your chairs are published",
    CHAIRS_READY_TO_PUBLISH: "Your address was approved: publish your chairs",
    RENTAL_REQUESTED: "New chair rental request",
    RENTAL_ACCEPTED: "Your rental request was accepted",
    RENTAL_DECLINED: "Your rental request was declined",
    RENTAL_AUTO_DECLINED: "The time you asked for went to someone else",
    RENTAL_WITHDRAWN: "A rental request was withdrawn",
    RENTAL_CANCELLED: "A rental was cancelled",
    RENTAL_REVIEWED: "You received a review",
    RENTAL_BLOCKED: "Temporary limit because of cancellations",
    APPOINTMENT_BOOKED: "New patient appointment",
    APPOINTMENT_CONFIRMED: "Your appointment is confirmed",
    APPOINTMENT_CANCELLED: "An appointment was cancelled",
    APPOINTMENT_NO_SHOW: "A missed appointment was recorded",
    APPOINTMENT_REMINDER: "Appointment reminder",
    DENTIST_DAY_SUMMARY: "Your appointments today",
    REVIEW_INVITE: "How was your appointment?",
    APPOINTMENT_RESCHEDULED: "A patient changed the time of their appointment",
    REVIEW_RECEIVED: "New review from a patient",
    REVIEW_REJECTED: "Your review text was not approved",
    ADMIN_REVIEW_TO_CHECK: "Review to check",
    ADMIN_LICENCE_SUBMITTED: "New licence to check",
    ADMIN_LOCATION_SUBMITTED: "New address to check",
    ADMIN_CHAIR_PUBLISHED: "New chair listing to check",
    ADMIN_USERNAME_REQUESTED: "New username to check",
  },
};

/** Readable labels for the details of appointment and review emails; other keys stay as they are. */
const LABELS: Record<Locale, Record<string, string>> = {
  el: {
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
  },
  en: {
    startsAt: "Date and time",
    previousStartsAt: "Previous time",
    service: "Service",
    dentist: "Dentist",
    patient: "Patient",
    clinic: "Clinic",
    address: "Address",
    reason: "Reason",
    rating: "Stars",
    count: "Appointments",
    first: "First appointment",
    times: "Times",
    date: "Date",
  },
};

/** The service catalogue's names (the website has the same in locales/*.json, services.catalog). */
const SERVICES: Record<Locale, Record<string, string>> = {
  el: {
    CHECKUP: "Εξέταση / έλεγχος", CLEANING: "Καθαρισμός", FILLING: "Σφράγισμα", ROOT_CANAL: "Απονεύρωση", EXTRACTION: "Εξαγωγή",
    WISDOM_TOOTH: "Εξαγωγή φρονιμίτη", IMPLANT: "Εμφύτευμα", CROWN: "Στεφάνη", DENTURES: "Οδοντοστοιχίες", WHITENING: "Λεύκανση",
    PERIODONTAL: "Περιοδοντική θεραπεία", ORTHODONTIC_CONSULT: "Ορθοδοντική εκτίμηση", PEDIATRIC: "Παιδοδοντία", XRAY: "Ακτινογραφία",
    EMERGENCY: "Επείγον περιστατικό",
  },
  en: {
    CHECKUP: "Check-up", CLEANING: "Cleaning", FILLING: "Filling", ROOT_CANAL: "Root canal", EXTRACTION: "Extraction",
    WISDOM_TOOTH: "Wisdom tooth removal", IMPLANT: "Implant", CROWN: "Crown", DENTURES: "Dentures", WHITENING: "Whitening",
    PERIODONTAL: "Periodontal treatment", ORTHODONTIC_CONSULT: "Orthodontic consultation", PEDIATRIC: "Children's dentistry", XRAY: "X-ray",
    EMERGENCY: "Emergency",
  },
};

const GREETING: Record<Locale, (name: string) => string> = { el: (name) => `Γεια σας ${name},`, en: (name) => `Hello ${name},` };
const SIGNATURE: Record<Locale, string> = { el: "Dental Ecosystem", en: "Dental Ecosystem" };

/** Keys that steer the site's wording, not meant for the reader. */
const HIDDEN = new Set(["by", "cause", "part", "when"]);
/** Names of people, clinics and places: in Latin characters in English emails. */
const NAMES = new Set(["dentist", "patient", "clinic", "address"]);

const INTL: Record<Locale, string> = { el: "el-GR", en: "en-GB" };

/** "2026-12-29T14:00:00.000Z" → "Τρίτη 29 Δεκεμβρίου 2026, 16:00" or "Tuesday 29 December 2026 at 16:00" (Greek time). */
const dateTime = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(INTL[locale], { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Athens" }).format(new Date(iso));

/** "2026-12-30" → "Τετάρτη 30 Δεκεμβρίου 2026" or "Wednesday 30 December 2026". */
const dateOnly = (date: string, locale: Locale) =>
  new Intl.DateTimeFormat(INTL[locale], { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));

function show(key: string, value: unknown, locale: Locale): unknown {
  if ((key === "startsAt" || key === "previousStartsAt") && typeof value === "string") return dateTime(value, locale);
  if (key === "date" && typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return dateOnly(value, locale);
  if (key === "service" && typeof value === "string") return SERVICES[locale][value] ?? value;
  if (locale === "en" && NAMES.has(key) && typeof value === "string") return toLatin(value);
  return value;
}

export function renderEmail(type: NotificationType, data: NotificationData, link: string, websiteUrl: string, name: string, locale: Locale = "el") {
  const subject = SUBJECTS[locale][type];
  const details = Object.entries(data)
    .filter(([key, value]) => value !== null && value !== "" && !HIDDEN.has(key))
    .map(([key, value]) => `${LABELS[locale][key] ?? key}: ${show(key, value, locale)}`)
    .join("\n");
  return {
    subject,
    text: [GREETING[locale](locale === "en" ? toLatin(name) : name), "", `${subject}.`, details, "", `${websiteUrl}/gr/${locale}${link}`, "", SIGNATURE[locale]]
      .filter((line) => line !== undefined)
      .join("\n"),
  };
}
