import { WeekRequest, WeekResponse, toOpeningDays, toWeekResponse } from "@/modules/practices";
import { z } from "zod";
import { paginationQuery } from "@/platform/validation/pagination";
import {
  CHAIR_FACILITY_CODES,
  CHAIR_LISTING_STATES,
  CHAIR_RATE_UNITS,
  MAX_CHAIR_CODE_LENGTH,
  MAX_CHAIR_REASON_LENGTH,
  MAX_CONDITIONS_LENGTH,
  MAX_DESCRIPTION_LENGTH,
  MIN_DESCRIPTION_LENGTH,
  MAX_EXCLUSIONS_LENGTH,
  MAX_MINIMUM_UNITS,
  MAX_PRICE_MINOR,
  currentRates,
  type ChairRateVersion,
} from "../models/chair.model";
import type { LocationSummary } from "@/modules/practices";
import type { ChairReviewItem } from "../repositories/chairs.repository";
import type { OwnedChair } from "../services/chairs.service";
import { LocationResponse, toClinicResponse, toLocationResponse } from "@/modules/practices";
import type { ChairRecord, PublishedChair } from "../repositories/chairs.repository";

/** What the chair endpoints receive and return. Amounts are integer cents (EUR). */

const cents = z.number().int().min(0).max(MAX_PRICE_MINOR);

/**
 * One way to rent the chair: by the hour (inside the chair's hours), the day or the calendar month (worked in the
 * clinic's rental hours), with its price and minimum (e.g. at least 2 hours).
 */
export const ChairRateRequest = z.object({
  unit: z.enum(CHAIR_RATE_UNITS),
  priceMinor: cents.min(1),
  minimumUnits: z.number().int().min(1).max(MAX_MINIMUM_UNITS).default(1),
  taxIncluded: z.boolean().default(true),
});

/** At most one price per unit. */
const Rates = z
  .array(ChairRateRequest)
  .max(CHAIR_RATE_UNITS.length)
  .refine((rates) => new Set(rates.map((rate) => rate.unit)).size === rates.length, { message: "One price per unit." });

export const ChairFacilityRequest = z
  .object({
    code: z.enum(CHAIR_FACILITY_CODES),
    availability: z.enum(["INCLUDED", "EXTRA"]),
    extraPriceMinor: cents.nullish(),
  })
  .refine((facility) => facility.availability === "INCLUDED" || typeof facility.extraPriceMinor === "number", {
    message: "An extra needs a price.",
    path: ["extraPriceMinor"],
  })
  .transform((facility) => ({ ...facility, extraPriceMinor: facility.availability === "EXTRA" ? (facility.extraPriceMinor ?? null) : null }));

const ChairContentFields = {
  code: z.string().trim().min(1).max(MAX_CHAIR_CODE_LENGTH),
  /** Required from the start: at least MIN_DESCRIPTION_LENGTH characters. */
  description: z.string().trim().min(MIN_DESCRIPTION_LENGTH).max(MAX_DESCRIPTION_LENGTH),
  conditions: z.string().max(MAX_CONDITIONS_LENGTH).default(""),
  exclusions: z.string().max(MAX_EXCLUSIONS_LENGTH).default(""),
  facilities: z
    .array(ChairFacilityRequest)
    .max(CHAIR_FACILITY_CODES.length)
    .refine((facilities) => new Set(facilities.map((facility) => facility.code)).size === facilities.length, { message: "Each facility once." })
    .default([]),
  /** Renters may appear at this address with their rental days in "Find a dentist" (default true on create). */
  rentersInDirectory: z.boolean().optional(),
};

/** PATCH /api/v1/chairs/{id} */
export const UpdateChairRequest = z.object(ChairContentFields);

/** POST /api/v1/locations/{id}/chairs */
export const CreateChairRequest = z.object({ ...ChairContentFields, rates: Rates.default([]) });

