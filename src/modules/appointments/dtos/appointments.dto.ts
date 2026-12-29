import { z } from "zod";
import { SERVICE_CODES } from "@/modules/practices";
import { dentistSlug } from "@/modules/directory";
import { paginationQuery } from "@/platform/validation/pagination";
import { zonedDate } from "@/platform/utils/zoned-time";
import {
  APPOINTMENT_CANCELLERS,
  APPOINTMENT_STATUSES,
  MAX_CANCEL_REASON,
  MAX_PATIENT_NOTE,
  MAX_RESCHEDULES,
  lateFrom,
  noShowFrom,
} from "../models/appointment.model";
import { MAX_AVAILABILITY_DAYS, localClock } from "../models/availability.model";
import type { Availability, NextTimes, TimeOffPlace, TimeOffView } from "../services/appointments.service";
import { MAX_TIME_OFF_NOTE, localTimeOff } from "../models/time-off.model";
import { MAX_REVIEW_TEXT, REVIEW_TEXT_STATES, reviewDeadline } from "../models/review.model";
import { dentistSeesPhone } from "../models/phone.model";
import type { RatingSummary, ReviewView } from "../repositories/reviews.repository";
import type { AppointmentView } from "../repositories/appointments.repository";

const isRealDate = (value: string) => {
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};
const LocalDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.").refine(isRealDate, "Not a real date.");
const LocalTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM.");

/** GET /api/v1/dentists/{slug}/availability?locationId=&serviceId=&from=YYYY-MM-DD&days=7 */
export const AvailabilityQuery = z.object({
  locationId: z.uuid(),
  serviceId: z.uuid(),
  from: LocalDate.optional(),
  days: z.coerce.number().int().min(1).max(MAX_AVAILABILITY_DAYS).default(7),
});

export const AvailabilityResponse = z.object({
  /** Times are local to the address. */
  timezone: z.string(),
  durationMinutes: z.number().int(),
  /** First and last date that can be booked at all (2 hours' notice, 8 weeks ahead). */
  firstDate: z.string(),
  lastDate: z.string(),
  days: z.array(z.object({ date: z.string(), times: z.array(z.string()) })),
});

export const toAvailabilityResponse = (value: Availability): z.infer<typeof AvailabilityResponse> => value;

/** GET /api/v1/dentists/next-times?ids=a,b,c&service=CLEANING&days=3 (up to 20 dentists: one results page) */
export const NextTimesQuery = z.object({
  ids: z
    .string()
    .transform((value) => value.split(",").map((id) => id.trim()).filter(Boolean))
    .pipe(z.array(z.uuid()).min(1).max(20)),
  service: z.enum(SERVICE_CODES).optional(),
  days: z.coerce.number().int().min(1).max(6).default(6),
});

export const NextTimesResponse = z.array(
  z.object({
    dentistId: z.uuid(),
    /** Each address (own first, then rented chairs), with the card's service there and its first days with free times. */
    places: z.array(
      z.object({
        locationId: z.uuid(),
        kind: z.enum(["OWN", "RENTED"]),
        clinicName: z.string(),
        /** The clinic name on the English website. */
        clinicNameLatin: z.string(),
        addressLine1: z.string(),
        postalCode: z.string(),
        municipality: z.string(),
        service: z.object({ id: z.uuid(), code: z.enum(SERVICE_CODES).nullable(), customName: z.string().nullable(), customNameEn: z.string().nullable(), durationMinutes: z.number().int() }),
        timezone: z.string(),
        /** Empty when nothing is free in the next two weeks. */
        days: z.array(z.object({ date: z.string(), times: z.array(z.string()) })),
      }),
    ),
  }),
);

export const toNextTimesResponse = (items: NextTimes[]): z.infer<typeof NextTimesResponse> =>
  items.map((item) => ({
    dentistId: item.dentistId,
    places: item.places.map((place) => ({ ...place, service: { ...place.service, code: place.service.code as (typeof SERVICE_CODES)[number] | null } })),
  }));

