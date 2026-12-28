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
  lateFrom,
  noShowFrom,
} from "../models/appointment.model";
import { MAX_AVAILABILITY_DAYS, localClock } from "../models/availability.model";
import type { Availability } from "../services/appointments.service";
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
});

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
  /** Frozen at booking. */
  service: z.object({ code: z.enum(SERVICE_CODES).nullable(), name: z.string().nullable(), durationMinutes: z.number().int(), priceFromMinor: z.number().int().nullable(), currency: z.string() }),
  note: z.string(),
  dentist: z.object({ id: z.uuid(), slug: z.string(), displayName: z.string(), specialty: z.string().nullable() }),
  /** The dentist sees the patient's name; the patient sees their own. */
  patient: z.object({ name: z.string() }),
  place: z.object({
    locationId: z.uuid(),
    /** OWN: the dentist's practice; RENTED: a chair the dentist rents there. */
    kind: z.enum(["OWN", "RENTED"]),
    clinicName: z.string(),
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
  canComplete: z.boolean(),
  canMarkNoShow: z.boolean(),
  noShowFrom: z.iso.datetime(),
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
    service: { code: p.serviceCode as (typeof SERVICE_CODES)[number] | null, name: p.serviceName, durationMinutes: p.durationMinutes, priceFromMinor: p.priceFromMinor, currency: p.currency },
    note: p.patientNote,
    dentist: { id: view.dentist.id, slug: dentistSlug(view.dentist.displayName, view.dentist.id), displayName: view.dentist.displayName, specialty: view.dentist.specialty },
    patient: { name: view.patient.name },
    place: view.place,
    cancel: {
      canCancel: a.canCancel(now),
      lateFrom: lateFrom(p.startsAt).toISOString(),
      by: p.cancelledBy,
      at: p.cancelledAt?.toISOString() ?? null,
      reason: p.cancelReason,
      late: p.lateCancellation,
    },
    canComplete: isDentist && a.canComplete(now),
    canMarkNoShow: isDentist && a.canMarkNoShow(now),
    noShowFrom: noShowFrom(p.startsAt).toISOString(),
  };
}
