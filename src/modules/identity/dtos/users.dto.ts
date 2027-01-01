import { z } from "zod";
import { optionalLatinName } from "@/platform/validation/latin";
import { LOCALES } from "@/platform/i18n/locale";
import { latinName } from "@/platform/text/latin";
import { PERMISSIONS } from "../policies/permissions";
import {
  ACCOUNT_TYPES,
  MAX_NAME_LENGTH,
  PLATFORM_ROLES,
  USER_STATUSES,
  VERIFICATION_STATUSES,
  type User,
} from "../models/user.model";

/**
 * What comes in and what goes out of the user's own endpoints.
 * Never return the model or a Prisma record directly – always map through a response DTO.
 */

/** Account types a visitor may choose at sign-up (POST /api/auth/sign-up/email, field `accountType`). */
export const AccountTypeInput = z.enum(ACCOUNT_TYPES);

/** One name part: trimmed, inner spaces collapsed, 1–80 characters. */
const NamePart = z
  .string()
  .transform((value) => value.trim().replace(/\s+/g, " "))
  .pipe(z.string().min(1).max(MAX_NAME_LENGTH));

/** First and last name at sign-up (POST /api/auth/sign-up/email, fields `firstName`, `lastName`). */
export const SignUpNamesInput = z.object({ firstName: NamePart, lastName: NamePart });

/** POST /api/v1/users/me/closure { password } – the user closes their own account. */
export const CloseMyAccountRequest = z.object({ password: z.string().min(1).max(256) });

/**
 * PATCH /api/v1/users/me/name { firstName, lastName, nameLatin? } – patients correct their name (dentists' names are verified
 * with the licence). `nameLatin`: the name in Latin characters for the English website; left out = unchanged,
 * empty or null = made from the Greek name automatically (ELOT 743).
 */
export const UpdateMyNameRequest = z.object({ firstName: NamePart, lastName: NamePart, nameLatin: optionalLatinName(MAX_NAME_LENGTH * 2 + 1) });

/**
 * GET /api/v1/users/me – who is signed in, their account type, verification and permissions.
 * The website, admin panel and Flutter app use it to decide which dashboard and menus to show.
 */
export const MeResponse = z.object({
  id: z.string(),
  name: z.string(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  /** The name in Latin characters the user chose, or null (then `nameLatinShown` is made from `name`). */
  nameLatin: z.string().nullable(),
  /** The name as the English website shows it. */
  nameLatinShown: z.string(),
  /** The language the user reads the platform in; emails are written in it. */
  locale: z.enum(LOCALES),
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
    firstName: user.firstName,
    lastName: user.lastName,
    nameLatin: user.nameLatin,
    nameLatinShown: latinName(user.name, user.nameLatin),
    locale: user.locale,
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

/** PUT /api/v1/users/me/locale { locale } – the language the user reads the platform in (emails follow it). */
export const UpdateMyLocaleRequest = z.object({ locale: z.enum(LOCALES) });