/** POST /api/v1/appointments */
export const BookAppointmentRequest = z.object({
  dentistId: z.uuid(),
  locationId: z.uuid(),
  /** The service's `id` from the dentist's public profile, at that address. */
  serviceId: z.uuid(),
  /** A free start from the availability, local to the address. */
  date: LocalDate,
  time: LocalTime,
  /** Optional note to the dentist; no clinical details asked, no phone numbers, emails or links. */
  note: z.string().max(MAX_PATIENT_NOTE).default(""),
  /** The patient's mobile phone: required while none is saved (400 PHONE_REQUIRED), saved for the next bookings. */
  phone: z.string().max(30).nullish(),
});

/** POST /api/v1/appointments/{id}/reschedule { date, time } – a free time from /appointments/{id}/reschedule-times. */
export const RescheduleRequest = z.object({ date: LocalDate, time: LocalTime });

/** GET /api/v1/appointments/{id}/reschedule-times?from=&days= */
export const RescheduleTimesQuery = z.object({ from: LocalDate.optional(), days: z.coerce.number().int().min(1).max(MAX_AVAILABILITY_DAYS).default(7) });

/** PUT /api/v1/appointments/phone { phone } – the patient's mobile for appointments. */
export const PhoneRequest = z.object({ phone: z.string().min(1).max(30) });
export const PhoneResponse = z.object({ phone: z.string().nullable() });

/** POST /api/v1/appointments/{id}/cancel */
export const CancelAppointmentRequest = z.object({ reason: z.string().max(MAX_CANCEL_REASON).nullish() });

/** GET /api/v1/appointments/mine and /api/v1/appointments/dentist?scope=upcoming|past&page=&limit= */
export const AppointmentListQuery = paginationQuery(["startsAt"]).extend({ scope: z.enum(["upcoming", "past"]).default("upcoming") });

export const AppointmentResponse = z.object({
  id: z.uuid(),
  /** Your side: the patient or the dentist. */
  role: z.enum(["PATIENT", "DENTIST"]),
  status: z.enum(APPOINTMENT_STATUSES),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  timezone: z.string(),
  /** Local date and times at the address. */
  local: z.object({ date: z.string(), start: z.string(), end: z.string() }),
  /** Frozen at booking. `nameEn`: the English name of a custom service, when the dentist gave one. */
  service: z.object({ code: z.enum(SERVICE_CODES).nullable(), name: z.string().nullable(), nameEn: z.string().nullable(), durationMinutes: z.number().int(), priceFromMinor: z.number().int().nullable(), currency: z.string() }),
  note: z.string(),
  /** `...Latin`: the names as the English website shows them (chosen by the person, or made by ELOT 743). */
  dentist: z.object({ id: z.uuid(), slug: z.string(), displayName: z.string(), displayNameLatin: z.string(), specialty: z.string().nullable() }),
  /** The dentist sees the patient's name; the patient sees their own. */
  /** `phone`: only for the dentist, from booking until 7 days after the start, not on cancelled visits. */
  patient: z.object({ name: z.string(), nameLatin: z.string(), phone: z.string().nullable() }),
  place: z.object({
    locationId: z.uuid(),
    /** OWN: the dentist's practice; RENTED: a chair the dentist rents there. */
    kind: z.enum(["OWN", "RENTED"]),
    clinicName: z.string(),
    clinicNameLatin: z.string(),
    addressLine1: z.string(),
    addressLine2: z.string().nullable(),
    postalCode: z.string(),
    municipality: z.string(),
  }),
  cancel: z.object({
    canCancel: z.boolean(),
    /** After this moment a cancellation is late and needs a reason. */
    lateFrom: z.iso.datetime(),
    by: z.enum(APPOINTMENT_CANCELLERS).nullable(),
    at: z.iso.datetime().nullable(),
    reason: z.string().nullable(),
    late: z.boolean(),
  }),
  /** The dentist only: mark completed (from the start) or no-show (30 minutes after the start). */
  /** The patient may move the visit to another free time until 30 minutes before, at most twice (`count` so far). */
  reschedule: z.object({ canReschedule: z.boolean(), count: z.number().int(), max: z.number().int(), at: z.iso.datetime().nullable() }),
  canComplete: z.boolean(),
  canMarkNoShow: z.boolean(),
  noShowFrom: z.iso.datetime(),
  /** The patient's review: possible once completed, for 30 days (`deadline`), once. */
  review: z.object({
    canReview: z.boolean(),
    deadline: z.iso.datetime().nullable(),
    given: z.object({ id: z.uuid(), rating: z.number().int(), commentState: z.enum(REVIEW_TEXT_STATES) }).nullable(),
  }),
});
export type AppointmentResponse = z.infer<typeof AppointmentResponse>;

