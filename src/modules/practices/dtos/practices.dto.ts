import type { PersonSummary } from "../contracts";
import { z } from "zod";
import { optionalLatinName } from "@/platform/validation/latin";
import { hasGreek } from "@/platform/text/latin";
import { paginationQuery } from "@/platform/validation/pagination";
import { MAX_PHONE_LENGTH, isValidPhone } from "@/platform/validation/phone";
import {
  MAX_ADDRESS_LINE_LENGTH,
  MAX_CHAIR_COUNT,
  MIN_CHAIR_COUNT,
  MAX_LEGAL_NAME_LENGTH,
  MAX_LOCATION_LABEL_LENGTH,
  MAX_MUNICIPALITY_LENGTH,
  MAX_ORGANIZATION_NAME_LENGTH,
  MAX_PREMISES_REASON_LENGTH,
  PIN_SOURCES,
  PRACTICE_APPROVAL_STATES,
  PRACTICE_SOURCES,
  PREMISES_REVIEW_STATES,
  isValidGreekPostalCode,
  type Location,
  type PracticeLink,
} from "../models/practice.model";
import type {
  LocationReviewItem,
  LocationWithOrganization,
  MyPractice,
  OrganizationRecord,
} from "../repositories/practices.repository";

/** What the clinic and practice endpoints receive and return. */

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullish();

/** An address in Greece. */
export const LocationRequest = z.object({
  label: optionalText(MAX_LOCATION_LABEL_LENGTH),
  addressLine1: text(3, MAX_ADDRESS_LINE_LENGTH),
  addressLine2: optionalText(MAX_ADDRESS_LINE_LENGTH),
  postalCode: z.string().trim().refine(isValidGreekPostalCode, { message: "Enter a five-digit postal code." }),
  /** In Greek letters (29 Dec 2026): the Greek website shows it as written, the English one in Latin characters. */
  municipality: text(2, MAX_MUNICIPALITY_LENGTH).refine(hasGreek, { message: "Write the area in Greek letters, e.g. Χαϊδάρι." }),
  phone: z
    .string()
    .trim()
    .max(MAX_PHONE_LENGTH)
    .refine((value) => value === "" || isValidPhone(value), { message: "Enter a phone number with 7 to 15 digits." })
    .nullish(),
  /** How many chairs (treatment stations) the address has; the owner lists at most this many. */
  chairCount: z.number().int().min(MIN_CHAIR_COUNT).max(MAX_CHAIR_COUNT),
  /** The map point the owner checked in the form (inside Greece); leave out to find it from the address after saving. */
  pin: z
    .object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), source: z.enum(PIN_SOURCES) })
    .nullish(),
});
export type LocationRequest = z.infer<typeof LocationRequest>;

/** POST /api/v1/locations/locate – find a typed address on the map before saving it. */
export const LocateAddressRequest = z.object({
  addressLine1: text(3, MAX_ADDRESS_LINE_LENGTH),
  postalCode: z.string().trim().refine(isValidGreekPostalCode, { message: "Enter a five-digit postal code." }),
  municipality: text(2, MAX_MUNICIPALITY_LENGTH),
});

export const MapPointResponse = z.object({ latitude: z.number(), longitude: z.number() });
/** The point, and the area's Greek name as the map knows it (null when unknown), to suggest it in the form. */
export const LocatedAddressResponse = MapPointResponse.extend({ municipality: z.string().nullable() });

export const ClinicNamesRequest = z.object({
  publicName: text(2, MAX_ORGANIZATION_NAME_LENGTH),
  legalName: optionalText(MAX_LEGAL_NAME_LENGTH),
  /** The name in Latin characters for the English website (29 Dec 2026); left out = unchanged, empty = made from publicName. */
  publicNameLatin: optionalLatinName(MAX_ORGANIZATION_NAME_LENGTH),
});

/** POST /api/v1/clinics */
export const CreateClinicRequest = ClinicNamesRequest.extend({ location: LocationRequest });



/** PUT /api/v1/locations/{id}/pin – the owner places the map point (inside Greece). */
export const SetPinRequest = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

/** GET /api/v1/locations/reviews?state=&page=&limit= */
export const LocationReviewsQuery = paginationQuery(["submittedAt"]).extend({ state: z.enum(PREMISES_REVIEW_STATES).optional() });

/** PATCH /api/v1/locations/{id}/review */
export const ReviewLocationRequest = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("APPROVED") }),
  z.object({ decision: z.literal("REJECTED"), reason: text(3, MAX_PREMISES_REASON_LENGTH) }),
]);

// ── Responses ─────────────────────────────────────────────────────────────

