import { AppError } from "@/platform/errors/app.errors";

/** The dentist profile exists only for dentist accounts (403). */
export class DentistProfileNotAvailableError extends AppError {
  constructor() {
    super("PROFILE_NOT_AVAILABLE", "This profile is only available to dentist accounts.", 403);
  }
}
