import { ForbiddenError } from "@/platform/errors/app.errors";
import type { AccountType, User } from "../models/user.model";
import type { Permission } from "../policies/permissions";

/** Endpoint gate for staff endpoints: the caller must hold every listed permission (403 otherwise). */
export function requirePermission(user: User, ...permissions: Permission[]): void {
  if (!permissions.every((permission) => user.hasPermission(permission))) {
    throw new ForbiddenError("You do not have permission for this action.");
  }
}

/** Endpoint gate for account-type endpoints, e.g. dentist-only features (403 otherwise). */
export function requireAccountType(user: User, ...accountTypes: AccountType[]): void {
  if (user.accountType === null || !accountTypes.includes(user.accountType)) {
    throw new ForbiddenError("This action is not available for your account type.");
  }
}
