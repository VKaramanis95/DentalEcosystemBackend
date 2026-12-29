import { z } from "zod";
import { latinName } from "@/platform/text/latin";
import { paginationQuery } from "@/platform/validation/pagination";
import { WeekResponse, toWeekResponse } from "@/modules/practices";
import { CHAIR_RATE_UNITS } from "../models/chair.model";
import { MAX_DECLINE_REASON, MAX_RENTAL_MESSAGE, MAX_RENTAL_MONTHS, RENTAL_SIDES, RENTAL_STATUSES, cancelDeadline } from "../models/rental.model";
import type { RentalParty } from "../repositories/rentals.repository";
import type { RentalDetails, RentalStanding, SideStanding } from "../services/rentals.service";
import { MAX_REVIEW_COMMENT, canReview, reviewDeadline, type RatingSummary } from "../models/review.model";

const isRealDate = (value: string) => {
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};
const LocalDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.").refine(isRealDate, "Not a real date.");
const LocalMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use YYYY-MM.");

/** The period in the address's local time: whole hours of one day, whole days, or whole calendar months. */
export const RentalPeriodRequest = z.discriminatedUnion("unit", [
  z.object({ unit: z.literal("HOUR"), date: LocalDate, startHour: z.number().int().min(0).max(23), endHour: z.number().int().min(1).max(24) }),
  z.object({ unit: z.literal("DAY"), startDate: LocalDate, endDate: LocalDate }),
  z.object({ unit: z.literal("CALENDAR_MONTH"), startMonth: LocalMonth, months: z.number().int().min(1).max(MAX_RENTAL_MONTHS) }),
]);

/** POST /api/v1/chair-listings/{id}/rentals */
export const CreateRentalRequest = z.object({
  period: RentalPeriodRequest,
  /** Optional note to the owner; no phone numbers, emails or links. */
  message: z.string().max(MAX_RENTAL_MESSAGE).default(""),
});

/** GET /api/v1/rentals/mine, /api/v1/rentals/incoming?status=PENDING,ACCEPTED&chairId=&page=&limit= */
export const RentalListQuery = paginationQuery(["startsAt"]).extend({
  status: z
    .string()
    .optional()
    .transform((value) => (value ? value.split(",").map((item) => item.trim()).filter(Boolean) : []))
    .pipe(z.array(z.enum(RENTAL_STATUSES)).max(RENTAL_STATUSES.length)),
  chairId: z.uuid().optional(),
});

/** POST /api/v1/rentals/{id}/review – after the rental ended, within 14 days */
export const RateRentalRequest = z.object({
  stars: z.number().int().min(1).max(5),
  comment: z.string().max(MAX_REVIEW_COMMENT).default(""),
});

/** POST /api/v1/rentals/{id}/cancel – at least 48 hours before the start */
export const CancelRentalRequest = z.object({
  reason: z.string().max(MAX_DECLINE_REASON).nullable().optional(),
});

/** POST /api/v1/rentals/{id}/decline */
export const DeclineRentalRequest = z.object({
  reason: z.string().max(MAX_DECLINE_REASON).nullable().optional(),
});

const Rating = z.object({
  /** Average stars of the visible ratings, one decimal; null without any. */
  average: z.number().nullable(),
  count: z.number().int(),
});

const Person = z.object({
  username: z.string().nullable(),
  /** Visible ratings: the renter's as a renter, the owner's as a host. */
  rating: Rating,
  /** Shown to the other side only after acceptance (always to yourself). */
  name: z.string().nullable(),
  email: z.string().nullable(),
});

