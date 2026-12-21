import { AppError, NotFoundError } from "@/platform/errors/app.errors";

export class ChairNotFoundError extends NotFoundError {
  constructor() {
    super("Chair");
  }
}

/** The chair name must be unique at its address (409). */
export class ChairCodeTakenError extends AppError {
  constructor() {
    super("CHAIR_CODE_TAKEN", "Another chair at this address already has this name.", 409);
  }
}

/** The listing is not in a state that allows this step (409). */
export class ChairListingStateError extends AppError {
  constructor(state: string, action: string) {
    super("CHAIR_LISTING_STATE", `A ${state.toLowerCase().replace("_", " ")} listing cannot be ${action}.`, 409);
  }
}

/** What a listing still needs before it can go to review (409). */
export class ChairNotReadyError extends AppError {
  constructor(missing: string[]) {
    super("CHAIR_NOT_READY", "The listing is not ready to be published.", 409, { missing });
  }
}

/** A chair rejection must tell the owner what to fix (400). */
export class ChairRejectionReasonRequiredError extends AppError {
  constructor() {
    super("REJECTION_REASON_REQUIRED", "A reason is required when rejecting a chair listing.", 400);
  }
}

/** A listing text contains a phone number, email, link or messenger name; contact stays in the platform. */
export class ChairContactDetailsError extends AppError {
  constructor(fields: string[]) {
    super("CHAIR_CONTACT_DETAILS", "Listing texts cannot contain phone numbers, emails, links or messenger names.", 400, { fields });
  }
}

/** The description is shorter than the minimum (also required when the chair is added). */
export class ChairDescriptionTooShortError extends AppError {
  constructor(minimum: number) {
    super("CHAIR_DESCRIPTION_TOO_SHORT", `The description needs at least ${minimum} characters.`, 400, { minimum });
  }
}

/** The address already has as many chairs as it declared. */
export class ChairLimitReachedError extends AppError {
  constructor(limit: number) {
    super("CHAIR_LIMIT_REACHED", `This address has ${limit} chair(s); raise the number of chairs at the address first.`, 409, { limit });
  }
}

/** Staff deactivated the listing; only staff can reactivate it. */
export class ChairDeactivatedError extends AppError {
  constructor() {
    super("CHAIR_DEACTIVATED", "This chair was deactivated by the platform; only an administrator can reactivate it.", 409);
  }
}
