import { z } from "zod";
import { PERMISSIONS } from "@/policies/permissions";
import {
  ACCOUNT_TYPES,
  PLATFORM_ROLES,
  USER_STATUSES,
  VERIFICATION_STATUSES,
  type User,
} from "@/models/user.model";

/**
 * What comes in and what goes out of the user's own endpoints.
 * Never return the model or a Prisma record directly – always map through a response DTO.
 */

/** Account types a visitor may choose at sign-up (POST /api/auth/sign-up/email, field `accountType`). */
export const AccountTypeInput = z.enum(ACCOUNT_TYPES);

/**
 * GET /api/v1/users/me – who is signed in, their account type, verification and permissions.
 * The website, admin panel and Flutter app use it to decide which dashboard and menus to show.
 */
export const MeResponse = z.object({
  id: z.string(),
  name: z.string(),
  email: z.email(),
  emailVerified: z.boolean(),
  image: z.string().nullable(),
  accountType: z.enum(ACCOUNT_TYPES).nullable(),
  status: z.enum(USER_STATUSES),
  limitedAccess: z.boolean(),
  verificationStatus: z.enum(VERIFICATION_STATUSES),
  professionallyVerified: z.boolean(),
  staffRoles: z.array(z.enum(PLATFORM_ROLES)),
  permissions: z.array(z.enum(PERMISSIONS)),
  lastLoginAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type MeResponse = z.infer<typeof MeResponse>;

export function toMeResponse(user: User): MeResponse {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    image: user.image,
    accountType: user.accountType,
    status: user.status,
    limitedAccess: user.hasLimitedAccess(),
    verificationStatus: user.verificationStatus,
    professionallyVerified: user.isProfessionallyVerified(),
    staffRoles: user.staffRoles,
    permissions: user.permissions(),
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
  };
}