export const RentalResponse = z.object({
  id: z.uuid(),
  /** Your side of this rental. */
  role: z.enum(["RENTER", "OWNER"]),
  status: z.enum(RENTAL_STATUSES),
  unit: z.enum(CHAIR_RATE_UNITS),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  /** Hours, days or months. */
  quantity: z.number().int(),
  /** Upcoming patient visits booked with the renter at this chair: cancelling the rental cancels them (patients are told). */
  appointments: z.number().int(),
  /** Day and month rentals: the clinic's rental hours at the request, worked on each open day; null for hourly. */
  workWeek: WeekResponse.nullable(),
  unitPriceMinor: z.number().int(),
  /** What the renter pays. */
  totalMinor: z.number().int(),
  /** The owner only: the platform's commission frozen at the request and what the owner receives; null for the renter. */
  commission: z.object({ percent: z.number(), amountMinor: z.number().int(), ownerNetMinor: z.number().int() }).nullable(),
  currency: z.literal("EUR"),
  taxIncluded: z.boolean(),
  message: z.string(),
  declineReason: z.string().nullable(),
  /** Declined by the platform because another request for that time was accepted. */
  autoDeclined: z.boolean(),
  requestedAt: z.iso.datetime(),
  decidedAt: z.iso.datetime().nullable(),
  /** Accepted rentals: whether you can still cancel, and until when (48 hours before the start). */
  cancel: z.object({
    canCancel: z.boolean(),
    deadline: z.iso.datetime().nullable(),
    /** Who cancelled, when and why (CANCELLED only). */
    side: z.enum(RENTAL_SIDES).nullable(),
    at: z.iso.datetime().nullable(),
    reason: z.string().nullable(),
  }),
  chair: z.object({ id: z.uuid(), code: z.string() }),
  /** "Find a dentist" (25 Dec 2026): the renter shows these days at this address when both agree. */
  directory: z.object({ shown: z.boolean(), allowedByOwner: z.boolean() }),
  place: z.object({
    municipality: z.string(),
    timezone: z.string(),
    /** Clinic name, exact address and phone: to the renter only after acceptance. */
    clinicName: z.string().nullable(),
    /** The clinic name on the English website (null when the place is not shown). */
    clinicNameLatin: z.string().nullable(),
    addressLine1: z.string().nullable(),
    addressLine2: z.string().nullable(),
    postalCode: z.string().nullable(),
    phone: z.string().nullable(),
  }),
  owner: Person,
  renter: Person.extend({ verified: z.boolean() }),
  review: z.object({
    /** Whether you can rate now (accepted, ended, within 14 days, not rated yet). */
    canReview: z.boolean(),
    /** Last moment to rate (accepted rentals only). */
    deadline: z.iso.datetime().nullable(),
    mine: z.object({ stars: z.number().int(), comment: z.string(), createdAt: z.iso.datetime() }).nullable(),
    /** The other side's rating, once visible. */
    theirs: z.object({ stars: z.number().int(), comment: z.string() }).nullable(),
    /** The other side has rated, but it is shown only once you rate or the 14 days are over. */
    theirsWaiting: z.boolean(),
  }),
});
export type RentalResponse = z.infer<typeof RentalResponse>;

const fullName = (person: RentalParty) => [person.firstName, person.lastName].filter(Boolean).join(" ") || person.name;

/**
 * What one side sees. Before acceptance: the renter sees the municipality and the owner's username; the owner sees the
 * renter's username and that the licence is verified. After acceptance both see names and emails, and the renter
 * sees the clinic, exact address and phone. Your own name is always yours to see.
 */
const toRating = (rating: RatingSummary) => ({ average: rating.average, count: rating.count });

