import { AppError, ForbiddenError, NotFoundError } from "@/platform/errors/app.errors";

/** Only dentists and dental technicians have a licence to submit (403). */
export class LicenceNotRequiredError extends AppError {
  constructor() {
    super("LICENCE_NOT_REQUIRED", "Licence details apply only to dentists and dental technicians.", 403);
  }
}

/** A verified licence is final; changes go through support (409). */
export class LicenceAlreadyVerifiedError extends AppError {
  constructor() {
    super("LICENCE_ALREADY_VERIFIED", "Your licence is already verified. Contact support to change it.", 409);
  }
}

/** Only a PENDING licence can be corrected or reviewed (409). */
export class LicenceNotPendingError extends AppError {
  constructor(status: string) {
    super("LICENCE_NOT_PENDING", `This licence is already ${status.toLowerCase()}.`, 409);
  }
}

/** A rejection must tell the professional what to fix (400). */
export class RejectionReasonRequiredError extends AppError {
  constructor() {
    super("REJECTION_REASON_REQUIRED", "A reason is required when rejecting a licence.", 400);
  }
}

export class LicenceNotFoundError extends NotFoundError {
  constructor() {
    super("Licence");
  }
}

/** Staff may not review their own licence. */
export class CannotReviewOwnLicenceError extends ForbiddenError {
  constructor() {
    super("You cannot review your own licence.");
  }
}
