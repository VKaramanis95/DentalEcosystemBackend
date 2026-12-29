import { isValidPhone, MAX_PHONE_LENGTH } from "@/platform/validation/phone";
import { z } from "zod";
import { optionalLatinName } from "@/platform/validation/latin";
import { latinName } from "@/platform/text/latin";
import {
  DENTAL_SPECIALTIES,
  MAX_BIOGRAPHY_LENGTH,
  MAX_CITY_LENGTH,
  MAX_DISPLAY_NAME_LENGTH,
  PROFILE_LANGUAGES,
  type DentistProfile,
} from "../models/dentist-profile.model";
import type { MyDentistProfile } from "../services/dentist-profiles.service";

/** What the dentist profile endpoints receive and return. */

/** PUT /api/v1/users/me/dentist-profile – the whole profile every time. */
export const DentistProfileRequest = z.object({
  displayName: z.string().trim().min(2).max(MAX_DISPLAY_NAME_LENGTH),
  city: z.string().trim().min(2).max(MAX_CITY_LENGTH),
  specialty: z.enum(DENTAL_SPECIALTIES),
  /** Optional; empty or null removes it. */
  phone: z
    .string()
    .trim()
    .max(MAX_PHONE_LENGTH)
    .refine((value) => value === "" || isValidPhone(value), { message: "Enter a phone number with 7 to 15 digits." })
    .nullish(),
  languages: z.array(z.enum(PROFILE_LANGUAGES)).max(PROFILE_LANGUAGES.length).default([]),
  biography: z.string().max(MAX_BIOGRAPHY_LENGTH).default(""),
  /** The name in Latin characters for the English website (29 Dec 2026); empty or null = made from displayName (ELOT 743). */
  displayNameLatin: optionalLatinName(MAX_DISPLAY_NAME_LENGTH),
  /** Optional English biography; empty = the English website shows the Greek one. */
  biographyEn: z.string().max(MAX_BIOGRAPHY_LENGTH).default(""),
});
export type DentistProfileRequest = z.infer<typeof DentistProfileRequest>;

export const DentistProfileResponse = z.object({
  displayName: z.string(),
  city: z.string(),
  specialty: z.enum(DENTAL_SPECIALTIES),
  phone: z.string().nullable(),
  languages: z.array(z.enum(PROFILE_LANGUAGES)),
  biography: z.string(),
  /** The Latin name the dentist chose, or null. */
  displayNameLatin: z.string().nullable(),
  /** The name as the English website shows it (chosen, or made from displayName). */
  displayNameLatinShown: z.string(),
  biographyEn: z.string(),
  /** Has everything a patient needs to see (a biography as well as name, city and specialty). */
  complete: z.boolean(),
  updatedAt: z.iso.datetime(),
});
export type DentistProfileResponse = z.infer<typeof DentistProfileResponse>;

/** GET /api/v1/users/me/dentist-profile */
export const MyDentistProfileResponse = z.object({
  profile: DentistProfileResponse.nullable(),
  suggestedDisplayName: z.string(),
  professionallyVerified: z.boolean(),
});
export type MyDentistProfileResponse = z.infer<typeof MyDentistProfileResponse>;

export function toDentistProfileResponse(profile: DentistProfile): DentistProfileResponse {
  return {
    displayName: profile.displayName,
    city: profile.city,
    specialty: profile.specialty,
    phone: profile.phone,
    languages: profile.languages,
    biography: profile.biography,
    displayNameLatin: profile.displayNameLatin,
    displayNameLatinShown: latinName(profile.displayName, profile.displayNameLatin),
    biographyEn: profile.biographyEn,
    complete: profile.isComplete(),
    updatedAt: profile.updatedAt.toISOString(),
  };
}

export function toMyDentistProfileResponse(result: MyDentistProfile): MyDentistProfileResponse {
  return {
    profile: result.profile ? toDentistProfileResponse(result.profile) : null,
    suggestedDisplayName: result.suggestedDisplayName,
    professionallyVerified: result.professionallyVerified,
  };
}
