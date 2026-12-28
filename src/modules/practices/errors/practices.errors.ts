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

/**
 * Things that stop an address from being deactivated or deleted (409 LOCATION_IN_USE, details.blockers):
 * APPOINTMENTS and CHAIR_RENTALS (checked by the modules that own them, once they exist), and for deletion also CHAIRS.
 */
/** APPOINTMENT_HISTORY: past visits are kept, so an address with any is hidden instead of deleted. */
export type LocationBlocker = "APPOINTMENTS" | "APPOINTMENT_HISTORY" | "CHAIR_RENTALS" | "CHAIRS";

export class LocationInUseError extends AppError {
  constructor(blockers: LocationBlocker[], locationId: string) {
    super("LOCATION_IN_USE", "This address still has appointments, rentals or chairs.", 409, { blockers, locationId });
  }
}

/** A clinic keeps at least one address; delete the clinic instead (409). */
export class LastLocationError extends AppError {
  constructor() {
    super("LAST_LOCATION", "This is the clinic's only address; delete the clinic instead.", 409);
  }
}

/** A map point must be inside Greece (400 LOCATION_PIN_INVALID). */
export class LocationPinInvalidError extends AppError {
  constructor() {
    super("LOCATION_PIN_INVALID", "The map point must be inside Greece.", 400);
  }
}

/** The address could not be found on the map; the owner places the point by hand (422 LOCATION_NOT_FOUND_ON_MAP). */
export class LocationNotFoundOnMapError extends AppError {
  constructor() {
    super("LOCATION_NOT_FOUND_ON_MAP", "The address was not found on the map. Place the point by hand.", 422);
  }
}
