import { ForbiddenError } from "@/platform/errors/app.errors";
import { CannotChangeOwnStatusError, CannotRemoveOwnSuperAdminError } from "../errors/users.errors";
import type { PlatformRole, User } from "../models/user.model";
import type { Permission } from "./permissions";

/**
 * Who may do what to which user. Called by services, after the controller has checked the endpoint permission.
 * The actor is the signed-in staff member; the target is the user being changed.
 */

export function assertHasPermission(actor: Pick<User, "hasPermission">, permission: Permission): void {
  if (!actor.hasPermission(permission)) {
    throw new ForbiddenError("You do not have permission for this action.");
  }
}

/** Admins cannot change their own status, and only staff managers may change a staff account. */
export function assertCanChangeStatus(actor: User, target: User): void {
  if (actor.id === target.id) {
    throw new CannotChangeOwnStatusError();
  }
  if (target.isStaff() && !actor.hasPermission("staff.manage")) {
    throw new ForbiddenError("Only a super admin can change a staff account.");
  }
}

/** A super admin cannot remove their own SUPER_ADMIN role (prevents locking everyone out). */
export function assertCanRevokeRole(actor: User, targetUserId: string, role: PlatformRole): void {
  if (actor.id === targetUserId && role === "SUPER_ADMIN") {
    throw new CannotRemoveOwnSuperAdminError();
  }
}