/** PUT /api/v1/chairs/{id}/rates – the full set of current prices. */
export const SetChairRatesRequest = z.object({ rates: Rates });

/** PUT /api/v1/chairs/{id}/hours – when the chair can be rented: the whole week; days left out are not offered. */
export const SetChairHoursRequest = WeekRequest;
export const toChairHours = toOpeningDays;

/** GET /api/v1/chairs/reviews?state=&page=&limit= */
export const ChairReviewsQuery = paginationQuery(["submittedAt"]).extend({
  state: z.enum(CHAIR_LISTING_STATES).optional(),
  /** "true": only listings staff have not checked since their last change. */
  toCheck: z.enum(["true", "false"]).optional().transform((value) => value === "true"),
});

/** GET /api/v1/chair-listings?q=&facilities=SUCTION,PARKING&unit=DAY&maxPriceMinor=10000&priceUnit=DAY&sort=price&page=&limit= */
export const ChairSearchQuery = paginationQuery(["publishedAt"]).extend({
  q: z.string().trim().max(80).optional(),
  facilities: z
    .string()
    .optional()
    .transform((value) => (value ? value.split(",").map((code) => code.trim()).filter(Boolean) : []))
    .pipe(z.array(z.enum(CHAIR_FACILITY_CODES)).max(CHAIR_FACILITY_CODES.length)),
  unit: z.enum(CHAIR_RATE_UNITS).optional(),
  maxPriceMinor: z.coerce.number().int().min(1).max(MAX_PRICE_MINOR).optional(),
  priceUnit: z.enum(CHAIR_RATE_UNITS).optional(),
  sort: z.enum(["newest", "price"]).default("newest"),
});

/** PATCH /api/v1/chairs/{id}/review – APPROVED marks it checked; REJECTED takes it down with a reason. */
export const ReviewChairRequest = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("APPROVED") }),
  z.object({ decision: z.literal("REJECTED"), reason: z.string().trim().min(3).max(MAX_CHAIR_REASON_LENGTH) }),
]);

// ── Responses ─────────────────────────────────────────────────────────────

const iso = (value: Date | null): string | null => (value ? value.toISOString() : null);

export const ChairRateResponse = z.object({
  unit: z.enum(CHAIR_RATE_UNITS),
  priceMinor: z.number().int(),
  currency: z.literal("EUR"),
  minimumUnits: z.number().int(),
  taxIncluded: z.boolean(),
  effectiveFrom: z.iso.datetime(),
});

function toRateResponse(rate: ChairRateVersion): z.infer<typeof ChairRateResponse> {
  const { unit, priceMinor, currency, minimumUnits, taxIncluded, effectiveFrom } = rate;
  return { unit, priceMinor, currency, minimumUnits, taxIncluded, effectiveFrom: effectiveFrom.toISOString() };
}

export const ChairResponse = z.object({
  id: z.string(),
  locationId: z.string(),
  code: z.string(),
  state: z.enum(CHAIR_LISTING_STATES),
  /** PUBLISHED and its address APPROVED. */
  isPublic: z.boolean(),
  description: z.string(),
  conditions: z.string(),
  exclusions: z.string(),
  facilities: z.array(z.object({ code: z.enum(CHAIR_FACILITY_CODES), availability: z.enum(["INCLUDED", "EXTRA"]), extraPriceMinor: z.number().int().nullable() })),
  /** Current prices only. */
  rates: z.array(ChairRateResponse),
  /** When the chair can be rented: every rental falls inside these hours. */
  hours: WeekResponse,
  /** What is missing before it can be published: APPROVED_ADDRESS, PRICE, HOURS, DESCRIPTION, EXTRA_PRICE. */
  missingToPublish: z.array(z.string()),
  /** The owner pressed Publish while the address waits for review: it is published when staff approve the address. */
  publishWhenApproved: z.boolean(),
  /** Renters may appear at this address with their rental days in "Find a dentist". */
  rentersInDirectory: z.boolean(),
  /** Published but not yet checked by staff since the last change. */
  needsCheck: z.boolean(),
  submittedAt: z.iso.datetime().nullable(),
  reviewedAt: z.iso.datetime().nullable(),
  rejectionReason: z.string().nullable(),
  publishedAt: z.iso.datetime().nullable(),
});
export type ChairResponse = z.infer<typeof ChairResponse>;

