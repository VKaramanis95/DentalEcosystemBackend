import { AppError, ForbiddenError } from "@/platform/errors/app.errors";

/** The username breaks a rule; `details.reason` says which (see USERNAME_PROBLEMS). */
export class UsernameInvalidError extends AppError {
  constructor(reason: string) {
    super("USERNAME_INVALID", "This username cannot be used.", 400, { reason });
  }
}

export class UsernameTakenError extends AppError {
  constructor() {
    super("USERNAME_TAKEN", "This username is already used by another account.", 409);
  }
}

export class UsernameNotPendingError extends AppError {
  constructor() {
    super("USERNAME_NOT_PENDING", "This username has already been reviewed or changed.", 409);
  }
}

export class UsernameNotAvailableError extends ForbiddenError {
  constructor() {
    super("Staff accounts do not use a public username.");
  }
}

export class UsernameRejectionReasonRequiredError extends AppError {
  constructor() {
    super("REJECTION_REASON_REQUIRED", "A reason is required when rejecting a username.", 400);
  }
}
