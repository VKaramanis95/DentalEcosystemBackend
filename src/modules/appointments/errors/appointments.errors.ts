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
export class AppointmentContactDetailsError extends AppError {
  constructor() {
    super("APPOINTMENT_CONTACT_DETAILS", "Remove phone numbers, emails and links from the note.", 400);
  }
}