export function toAppointmentResponse(view: AppointmentView, viewerId: string, now: Date = new Date()): AppointmentResponse {
  const a = view.appointment;
  const p = a.toSnapshot();
  const isDentist = p.dentistId === viewerId;
  return {
    id: p.id,
    role: isDentist ? "DENTIST" : "PATIENT",
    status: p.status,
    startsAt: p.startsAt.toISOString(),
    endsAt: p.endsAt.toISOString(),
    timezone: p.timezone,
    local: { date: zonedDate(p.startsAt, p.timezone), start: localClock(p.startsAt.getTime(), p.timezone), end: localClock(p.endsAt.getTime(), p.timezone) },
    service: { code: p.serviceCode as (typeof SERVICE_CODES)[number] | null, name: p.serviceName, nameEn: p.serviceNameEn ?? null, durationMinutes: p.durationMinutes, priceFromMinor: p.priceFromMinor, currency: p.currency },
    note: p.patientNote,
    dentist: { id: view.dentist.id, slug: dentistSlug(view.dentist.displayName, view.dentist.id), displayName: view.dentist.displayName, displayNameLatin: view.dentist.displayNameLatin, specialty: view.dentist.specialty },
    patient: { name: view.patient.name, nameLatin: view.patient.nameLatin, phone: isDentist && dentistSeesPhone(p.status, p.startsAt, now) ? view.patient.phone : null },
    place: view.place,
    cancel: {
      canCancel: a.canCancel(now),
      lateFrom: lateFrom(p.startsAt).toISOString(),
      by: p.cancelledBy,
      at: p.cancelledAt?.toISOString() ?? null,
      reason: p.cancelReason,
      late: p.lateCancellation,
    },
    reschedule: {
      canReschedule: !isDentist && a.rescheduleBlocker(now) === null,
      count: p.rescheduleCount,
      max: MAX_RESCHEDULES,
      at: p.rescheduledAt?.toISOString() ?? null,
    },
    canComplete: isDentist && a.canComplete(now),
    canMarkNoShow: isDentist && a.canMarkNoShow(now),
    noShowFrom: noShowFrom(p.startsAt).toISOString(),
    review: {
      canReview: !isDentist && p.status === "COMPLETED" && Boolean(p.closedAt) && !view.review && now.getTime() <= reviewDeadline(p.closedAt!).getTime(),
      deadline: p.status === "COMPLETED" && p.closedAt ? reviewDeadline(p.closedAt).toISOString() : null,
      given: view.review ? { id: view.review.id, rating: view.review.rating, commentState: view.review.commentState as (typeof REVIEW_TEXT_STATES)[number] } : null,
    },
  };
}

// ── Staff ────────────────────────────────────────────────

/** GET /api/v1/appointments/staff?userId=&side=patient|dentist&scope=upcoming|past&page=&limit= */
export const StaffAppointmentListQuery = AppointmentListQuery.extend({ userId: z.uuid(), side: z.enum(["patient", "dentist"]).default("patient") });

