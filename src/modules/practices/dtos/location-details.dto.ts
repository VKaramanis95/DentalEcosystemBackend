import { z } from "zod";
import {
  CUSTOM_NAME_MAX,
  MAX_INTERVALS_PER_DAY,
  MAX_SERVICES,
  PRICE_VISIBILITIES,
  SERVICE_CATALOG,
  SERVICE_CODES,
  formatClock,
  parseClock,
  type LocationServiceItem,
  type OpeningDay,
} from "../models/location-details.model";

const Clock = z
  .string()
  .regex(/^([01]\d|2[0-4]):[0-5]\d$/, "Use HH:MM")
  .describe("Local time HH:MM; 24:00 closes at midnight");

const Interval = z.object({ opens: Clock, closes: Clock });

/** PUT /api/v1/locations/{id}/hours – the whole week; days left out are closed. */
export const OpeningHoursRequest = z.object({
  days: z
    .array(
      z.object({
        weekday: z.number().int().min(1).max(7).describe("1 = Monday … 7 = Sunday"),
        intervals: z.array(Interval).max(MAX_INTERVALS_PER_DAY),
      }),
    )
    .max(7),
});

/** A week as days with HH:MM intervals; days not listed are closed. */
export const WeekResponse = z.array(z.object({ weekday: z.number().int(), intervals: z.array(Interval) }));

export const OpeningHoursResponse = z.object({ timezone: z.string(), days: WeekResponse });

export const toWeekResponse = (days: OpeningDay[]): z.infer<typeof WeekResponse> =>
  days.map((day) => ({ weekday: day.weekday, intervals: day.intervals.map((interval) => ({ opens: formatClock(interval.opensAt), closes: formatClock(interval.closesAt) })) }));



/** The rules check the times; the DTO only turns HH:MM into minutes (an impossible time becomes -1 and fails there). */
export function toOpeningDays(input: z.infer<typeof OpeningHoursRequest>): OpeningDay[] {
  return input.days.map((day) => ({
    weekday: day.weekday,
    intervals: day.intervals.map((interval) => ({ opensAt: parseClock(interval.opens) ?? -1, closesAt: parseClock(interval.closes) ?? -1 })),
  }));
}

export function toOpeningHoursResponse({ days, timezone }: { days: OpeningDay[]; timezone: string }): z.infer<typeof OpeningHoursResponse> {
  return { timezone, days: toWeekResponse(days) };
}

const ServiceInput = z.object({
  code: z.enum(SERVICE_CODES).nullable().optional().describe("Catalogue code; leave empty for a custom service"),
  customName: z.string().max(CUSTOM_NAME_MAX).nullable().optional(),
  customNameEn: z.string().max(CUSTOM_NAME_MAX).nullable().optional().describe("Optional English name of a custom service"),
  durationMinutes: z.number().int().describe("5–480, in 5-minute steps"),
  priceFromMinor: z.number().int().nullable().optional().describe("Price from, in cents; empty to hide"),
  priceVisibility: z.enum(PRICE_VISIBILITIES).optional().describe("Who sees the price in Find a dentist (default PUBLIC)"),
});

/** PUT /api/v1/locations/{id}/services – the whole list in display order. */
export const LocationServicesRequest = z.object({ services: z.array(ServiceInput).max(MAX_SERVICES) });

export const LocationServiceResponse = z.object({
  id: z.uuid(),
  code: z.enum(SERVICE_CODES).nullable(),
  customName: z.string().nullable(),
  customNameEn: z.string().nullable(),
  durationMinutes: z.number().int(),
  priceFromMinor: z.number().int().nullable(),
  priceVisibility: z.enum(PRICE_VISIBILITIES),
  currency: z.literal("EUR"),
});

export const ServiceCatalogResponse = z.array(z.object({ code: z.enum(SERVICE_CODES), durationMinutes: z.number().int() }));

export function toServiceInputs(input: z.infer<typeof LocationServicesRequest>) {
  return input.services.map((item) => ({
    code: item.code ?? null,
    customName: item.code ? null : (item.customName ?? null),
    customNameEn: item.code ? null : (item.customNameEn ?? null),
    durationMinutes: item.durationMinutes,
    priceFromMinor: item.priceFromMinor ?? null,
    priceVisibility: item.priceVisibility ?? "PUBLIC",
  }));
}

export function toLocationServiceResponse(item: LocationServiceItem): z.infer<typeof LocationServiceResponse> {
  return { id: item.id, code: item.code, customName: item.customName, customNameEn: item.customNameEn ?? null, durationMinutes: item.durationMinutes, priceFromMinor: item.priceFromMinor, priceVisibility: item.priceVisibility, currency: "EUR" };
}

export const serviceCatalog = (): z.infer<typeof ServiceCatalogResponse> => SERVICE_CATALOG.map((item) => ({ ...item }));
