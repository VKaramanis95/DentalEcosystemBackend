import { AppError, NotFoundError } from "@/platform/errors/app.errors";

export class AppointmentNotFoundError extends NotFoundError {
  constructor() {
    super("Appointment");
  }
}

/** Only patient accounts book visits (403). */
export class PatientsOnlyError extends AppError {
  constructor() {
    super("APPOINTMENT_PATIENTS_ONLY", "Only patient accounts can book an appointment.", 403);
  }
}

/** The address or service is not one the dentist offers in "Find a dentist" (404). */
export class BookingOptionNotFoundError extends AppError {
  constructor(what: "DENTIST" | "LOCATION" | "SERVICE") {
    super("BOOKING_NOT_FOUND", "This dentist, address or service cannot be booked.", 404, { reason: what });
  }
}

/** The time is no longer free, outside the dentist's hours, too soon or too far ahead (409). */
export class SlotNotAvailableError extends AppError {
  constructor() {
    super("SLOT_NOT_AVAILABLE", "This time is not available any more. Choose another time.", 409);
  }
}

/** The patient already has a visit at that time (409). */
export class PatientBusyError extends AppError {
  constructor() {
    super("APPOINTMENT_OVERLAP", "You already have an appointment at this time.", 409);
  }
}

/** Too many upcoming visits (409, details.limit). */
export class TooManyAppointmentsError extends AppError {
  constructor(limit: number) {
    super("APPOINTMENT_LIMIT", `You can have up to ${limit} upcoming appointments.`, 409, { limit });
  }
}

/** Cancelling less than 30 minutes before the start needs a reason (400). */
export class AppointmentReasonRequiredError extends AppError {
  constructor() {
    super("APPOINTMENT_REASON_REQUIRED", "Give a reason for cancelling less than 30 minutes before the start.", 400);
  }
}

/** Not possible in the visit's state or at this time (409, details.reason: STARTED, NOT_STARTED, TOO_EARLY or the status). */
export class AppointmentStateError extends AppError {
  constructor(reason: string) {
    super("APPOINTMENT_STATE", "This is not possible for this appointment now.", 409, { reason });
  }
}

/** Phone numbers, emails or links in the note (400): contact goes through the platform. */
/** The visit cannot be moved (409): `reason` STATUS, LATE (under 30 minutes to go), LIMIT (moved twice), SAME_TIME. */
export class RescheduleNotAllowedError extends AppError {
  constructor(reason: "STATUS" | "LATE" | "LIMIT" | "SAME_TIME") {
    super("APPOINTMENT_RESCHEDULE", "This appointment cannot be moved to another time.", 409, { reason });
  }
}

/** A patient saves at most 50 dentists (409). */
export class FavoritesLimitError extends AppError {
  constructor(limit: number) {
    super("FAVORITES_LIMIT", `You can save up to ${limit} dentists.`, 409, { limit });
  }
}

/** Booking needs the patient's mobile phone the first time (400). */
export class PhoneRequiredError extends AppError {
  constructor() {
    super("PHONE_REQUIRED", "Give your mobile phone number: the dentist may need to call you about the appointment.", 400);
  }
}

/** Not a usable mobile number (400): Greek mobiles 69…, or another country's number with + and its code. */
export class PhoneInvalidError extends AppError {
  constructor() {
    super("PHONE_INVALID", "Give a mobile number: 69… for Greece, or + and the country code.", 400);
  }
}

export class AppointmentContactDetailsError extends AppError {
  constructor() {
    super("APPOINTMENT_CONTACT_DETAILS", "Remove phone numbers, emails and links from the note.", 400);
  }
}

/** Time off for dentists only (403). */
export class TimeOffDentistsOnlyError extends AppError {
  constructor() {
    super("TIME_OFF_DENTISTS_ONLY", "Only dentists can add time off.", 403);
  }
}

/** The dates or times do not make a span (400, details.reason TIME, END_BEFORE_START, TOO_LONG). */
export class TimeOffInvalidError extends AppError {
  constructor(reason: string) {
    super("TIME_OFF_INVALID", "Check the dates and times of the time off.", 400, { reason });
  }
}

/** The time off is over already (400). */
export class TimeOffInPastError extends AppError {
  constructor() {
    super("TIME_OFF_IN_PAST", "This time off is already over.", 400);
  }
}

/**
 * Patients have booked in that time (409, details.appointments): send again with cancelAppointments and a reason to
 * cancel them (the patients are told), or change the dates.
 */
export class TimeOffConflictError extends AppError {
  constructor(appointments: { id: string; date: string; start: string; end: string; patient: string; service: string | null; clinicName: string }[]) {
    super("TIME_OFF_CONFLICTS", "Patients have appointments in this time.", 409, { appointments });
  }
}

export class TimeOffNotFoundError extends NotFoundError {
  constructor() {
    super("Time off");
  }
}

export class ReviewNotFoundError extends NotFoundError {
  constructor() {
    super("Review");
  }
}

/** Only the patient of a completed visit, within 30 days, once (409, details.reason NOT_COMPLETED, EXPIRED, ALREADY_REVIEWED). */
export class ReviewNotAllowedError extends AppError {
  constructor(reason: "NOT_COMPLETED" | "EXPIRED" | "ALREADY_REVIEWED") {
    super("REVIEW_NOT_ALLOWED", "This visit cannot be reviewed.", 409, { reason });
  }
}

/** Not possible for the review now (409, details.reason HIDDEN, ALREADY_REPLIED, NOT_PENDING, REASON_REQUIRED). */
export class ReviewStateError extends AppError {
  constructor(reason: string) {
    super("REVIEW_STATE", "This is not possible for this review now.", reason === "REASON_REQUIRED" ? 400 : 409, { reason });
  }
}
