import { AppError, NotFoundError } from "@/platform/errors/app.errors";

export class RentalNotFoundError extends NotFoundError {
  constructor() {
    super("Rental");
  }
}

/** The chosen period is not valid (400 RENTAL_PERIOD, details.reason). */
export class RentalPeriodError extends AppError {
  constructor(reason: "END_BEFORE_START" | "TOO_LONG" | "IN_THE_PAST" | "TOO_FAR_AHEAD" | "UNIT_NOT_OFFERED" | "OUTSIDE_HOURS" | "NO_WORKING_DAYS") {
    super("RENTAL_PERIOD", "The chosen rental period is not possible.", 400, { reason });
  }
}

/** Shorter than the chair's minimum for that unit (400 RENTAL_MINIMUM, details.unit, details.minimum). */
export class RentalMinimumError extends AppError {
  constructor(unit: string, minimum: number) {
    super("RENTAL_MINIMUM", `This chair is rented for at least ${minimum} ${unit.toLowerCase()} unit(s).`, 400, { unit, minimum });
  }
}

/** Phone numbers, emails, links or messenger names in the message (400). */
export class RentalContactDetailsError extends AppError {
  constructor() {
    super("RENTAL_CONTACT_DETAILS", "Remove phone numbers, emails and links: contact details are shared after acceptance.", 400);
  }
}

/** The chair is already rented for part of that time (409). */
export class ChairNotAvailableError extends AppError {
  constructor() {
    super("CHAIR_NOT_AVAILABLE", "The chair is already rented for part of this time.", 409);
  }
}

/** The renter already has a waiting or accepted request for this chair at that time (409). */
export class RentalDuplicateError extends AppError {
  constructor() {
    super("RENTAL_DUPLICATE", "You already asked for this chair at this time.", 409);
  }
}

/** The request is no longer waiting (409 RENTAL_STATE, details.status). */
export class RentalStateError extends AppError {
  constructor(status: string, action: string) {
    super("RENTAL_STATE", `A ${status.toLowerCase()} request cannot be ${action}.`, 409, { status });
  }
}

/** You cannot rent a chair of your own clinic (409). */
export class OwnChairError extends AppError {
  constructor() {
    super("OWN_CHAIR", "This chair belongs to your own clinic.", 409);
  }
}

/** The chair has waiting or current rentals (409 CHAIR_IN_USE). */
export class ChairInUseError extends AppError {
  constructor() {
    super("CHAIR_IN_USE", "This chair has waiting or current rentals; it can be deleted once they are over.", 409);
  }
}

/** A rating is not possible now (409 RENTAL_REVIEW_NOT_ALLOWED, details.reason: NOT_ACCEPTED, NOT_FINISHED, WINDOW_CLOSED, STARS). */
export class ReviewNotAllowedError extends AppError {
  constructor(reason: "NOT_ACCEPTED" | "NOT_FINISHED" | "WINDOW_CLOSED" | "STARS") {
    super("RENTAL_REVIEW_NOT_ALLOWED", "This rental cannot be rated now.", reason === "STARS" ? 400 : 409, { reason });
  }
}

/** This side has already rated the rental (409). */
export class ReviewExistsError extends AppError {
  constructor() {
    super("RENTAL_REVIEW_EXISTS", "You have already rated this rental.", 409);
  }
}

/** Less than 48 hours before the start (409 RENTAL_CANCEL_TOO_LATE, details.deadline). */
export class RentalCancelTooLateError extends AppError {
  constructor(deadline: Date) {
    super("RENTAL_CANCEL_TOO_LATE", "An accepted rental can be cancelled up to 48 hours before it starts.", 409, { deadline: deadline.toISOString() });
  }
}

/** After 3 cancellations within 90 days, this side is blocked for 14 days (403 RENTAL_BLOCKED, details.until). */
export class RentalBlockedError extends AppError {
  constructor(until: Date) {
    super("RENTAL_BLOCKED", "After 3 cancellations within 90 days, new rental requests are blocked for 14 days.", 403, { until: until.toISOString() });
  }
}
