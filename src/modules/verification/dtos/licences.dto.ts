import { z } from "zod";
import { paginationQuery } from "@/platform/validation/pagination";
import {
  LICENCE_STATUSES,
  MAX_COUNTRY_LENGTH,
  MAX_ISSUING_BODY_LENGTH,
  MAX_REGISTRATION_NUMBER_LENGTH,
  MAX_REJECTION_REASON_LENGTH,
  type Licence,
} from "../models/licence.model";
import { ACCOUNT_TYPES } from "@/modules/identity";
import type { LicenceForReview } from "../repositories/licences.repository";

/** What the licence endpoints receive and return. */

const text = (min: number, max: number) => z.string().trim().min(min).max(max);

/** PUT /api/v1/users/me/licence */
export const LicenceDetailsRequest = z.object({
  registrationNumber: text(1, MAX_REGISTRATION_NUMBER_LENGTH),
  issuingBody: text(2, MAX_ISSUING_BODY_LENGTH),
  /** ISO code such as "GR", or the country name. */
  country: text(2, MAX_COUNTRY_LENGTH),
});

/** GET /api/v1/licences?status=PENDING&page=1&limit=20 (status left out: every status). */
export const ListLicencesQuery = paginationQuery(["submittedAt"]).extend({
  status: z.enum(LICENCE_STATUSES).optional(),
});

/** Path parameter `id` (licence ids are UUIDs). */
export const LicenceIdParams = z.object({ id: z.uuid() });

/** PATCH /api/v1/licences/{id} – a rejection needs a reason the professional can act on. */
export const ReviewLicenceRequest = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("VERIFIED") }),
  z.object({ decision: z.literal("REJECTED"), reason: text(3, MAX_REJECTION_REASON_LENGTH) }),
]);

/** A licence as its owner sees it. The reviewer's identity is not shown to the professional. */
export const LicenceResponse = z.object({
  id: z.string(),
  registrationNumber: z.string(),
  issuingBody: z.string(),
  country: z.string(),
  status: z.enum(LICENCE_STATUSES),
  submittedAt: z.iso.datetime(),
  reviewedAt: z.iso.datetime().nullable(),
  rejectionReason: z.string().nullable(),
});
export type LicenceResponse = z.infer<typeof LicenceResponse>;

/** GET /api/v1/users/me/licence */
export const MyLicenceResponse = z.object({
  required: z.boolean(),
  licence: LicenceResponse.nullable(),
});
export type MyLicenceResponse = z.infer<typeof MyLicenceResponse>;

/** A licence in the review queue, with the account it belongs to. */
export const AdminLicenceResponse = LicenceResponse.extend({
  reviewedById: z.string().nullable(),
  owner: z.object({
    id: z.string(),
    firstName: z.string().nullable(),
    lastName: z.string().nullable(),
    name: z.string(),
    email: z.email(),
    accountType: z.enum(ACCOUNT_TYPES).nullable(),
  }),
});
export type AdminLicenceResponse = z.infer<typeof AdminLicenceResponse>;

const iso = (value: Date | null): string | null => (value ? value.toISOString() : null);

export function toLicenceResponse(licence: Licence): LicenceResponse {
  return {
    id: licence.id,
    registrationNumber: licence.registrationNumber,
    issuingBody: licence.issuingBody,
    country: licence.country,
    status: licence.status,
    submittedAt: licence.submittedAt.toISOString(),
    reviewedAt: iso(licence.reviewedAt),
    rejectionReason: licence.rejectionReason,
  };
}

export function toMyLicenceResponse(result: { required: boolean; licence: Licence | null }): MyLicenceResponse {
  return { required: result.required, licence: result.licence ? toLicenceResponse(result.licence) : null };
}

export function toAdminLicenceResponse({ licence, owner }: LicenceForReview): AdminLicenceResponse {
  return { ...toLicenceResponse(licence), reviewedById: licence.reviewedById, owner: { ...owner } };
}
