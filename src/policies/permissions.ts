import type { PlatformRole } from "@/models/user.model";

/**
 * Staff permissions and which staff role grants which permission (from the NestJS backend).
 * Changing this table changes what admins can do – it needs approval.
 */
export const PERMISSIONS = [
  "users.read",
  "users.manage",
  "staff.manage",
  "verification.review",
  "catalogue.manage",
  "support.manage",
  "finance.manage",
  "audit.read",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const OPERATIONAL: readonly Permission[] = [
  "users.read",
  "users.manage",
  "verification.review",
  "catalogue.manage",
  "support.manage",
];

export const ROLE_PERMISSIONS: Readonly<Record<PlatformRole, readonly Permission[]>> = {
  SUPER_ADMIN: PERMISSIONS, // everything
  ADMIN: OPERATIONAL,
  VERIFICATION_ADMIN: ["users.read", "verification.review"],
  CATALOGUE_ADMIN: ["catalogue.manage"],
  SUPPORT_ADMIN: ["users.read", "support.manage"],
};

export function permissionsFor(roles: readonly PlatformRole[]): Permission[] {
  return [...new Set(roles.flatMap((role) => ROLE_PERMISSIONS[role]))];
}