export function toRentalResponse(view: RentalDetails, viewerId: string, now: Date = new Date()): RentalResponse {
  const r = view.rental.toSnapshot();
  const myRole = r.renterId === viewerId ? "HOST" : "RENTER";
  const mine = view.reviews.find((review) => review.subjectRole === myRole) ?? null;
  const theirs = view.reviews.find((review) => review.subjectRole !== myRole) ?? null;
  const theirsVisible = theirs !== null && theirs.visibleAt.getTime() <= now.getTime();
  const isRenter = r.renterId === viewerId;
  const accepted = r.status === "ACCEPTED";
  const owner = view.owners[0];
  const showOwner = !isRenter || accepted;
  const showRenter = isRenter || accepted;
  const showPlace = !isRenter || accepted;
  return {
    id: r.id,
    role: isRenter ? "RENTER" : "OWNER",
    status: r.status,
    unit: r.unit,
    startsAt: r.startsAt.toISOString(),
    endsAt: r.endsAt.toISOString(),
    quantity: r.quantity,
    appointments: view.appointments,
    workWeek: r.workWeek?.length ? toWeekResponse(r.workWeek) : null,
    unitPriceMinor: r.unitPriceMinor,
    totalMinor: r.totalMinor,
    commission: isRenter
      ? null
      : { percent: r.commissionBasisPoints / 100, amountMinor: r.commissionMinor, ownerNetMinor: r.totalMinor - r.commissionMinor },
    currency: "EUR",
    taxIncluded: r.taxIncluded,
    message: r.message,
    declineReason: r.declineReason,
    autoDeclined: r.autoDeclined,
    requestedAt: r.requestedAt.toISOString(),
    decidedAt: r.decidedAt?.toISOString() ?? null,
    cancel: {
      canCancel: view.rental.canCancel(now),
      deadline: r.status === "ACCEPTED" || r.status === "CANCELLED" ? cancelDeadline(r.startsAt).toISOString() : null,
      side: r.cancelledSide,
      at: r.cancelledAt?.toISOString() ?? null,
      reason: r.cancelReason,
    },
    chair: view.chair,
    directory: { shown: r.shownInDirectory, allowedByOwner: view.rentersInDirectory },
    place: {
      municipality: view.location.municipality,
      timezone: view.location.timezone,
      clinicName: showPlace ? view.organization.publicName : null,
      clinicNameLatin: showPlace ? latinName(view.organization.publicName, view.organization.publicNameLatin) : null,
      addressLine1: showPlace ? view.location.addressLine1 : null,
      addressLine2: showPlace ? view.location.addressLine2 : null,
      postalCode: showPlace ? view.location.postalCode : null,
      phone: showPlace ? view.location.phone : null,
    },
    owner: {
      username: owner?.username ?? null,
      rating: toRating(view.hostRating),
      name: showOwner && owner ? fullName(owner) : null,
      email: showOwner && owner ? owner.email : null,
    },
    renter: {
      username: view.renter.username,
      rating: toRating(view.renterRating),
      verified: view.renter.verificationStatus === "VERIFIED",
      name: showRenter ? fullName(view.renter) : null,
      email: showRenter ? view.renter.email : null,
    },
    review: {
      canReview: canReview(r, mine !== null, now),
      deadline: r.status === "ACCEPTED" ? reviewDeadline(r.endsAt).toISOString() : null,
      mine: mine ? { stars: mine.stars, comment: mine.comment, createdAt: mine.createdAt.toISOString() } : null,
      theirs: theirs && theirsVisible ? { stars: theirs.stars, comment: theirs.comment } : null,
      theirsWaiting: theirs !== null && !theirsVisible,
    },
  };
}

const Standing = z.object({
  /** Cancellations within the last `windowDays` days. */
  cancellations: z.number().int(),
  /** The cancellation that reaches this number blocks this side for 14 days. */
  limit: z.number().int(),
  windowDays: z.number().int(),
  blockedUntil: z.iso.datetime().nullable(),
});

/** GET /api/v1/rentals/standing – your cancellations and blocks as renter and as host. */
export const RentalStandingResponse = z.object({ renter: Standing, host: Standing });

const toStanding = (side: SideStanding) => ({ ...side, blockedUntil: side.blockedUntil?.toISOString() ?? null });
export const toSideStandingResponse = toStanding;
export function toRentalStandingResponse(standing: RentalStanding): z.infer<typeof RentalStandingResponse> {
  return { renter: toStanding(standing.renter), host: toStanding(standing.host) };
}

/** PUT /api/v1/rentals/{id}/directory – the renter shows (or hides) these days in "Find a dentist". */
export const RentalDirectoryRequest = z.object({ shown: z.boolean() });
