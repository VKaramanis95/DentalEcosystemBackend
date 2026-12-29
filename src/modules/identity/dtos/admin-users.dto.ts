import { z } from "zod";
import { paginationQuery } from "@/platform/validation/pagination";
import { latinName } from "@/platform/text/latin";
import {
  ACCOUNT_TYPES,
  PLATFORM_ROLES,
  USER_STATUSES,
  VERIFICATION_STATUSES,
  type User,
} from "../models/user.model";

/** What the admin user endpoints receive and return (/api/v1/users/...). */

/** Path parameter `id` (user ids are UUIDs). */
export const UserIdParams = z.object({ id: z.uuid() });

/** Path parameters for DELETE /api/v1/users/{id}/staff-roles/{role}. */
export const StaffRoleParams = z.object({ id: z.uuid(), role: z.enum(PLATFORM_ROLES) });

/** GET /api/v1/users?page=1&limit=20 */
/** GET /api/v1/users?q=&accountType=&status= – q: part of the name or email (2+ characters). */
export const ListUsersQuery = paginationQuery(["createdAt"]).extend({
  q: z.string().trim().min(2).max(100).optional(),
  accountType: z.enum(ACCOUNT_TYPES).optional(),
  status: z.enum(USER_STATUSES).optional(),
});

/** PATCH /api/v1/users/{id}/status */
export const UpdateStatusRequest = z.object({ status: z.enum(USER_STATUSES) });

/** PATCH /api/v1/users/{id}/verification */
export const UpdateVerificationRequest = z.object({ verificationStatus: z.enum(VERIFICATION_STATUSES) });

/** POST /api/v1/users/{id}/staff-roles */
export const StaffRoleRequest = z.object({ role: z.enum(PLATFORM_ROLES) });

/** A user as staff see it. Never includes password hashes, tokens or sessions. */
export const AdminUserResponse = z.object({
  id: z.string(),
  name: z.string(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  /** The name as the English website shows it (chosen by the user, or made from `name`). */
  nameLatin: z.string(),
  email: z.email(),
  emailVerified: z.boolean(),
  accountType: z.enum(ACCOUNT_TYPES).nullable(),
  verificationStatus: z.enum(VERIFICATION_STATUSES),
  status: z.enum(USER_STATUSES),
  closureRequestedAt: z.iso.datetime().nullable(),
  closedAt: z.iso.datetime().nullable(),
  lastLoginAt: z.iso.datetime().nullable(),
  staffRoles: z.array(z.object({ role: z.enum(PLATFORM_ROLES), grantedAt: z.iso.datetime() })),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type AdminUserResponse = z.infer<typeof AdminUserResponse>;

const iso = (value: Date | null): string | null => (value ? value.toISOString() : null);

export function toAdminUserResponse(user: User): AdminUserResponse {
  return {
    id: user.id,
    name: user.name,
    firstName: user.firstName,
    lastName: user.lastName,
    nameLatin: latinName(user.name, user.nameLatin),
    email: user.email,
    emailVerified: user.emailVerified,
    accountType: user.accountType,
    verificationStatus: user.verificationStatus,
    status: user.status,
    closureRequestedAt: iso(user.closureRequestedAt),
    closedAt: iso(user.closedAt),
    lastLoginAt: iso(user.lastLoginAt),
    staffRoles: user.staffRoleGrants.map((grant) => ({ role: grant.role, grantedAt: grant.grantedAt.toISOString() })),
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}