const iso = (value: Date | null): string | null => (value ? value.toISOString() : null);

export const LocationResponse = z.object({
  id: z.string(),
  organizationId: z.string(),
  label: z.string().nullable(),
  addressLine1: z.string(),
  addressLine2: z.string().nullable(),
  postalCode: z.string(),
  municipality: z.string(),
  countryCode: z.string(),
  phone: z.string().nullable(),
  chairCount: z.number().int(),
  /** Map point for "Find a dentist"; null until found from the address or placed by the owner. */
  pin: z.object({ latitude: z.number(), longitude: z.number(), source: z.enum(PIN_SOURCES) }).nullable(),
  /** False when the owner took the address off public view. */
  active: z.boolean(),
  deactivatedAt: z.iso.datetime().nullable(),
  reviewState: z.enum(PREMISES_REVIEW_STATES),
  submittedAt: z.iso.datetime(),
  reviewedAt: z.iso.datetime().nullable(),
  rejectionReason: z.string().nullable(),
});
export type LocationResponse = z.infer<typeof LocationResponse>;

export const ClinicResponse = z.object({
  id: z.string(),
  publicName: z.string(),
  /** The Latin name the owner chose, or null (the English website makes it from publicName). */
  publicNameLatin: z.string().nullable(),
  legalName: z.string().nullable(),
});

export const CreateClinicResponse = z.object({ clinic: ClinicResponse, location: LocationResponse });

export const PracticeLinkResponse = z.object({
  id: z.string(),
  locationId: z.string(),
  source: z.enum(PRACTICE_SOURCES),
  approvalState: z.enum(PRACTICE_APPROVAL_STATES),
  requestedAt: z.iso.datetime(),
  decidedAt: z.iso.datetime().nullable(),
});

/** GET /api/v1/practices/mine – one practice of the signed-in dentist. */
export const MyPracticeResponse = PracticeLinkResponse.extend({
  isOwner: z.boolean(),
  clinic: ClinicResponse,
  location: LocationResponse,
});

const PersonResponse = z.object({ id: z.string(), firstName: z.string().nullable(), lastName: z.string().nullable(), name: z.string(), email: z.email() });

/** GET /api/v1/locations/reviews – an address waiting for (or past) the premises review. */
export const LocationReviewResponse = LocationResponse.extend({
  clinic: ClinicResponse,
  owners: z.array(PersonResponse),
});

export function toLocationResponse(location: import("../models/practice.model").LocationSummary): LocationResponse {
  return {
    id: location.id,
    organizationId: location.organizationId,
    label: location.label,
    addressLine1: location.addressLine1,
    addressLine2: location.addressLine2,
    postalCode: location.postalCode,
    municipality: location.municipality,
    countryCode: location.countryCode,
    phone: location.phone,
    chairCount: location.chairCount,
    pin:
      location.latitude !== null && location.longitude !== null && location.pinSource
        ? { latitude: location.latitude, longitude: location.longitude, source: location.pinSource }
        : null,
    active: location.active,
    deactivatedAt: iso(location.deactivatedAt),
    reviewState: location.reviewState,
    submittedAt: location.submittedAt.toISOString(),
    reviewedAt: iso(location.reviewedAt),
    rejectionReason: location.rejectionReason,
  };
}

export function toClinicResponse(organization: Pick<OrganizationRecord, "id" | "publicName" | "legalName"> & { publicNameLatin?: string | null }) {
  return { id: organization.id, publicName: organization.publicName, publicNameLatin: organization.publicNameLatin ?? null, legalName: organization.legalName };
}

export function toPracticeLinkResponse(link: PracticeLink): z.infer<typeof PracticeLinkResponse> {
  return {
    id: link.id,
    locationId: link.locationId,
    source: link.source,
    approvalState: link.approvalState,
    requestedAt: link.requestedAt.toISOString(),
    decidedAt: iso(link.decidedAt),
  };
}

/** Associates do not see the clinic's legal name. */
export function toMyPracticeResponse({ link, location, organization, isOwner }: MyPractice): z.infer<typeof MyPracticeResponse> {
  return {
    ...toPracticeLinkResponse(link),
    isOwner,
    clinic: { ...toClinicResponse(organization), legalName: isOwner ? organization.legalName : null },
    location: toLocationResponse(location),
  };
}

const toPerson = (person: PersonSummary) => ({ ...person });

export function toLocationReviewResponse({ location, organization, owners }: LocationReviewItem): z.infer<typeof LocationReviewResponse> {
  return { ...toLocationResponse(location), clinic: toClinicResponse(organization), owners: owners.map(toPerson) };
}
