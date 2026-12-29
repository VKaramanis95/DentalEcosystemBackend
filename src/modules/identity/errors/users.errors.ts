import { AppError, BusinessRuleError, ConflictError, NotFoundError, ValidationError } from "@/platform/errors/app.errors";

/** Shown only after a correct password, so it does not reveal which emails exist. */
function signInBlockedMessage(status: string): string {
  switch (status) {
    case "SUSPENDED":
      return "Account is suspended.";
    case "CLOSURE_PENDING":
      return "Account closure is in progress.";
    case "CLOSED":
    case "ANONYMIZED":
      return "Account is closed.";
    default:
      return "Account is not active.";
  }
}

/** One error code per blocked status, so clients can show the right message without matching text. */
function signInBlockedCode(status: string): string {
  switch (status) {
    case "SUSPENDED":
      return "ACCOUNT_SUSPENDED";
    case "CLOSURE_PENDING":
      return "ACCOUNT_CLOSURE_PENDING";
    case "CLOSED":
    case "ANONYMIZED":
      return "ACCOUNT_CLOSED";
    default:
      return "ACCOUNT_NOT_ACTIVE";
  }
}

/** The user exists but may not sign in or keep a session (403). */
export class UserCannotSignInError extends AppError {
  constructor(public readonly userStatus: string) {
    super(signInBlockedCode(userStatus), signInBlockedMessage(userStatus), 403);
  }
}

/** PENDING / RESTRICTED users reaching an endpoint that needs a fully active account (403). */
export class LimitedAccessError extends AppError {
  constructor(userStatus: string) {
    super(
      userStatus === "PENDING" ? "EMAIL_NOT_CONFIRMED" : "ACCOUNT_RESTRICTED",
      userStatus === "PENDING"
        ? "Please confirm your email address to use this feature."
        : "Your account has limited access.",
      403,
    );
  }
}

export class UserNotFoundError extends NotFoundError {
  constructor() {
    super("User");
  }
}

export class InvalidUserStatusTransitionError extends BusinessRuleError {
  constructor(from: string, to: string) {
    super("INVALID_STATUS_TRANSITION", `Cannot change status from ${from} to ${to}.`, { from, to });
  }
}

export class UserStatusUnchangedError extends ValidationError {
  constructor(status: string) {
    super(`Account is already ${status}.`);
  }
}

export class CannotChangeOwnStatusError extends ValidationError {
  constructor() {
    super("You cannot change your own status.");
  }
}

export class CannotChangeVerificationError extends ValidationError {
  constructor() {
    super("Licence verification applies only to dentists and dental technicians.");
  }
}

/** First or last name missing or too long at sign-up (400). */
export class InvalidNameError extends AppError {
  constructor(details?: Array<{ path: string; message: string }>) {
    super("INVALID_NAME", "First name and last name are required (up to 80 characters each).", 400, details);
  }
}

export class InvalidAccountTypeError extends BusinessRuleError {
  constructor() {
    super("INVALID_ACCOUNT_TYPE", "The account type is not valid.");
  }
}

export class StaffRoleAlreadyAssignedError extends ConflictError {
  constructor() {
    super("User already has this role.");
  }
}

export class StaffRoleNotFoundError extends NotFoundError {
  constructor() {
    super("Active role");
  }
}

export class CannotRemoveOwnSuperAdminError extends ValidationError {
  constructor() {
    super("You cannot remove your own super admin role.");
  }
}

/** The password given to confirm closing the account is wrong (400). */
export class WrongPasswordError extends AppError {
  constructor() {
    super("WRONG_PASSWORD", "The password is not correct.", 400);
  }
}