/** POST /api/v1/appointments/{id}/staff-cancel { reason } – told to both sides. */
export const StaffCancelRequest = z.object({ reason: z.string().trim().min(5, "Give the reason (at least 5 characters).").max(MAX_CANCEL_REASON) });

/** A person's record as patient or as dentist (staff). */
export const AppointmentHistoryResponse = z.object({
  upcoming: z.number().int(),
  completed: z.number().int(),
  noShows: z.number().int(),
  cancelled: z.number().int(),
  lateCancelled: z.number().int(),
  cancelledByOthers: z.number().int(),
});

/** A visit as staff see it: both people, the place, how it ended. */
export const StaffAppointmentResponse = z.object({
  id: z.uuid(),
  status: z.enum(APPOINTMENT_STATUSES),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  timezone: z.string(),
  local: z.object({ date: z.string(), start: z.string(), end: z.string() }),
  service: z.object({ code: z.enum(SERVICE_CODES).nullable(), name: z.string().nullable(), nameEn: z.string().nullable(), durationMinutes: z.number().int() }),
  dentist: z.object({ id: z.uuid(), displayName: z.string(), displayNameLatin: z.string() }),
  patient: z.object({ id: z.uuid(), name: z.string(), nameLatin: z.string(), phone: z.string().nullable() }),
  place: z.object({ clinicName: z.string(), clinicNameLatin: z.string(), addressLine1: z.string(), municipality: z.string(), kind: z.enum(["OWN", "RENTED"]) }),
  bookedAt: z.iso.datetime(),
  cancel: z.object({ canCancel: z.boolean(), by: z.enum(APPOINTMENT_CANCELLERS).nullable(), at: z.iso.datetime().nullable(), reason: z.string().nullable(), late: z.boolean() }),
  review: z.object({ rating: z.number().int(), commentState: z.enum(REVIEW_TEXT_STATES) }).nullable(),
});
export type StaffAppointmentResponse = z.infer<typeof StaffAppointmentResponse>;

export function toStaffAppointmentResponse(view: AppointmentView, now: Date = new Date()): StaffAppointmentResponse {
  const a = view.appointment;
  const p = a.toSnapshot();
  return {
    id: p.id,
    status: p.status,
    startsAt: p.startsAt.toISOString(),
    endsAt: p.endsAt.toISOString(),
    timezone: p.timezone,
    local: { date: zonedDate(p.startsAt, p.timezone), start: localClock(p.startsAt.getTime(), p.timezone), end: localClock(p.endsAt.getTime(), p.timezone) },
    service: { code: p.serviceCode as (typeof SERVICE_CODES)[number] | null, name: p.serviceName, nameEn: p.serviceNameEn ?? null, durationMinutes: p.durationMinutes },
    dentist: { id: view.dentist.id, displayName: view.dentist.displayName, displayNameLatin: view.dentist.displayNameLatin },
    patient: { id: view.patient.id, name: view.patient.name, nameLatin: view.patient.nameLatin, phone: view.patient.phone },
    place: { clinicName: view.place.clinicName, clinicNameLatin: view.place.clinicNameLatin, addressLine1: view.place.addressLine1, municipality: view.place.municipality, kind: view.place.kind },
    bookedAt: p.createdAt.toISOString(),
    cancel: { canCancel: a.canCancel(now), by: p.cancelledBy, at: p.cancelledAt?.toISOString() ?? null, reason: p.cancelReason, late: p.lateCancellation },
    review: view.review ? { rating: view.review.rating, commentState: view.review.commentState as (typeof REVIEW_TEXT_STATES)[number] } : null,
  };
}

// ── Time off ─────────────────────────────────────────────

const ClockOrEnd = z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/, "Use HH:MM.");

