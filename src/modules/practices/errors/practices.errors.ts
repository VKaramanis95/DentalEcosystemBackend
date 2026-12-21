import { AppError, ForbiddenError, NotFoundError } from "@/platform/errors/app.errors";

/** Clinic and practice actions need a dentist with a VERIFIED licence (403). */
export class ProfessionalNotVerifiedError extends AppError {
  constructor() {
    super("PROFESSIONAL_NOT_VERIFIED", "Only dentists with a verified licence can use practices and chairs.", 403);
  }
}

/** Only the clinic's owner may change it or decide requests. */
export class NotClinicOwnerError extends ForbiddenError {
  constructor() {
    super("Only the clinic owner can do this.");
  }
}

/** Staff may not review the premises of their own clinic. */
export class CannotReviewOwnPremisesError extends ForbiddenError {
  constructor() {
    super("You cannot review the address of your own clinic.");
  }
}

/** Only a PENDING location is reviewed (409). */
export class LocationNotPendingError extends AppError {
  constructor(state: string) {
    super("LOCATION_NOT_PENDING", `This address is already ${state.toLowerCase()}.`, 409);
  }
}

/** A premises rejection must tell the owner what to fix (400). */
export class PremisesRejectionReasonRequiredError extends AppError {
  constructor() {
    super("REJECTION_REASON_REQUIRED", "A reason is required when rejecting an address.", 400);
  }
}

/** Only an open (PENDING or APPROVED) practice link can change (409). */
export class PracticeLinkNotPendingError extends AppError {
  constructor(state: string) {
    super("PRACTICE_REQUEST_CLOSED", `This practice request is already ${state.toLowerCase()}.`, 409);
  }
}

/** Requests go only to approved premises that the dentist does not own (409). */
export class LocationNotOpenForRequestsError extends AppError {
  constructor() {
    super("LOCATION_NOT_AVAILABLE", "This practice cannot receive requests.", 409);
  }
}

export class OrganizationNotFoundError extends NotFoundError {
  constructor() {
    super("Clinic");
  }
}

export class LocationNotFoundError extends NotFoundError {
  constructor() {
    super("Practice address");
  }
}

export class PracticeLinkNotFoundError extends NotFoundError {
  constructor() {
    super("Practice request");
  }
}

/**
 * Things that stop an address from being deactivated or deleted (409 LOCATION_IN_USE, details.blockers):
 * APPOINTMENTS and CHAIR_RENTALS (checked by the modules that own them, once they exist),
 * and for deletion also CHAIRS and ASSOCIATES.
 */
export type LocationBlocker = "APPOINTMENTS" | "CHAIR_RENTALS" | "CHAIRS" | "ASSOCIATES";

export class LocationInUseError extends AppError {
  constructor(blockers: LocationBlocker[], locationId: string) {
    super("LOCATION_IN_USE", "This address still has appointments, rentals, chairs or associates.", 409, { blockers, locationId });
  }
}

/** A clinic keeps at least one address; delete the clinic instead (409). */
export class LastLocationError extends AppError {
  constructor() {
    super("LAST_LOCATION", "This is the clinic's only address; delete the clinic instead.", 409);
  }
}
