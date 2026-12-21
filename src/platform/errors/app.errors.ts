/**
 * Base error classes. Services, models and policies throw these;
 * `http.ts` turns them into the standard error response.
 */
export type ErrorDetails = Record<string, unknown> | ReadonlyArray<unknown>;

export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
    public readonly details?: ErrorDetails,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** Input is well-formed but breaks a validation rule. */
export class ValidationError extends AppError {
  constructor(message = "The request is invalid.", details?: ErrorDetails) {
    super("VALIDATION_ERROR", message, 400, details);
  }
}

/** A business rule was broken (e.g. a user who is not active tries to log in). */
export class BusinessRuleError extends AppError {
  constructor(code: string, message: string, details?: ErrorDetails) {
    super(code, message, 422, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Authentication is required.") {
    super("UNAUTHORIZED", message, 401);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "You do not have permission to perform this action.") {
    super("FORBIDDEN", message, 403);
  }
}

export class NotFoundError extends AppError {
  constructor(resource = "Resource") {
    super("NOT_FOUND", `${resource} was not found.`, 404);
  }
}

export class ConflictError extends AppError {
  constructor(message = "The request conflicts with the current state.", details?: ErrorDetails) {
    super("CONFLICT", message, 409, details);
  }
}

export class MethodNotAllowedError extends AppError {
  constructor(public readonly allowed: readonly string[]) {
    super("METHOD_NOT_ALLOWED", "This HTTP method is not allowed on this endpoint.", 405);
  }
}

export class TooManyRequestsError extends AppError {
  constructor(public readonly retryAfterSeconds?: number) {
    super("TOO_MANY_REQUESTS", "Too many requests. Please try again later.", 429);
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = "The service is temporarily unavailable.") {
    super("SERVICE_UNAVAILABLE", message, 503);
  }
}