/** POST /api/v1/appointments/time-off – whole days (no times) or set hours, at one address or (no locationId) all. */
export const TimeOffRequest = z
  .object({
    locationId: z.uuid().nullish(),
    startDate: LocalDate,
    endDate: LocalDate,
    startTime: LocalTime.nullish(),
    endTime: ClockOrEnd.nullish(),
    note: z.string().max(MAX_TIME_OFF_NOTE).default(""),
    /** Cancel the visits booked in that time (they come back in a 409 TIME_OFF_CONFLICTS first); needs a reason. */
    cancelAppointments: z.boolean().default(false),
    reason: z.string().max(MAX_CANCEL_REASON).nullish(),
  })
  .refine((value) => Boolean(value.startTime) === Boolean(value.endTime), { message: "Give both times, or neither for whole days.", path: ["endTime"] })
  .refine((value) => value.endDate >= value.startDate, { message: "The last day is before the first.", path: ["endDate"] });

const TimeOffPlaceResponse = z.object({ locationId: z.uuid(), kind: z.enum(["OWN", "RENTED"]), clinicName: z.string(), municipality: z.string() });

export const TimeOffResponse = z.object({
  id: z.uuid(),
  /** Null: all addresses. */
  locationId: z.uuid().nullable(),
  place: TimeOffPlaceResponse.nullable(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  timezone: z.string(),
  /** As entered: an end at midnight is "24:00" of the last day; `allDay` for whole days. */
  local: z.object({ startDate: z.string(), startTime: z.string(), endDate: z.string(), endTime: z.string(), allDay: z.boolean() }),
  note: z.string(),
});

const toPlace = (place: TimeOffPlace) => ({ locationId: place.locationId, kind: place.kind, clinicName: place.clinicName, municipality: place.municipality });

export const toTimeOffResponse = (item: TimeOffView): z.infer<typeof TimeOffResponse> => ({
  id: item.id,
  locationId: item.locationId,
  place: item.place ? toPlace(item.place) : null,
  startsAt: item.startsAt.toISOString(),
  endsAt: item.endsAt.toISOString(),
  timezone: item.timezone,
  local: localTimeOff(item.startsAt, item.endsAt, item.timezone),
  note: item.note,
});

/** GET /api/v1/appointments/time-off: meta.places = the addresses time off can be taken at. */
export const TimeOffPlacesMeta = z.array(TimeOffPlaceResponse);
export const toTimeOffPlaces = (places: TimeOffPlace[]) => places.map(toPlace);

// ── Reviews ──────────────────────────────────────────────

/** POST /api/v1/appointments/{id}/review */
export const CreateReviewRequest = z.object({
  rating: z.number().int().min(1).max(5),
  /** Optional; shown once staff approve it. No clinical details, phone numbers, emails or links. */
  comment: z.string().max(MAX_REVIEW_TEXT).default(""),
});

/** POST /api/v1/reviews/{id}/reply */
export const ReplyReviewRequest = z.object({ reply: z.string().trim().min(1).max(MAX_REVIEW_TEXT) });

/** POST /api/v1/reviews/{id}/moderate (staff) */
export const ModerateReviewRequest = z
  .object({ part: z.enum(["COMMENT", "REPLY"]), decision: z.enum(["APPROVED", "REJECTED"]), reason: z.string().max(MAX_CANCEL_REASON).nullish() })
  .refine((value) => value.decision === "APPROVED" || Boolean(value.reason?.trim()), { message: "Give a reason.", path: ["reason"] });

/** POST /api/v1/reviews/{id}/hide (staff) */
export const HideReviewRequest = z
  .object({ hidden: z.boolean(), reason: z.string().max(MAX_CANCEL_REASON).nullish() })
  .refine((value) => !value.hidden || Boolean(value.reason?.trim()), { message: "Give a reason.", path: ["reason"] });

/** GET /api/v1/reviews/moderation?state=TO_CHECK|HIDDEN|ALL */
export const ModerationQuery = paginationQuery(["createdAt"]).extend({ state: z.enum(["TO_CHECK", "HIDDEN", "ALL"]).default("TO_CHECK") });

/** GET /api/v1/reviews/received and /api/v1/dentists/{slug}/reviews */
export const ReviewsPageQuery = paginationQuery(["createdAt"]);

export const RatingSummaryResponse = z.object({
  /** One decimal; null with no reviews. Hidden reviews do not count. */
  average: z.number().nullable(),
  count: z.number().int(),
  /** Reviews with 1…5 stars. */
  stars: z.array(z.number().int()).length(5),
});
export const toRatingSummary = (summary: RatingSummary): z.infer<typeof RatingSummaryResponse> => ({ ...summary, stars: [...summary.stars] });

const VisitResponse = z.object({
  date: z.string(), serviceCode: z.enum(SERVICE_CODES).nullable(), serviceName: z.string().nullable(), serviceNameEn: z.string().nullable(),
  clinicName: z.string(), clinicNameLatin: z.string(),
});
const visitOf = (view: ReviewView) => ({
  date: zonedDate(view.visit.startsAt, view.visit.timezone),
  serviceCode: view.visit.serviceCode as (typeof SERVICE_CODES)[number] | null,
  serviceName: view.visit.serviceName,
  serviceNameEn: view.visit.serviceNameEn,
  clinicName: view.visit.clinicName,
  clinicNameLatin: view.visit.clinicNameLatin,
});

/** What the public sees: the abbreviated name, stars, and only approved texts. */
export const PublicReviewResponse = z.object({
  id: z.uuid(),
  rating: z.number().int(),
  author: z.string(),
  /** The author's short name on the English website. */
  authorLatin: z.string(),
  createdAt: z.iso.datetime(),
  visit: VisitResponse,
  comment: z.string().nullable(),
  reply: z.string().nullable(),
});

export const toPublicReview = (view: ReviewView): z.infer<typeof PublicReviewResponse> => {
  const p = view.review.toSnapshot();
  return {
    id: p.id,
    rating: p.rating,
    author: view.author,
    authorLatin: view.authorLatin,
    createdAt: p.createdAt.toISOString(),
    visit: visitOf(view),
    comment: p.commentState === "APPROVED" ? p.comment : null,
    reply: p.replyState === "APPROVED" ? p.reply : null,
  };
};

const TextPart = z.object({ text: z.string(), state: z.enum(REVIEW_TEXT_STATES), rejectReason: z.string().nullable() });

/** For the dentist (their reviews) and staff (moderation): texts with their states. */
export const ReviewResponse = PublicReviewResponse.extend({
  comment: TextPart,
  reply: TextPart.extend({ at: z.iso.datetime().nullable() }),
  dentist: z.object({ id: z.uuid(), displayName: z.string(), displayNameLatin: z.string() }),
  hidden: z.object({ hidden: z.boolean(), reason: z.string().nullable(), at: z.iso.datetime().nullable() }),
  /** The dentist can write (again, after a rejection) the reply. */
  canReply: z.boolean(),
});

export const toReviewResponse = (view: ReviewView): z.infer<typeof ReviewResponse> => {
  const p = view.review.toSnapshot();
  return {
    id: p.id,
    rating: p.rating,
    author: view.author,
    authorLatin: view.authorLatin,
    createdAt: p.createdAt.toISOString(),
    visit: visitOf(view),
    comment: { text: p.comment, state: p.commentState, rejectReason: p.commentRejectReason },
    reply: { text: p.reply, state: p.replyState, rejectReason: p.replyRejectReason, at: p.repliedAt?.toISOString() ?? null },
    dentist: view.dentist,
    hidden: { hidden: p.hidden, reason: p.hiddenReason, at: p.hiddenAt?.toISOString() ?? null },
    canReply: view.review.canReply(),
  };
};