export const ChairReviewResponse = ChairResponse.extend({
  location: LocationResponse,
  clinic: z.object({ id: z.string(), publicName: z.string(), legalName: z.string().nullable() }),
  owners: z.array(z.object({ id: z.string(), firstName: z.string().nullable(), lastName: z.string().nullable(), name: z.string(), email: z.email() })),
});

/** A published chair for other dentists: municipality and username only, no exact address or names. */
export const PublicChairResponse = z.object({
  id: z.string(),
  code: z.string(),
  description: z.string(),
  conditions: z.string(),
  exclusions: z.string(),
  facilities: ChairResponse.shape.facilities,
  rates: z.array(ChairRateResponse),
  area: z.object({ municipality: z.string() }),
  /** The owner's approved username; null is shown as anonymous. */
  host: z.object({
    username: z.string().nullable(),
    /** Visible ratings from renters: average stars (one decimal, null without any) and how many. */
    rating: z.object({ average: z.number().nullable(), count: z.number().int() }),
  }),
  /** When the chair can be rented: hourly renters pick hours inside them; days and months are worked in them. */
  hours: WeekResponse,
  /** True when the searcher owns this clinic (only on the detail read). */
  isMine: z.boolean(),
  publishedAt: z.iso.datetime().nullable(),
});

export function toPublicChairResponse({ chair, municipality, hostUsername, hostRating, ownedBySearcher }: PublishedChair): z.infer<typeof PublicChairResponse> {
  const { listing } = chair;
  return {
    id: chair.id,
    code: chair.code,
    description: listing.description,
    conditions: listing.conditions,
    exclusions: listing.exclusions,
    facilities: listing.facilities,
    rates: currentRates(chair.rateVersions).map(toRateResponse),
    area: { municipality },
    host: { username: hostUsername, rating: hostRating ?? { average: null, count: 0 } },
    hours: toWeekResponse(chair.hours),
    isMine: ownedBySearcher,
    publishedAt: listing.publishedAt?.toISOString() ?? null,
  };
}

export function toChairResponse(chair: ChairRecord, location: LocationSummary): ChairResponse {
  const rates = currentRates(chair.rateVersions);
  const { listing } = chair;
  return {
    id: chair.id,
    locationId: chair.locationId,
    code: chair.code,
    state: listing.state,
    isPublic: listing.state === "PUBLISHED" && location.reviewState === "APPROVED" && location.active,
    description: listing.description,
    conditions: listing.conditions,
    exclusions: listing.exclusions,
    facilities: listing.facilities,
    rates: rates.map(toRateResponse),
    hours: toWeekResponse(chair.hours),
    missingToPublish: listing.missingToPublish(location.reviewState === "APPROVED", rates, chair.hours),
    publishWhenApproved: listing.publishWhenApproved,
    rentersInDirectory: listing.rentersInDirectory,
    needsCheck: listing.needsCheck,
    submittedAt: iso(listing.submittedAt),
    reviewedAt: iso(listing.reviewedAt),
    rejectionReason: listing.rejectionReason,
    publishedAt: iso(listing.publishedAt),
  };
}

export const toOwnedChairResponse = ({ chair, location }: OwnedChair): ChairResponse => toChairResponse(chair, location);

export function toChairReviewResponse({ chair, location, organization, owners }: ChairReviewItem): z.infer<typeof ChairReviewResponse> {
  return { ...toChairResponse(chair, location), location: toLocationResponse(location), clinic: toClinicResponse(organization), owners: owners.map((owner) => ({ ...owner })) };
}
