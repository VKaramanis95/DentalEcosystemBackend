import { AppError } from "@/platform/errors/app.errors";

/**
 * Weekly opening hours and services of an address (22 Dec 2026).
 *
 * Opening hours: per weekday (1 = Monday … 7 = Sunday) up to 2 intervals, e.g. 09:00–14:00 and 17:00–21:00,
 * in the address's local time, on 5-minute steps. A day without intervals is closed. No holidays or exceptions yet.
 *
 * Services: a code from the fixed catalogue or a custom name, a duration (5–480 minutes, 5-minute steps)
 * and an optional "from" price. They are what patients will book later.
 */

export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export const MAX_INTERVALS_PER_DAY = 2;
export const TIME_STEP_MINUTES = 5;

export interface OpeningInterval {
  opensAt: number;
  closesAt: number;
}

export interface OpeningDay {
  weekday: number;
  intervals: OpeningInterval[];
}

export type OpeningHoursProblem = "WEEKDAY" | "DUPLICATE_DAY" | "TOO_MANY_INTERVALS" | "TIME" | "STEP" | "ORDER" | "OVERLAP" | "OUTSIDE_OPENING_HOURS" | "CLOSED_DAY";

/** 400 OPENING_HOURS_INVALID, details.reason and details.weekday. */
export class OpeningHoursError extends AppError {
  constructor(reason: OpeningHoursProblem, weekday?: number) {
    super("OPENING_HOURS_INVALID", "The opening hours are not valid.", 400, { reason, ...(weekday ? { weekday } : {}) });
  }
}

/** "09:30" → 570; "24:00" is allowed as a closing time. */
export function parseClock(value: string): number | null {
  const match = /^([01]\d|2[0-4]):([0-5]\d)$/.exec(value);
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes <= 1440 ? minutes : null;
}

export function formatClock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Checks the whole week and returns it sorted by weekday and time, without closed days. */
export function normalizeOpeningHours(days: OpeningDay[]): OpeningDay[] {
  const seen = new Set<number>();
  const result: OpeningDay[] = [];
  for (const day of days) {
    if (!WEEKDAYS.includes(day.weekday as (typeof WEEKDAYS)[number])) throw new OpeningHoursError("WEEKDAY");
    if (seen.has(day.weekday)) throw new OpeningHoursError("DUPLICATE_DAY", day.weekday);
    seen.add(day.weekday);
    if (day.intervals.length > MAX_INTERVALS_PER_DAY) throw new OpeningHoursError("TOO_MANY_INTERVALS", day.weekday);
    const intervals = [...day.intervals].sort((a, b) => a.opensAt - b.opensAt);
    for (const [index, interval] of intervals.entries()) {
      const { opensAt, closesAt } = interval;
      if (!Number.isInteger(opensAt) || !Number.isInteger(closesAt) || opensAt < 0 || closesAt > 1440) throw new OpeningHoursError("TIME", day.weekday);
      if (opensAt % TIME_STEP_MINUTES || closesAt % TIME_STEP_MINUTES) throw new OpeningHoursError("STEP", day.weekday);
      if (opensAt >= closesAt) throw new OpeningHoursError("ORDER", day.weekday);
      const previous = intervals[index - 1];
      if (previous && opensAt < previous.closesAt) throw new OpeningHoursError("OVERLAP", day.weekday);
    }
    if (intervals.length) result.push({ weekday: day.weekday, intervals });
  }
  return result.sort((a, b) => a.weekday - b.weekday);
}

const dayOf = (week: OpeningDay[], weekday: number): OpeningInterval[] => week.find((day) => day.weekday === weekday)?.intervals ?? [];

/** Whether [opensAt, closesAt) lies wholly inside one interval of that weekday. */
export function insideHours(week: OpeningDay[], weekday: number, opensAt: number, closesAt: number): boolean {
  return dayOf(week, weekday).some((interval) => interval.opensAt <= opensAt && closesAt <= interval.closesAt);
}

/** A narrower week (e.g. a chair's) must lie inside the address's opening hours: each interval inside one opening interval. */
export function assertInsideOpeningHours(week: OpeningDay[], openingHours: OpeningDay[]): void {
  for (const day of week) {
    if (!dayOf(openingHours, day.weekday).length) throw new OpeningHoursError("CLOSED_DAY", day.weekday);
    for (const interval of day.intervals) {
      if (!insideHours(openingHours, day.weekday, interval.opensAt, interval.closesAt)) throw new OpeningHoursError("OUTSIDE_OPENING_HOURS", day.weekday);
    }
  }
}

/**
 * Cuts a narrower week to new opening hours. A cut can split an interval; when more than MAX_INTERVALS_PER_DAY
 * pieces remain, the longest are kept. Days left empty are dropped.
 */
export function clipToOpeningHours(week: OpeningDay[], openingHours: OpeningDay[]): OpeningDay[] {
  const result: OpeningDay[] = [];
  for (const day of week) {
    const pieces: OpeningInterval[] = [];
    for (const mine of day.intervals) {
      for (const open of dayOf(openingHours, day.weekday)) {
        const opensAt = Math.max(mine.opensAt, open.opensAt);
        const closesAt = Math.min(mine.closesAt, open.closesAt);
        if (opensAt < closesAt) pieces.push({ opensAt, closesAt });
      }
    }
    const kept = pieces
      .sort((a, b) => b.closesAt - b.opensAt - (a.closesAt - a.opensAt))
      .slice(0, MAX_INTERVALS_PER_DAY)
      .sort((a, b) => a.opensAt - b.opensAt);
    if (kept.length) result.push({ weekday: day.weekday, intervals: kept });
  }
  return result;
}

export const sameWeek = (a: OpeningDay[], b: OpeningDay[]): boolean => JSON.stringify(a) === JSON.stringify(b);

/** ISO weekday (1 = Monday) of a YYYY-MM-DD date. */
export const isoWeekday = (date: string): number => {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
};

/** The fixed catalogue with a suggested duration; names are translated in the apps. */
export const SERVICE_CATALOG = [
  { code: "CHECKUP", durationMinutes: 30 },
  { code: "CLEANING", durationMinutes: 45 },
  { code: "FILLING", durationMinutes: 45 },
  { code: "ROOT_CANAL", durationMinutes: 90 },
  { code: "EXTRACTION", durationMinutes: 30 },
  { code: "WISDOM_TOOTH", durationMinutes: 60 },
  { code: "IMPLANT", durationMinutes: 90 },
  { code: "CROWN", durationMinutes: 60 },
  { code: "DENTURES", durationMinutes: 60 },
  { code: "WHITENING", durationMinutes: 60 },
  { code: "PERIODONTAL", durationMinutes: 60 },
  { code: "ORTHODONTIC_CONSULT", durationMinutes: 30 },
  { code: "PEDIATRIC", durationMinutes: 30 },
  { code: "XRAY", durationMinutes: 15 },
  { code: "EMERGENCY", durationMinutes: 30 },
] as const;
export const SERVICE_CODES = SERVICE_CATALOG.map((item) => item.code) as [ServiceCode, ...ServiceCode[]];
export type ServiceCode = (typeof SERVICE_CATALOG)[number]["code"];

/**
 * A dentist's first services when they start renting a chair (25 Dec 2026): picked by specialty, with the catalogue's
 * durations and no price ("price at the practice"), so they appear in "Find a dentist" at once and edit them later.
 */
export const DEFAULT_SERVICES_BY_SPECIALTY: Record<string, ServiceCode[]> = {
  GENERAL: ["CHECKUP", "CLEANING", "FILLING"],
  ORTHODONTICS: ["ORTHODONTIC_CONSULT", "CHECKUP"],
  PERIODONTICS: ["PERIODONTAL", "CLEANING", "CHECKUP"],
  SURGERY: ["EXTRACTION", "WISDOM_TOOTH", "IMPLANT"],
  PEDIATRIC: ["PEDIATRIC", "CHECKUP", "CLEANING"],
};

export function defaultServices(specialty: string | null): LocationServiceInput[] {
  const codes = DEFAULT_SERVICES_BY_SPECIALTY[specialty ?? "GENERAL"] ?? DEFAULT_SERVICES_BY_SPECIALTY.GENERAL!;
  return codes.map((code) => ({
    code,
    customName: null,
    customNameEn: null,
    durationMinutes: SERVICE_CATALOG.find((item) => item.code === code)!.durationMinutes,
    priceFromMinor: null,
    priceVisibility: "PUBLIC",
  }));
}

export const MAX_SERVICES = 40;
export const MIN_SERVICE_MINUTES = 5;
export const MAX_SERVICE_MINUTES = 480;
export const MAX_SERVICE_PRICE_MINOR = 1_000_000;
export const CUSTOM_NAME_MIN = 2;
export const CUSTOM_NAME_MAX = 80;

/**
 * Who sees a service's price in "Find a dentist" (25 Dec 2026), chosen by the dentist per service:
 * everyone, signed-in users only, or nobody (the patient asks at the practice).
 */
export const PRICE_VISIBILITIES = ["PUBLIC", "SIGNED_IN", "HIDDEN"] as const;
export type PriceVisibility = (typeof PRICE_VISIBILITIES)[number];

export interface LocationServiceInput {
  code: ServiceCode | null;
  customName: string | null;
  /** Optional English name of a custom service (29 Dec 2026); null for catalogue services. */
  customNameEn?: string | null;
  durationMinutes: number;
  priceFromMinor: number | null;
  priceVisibility: PriceVisibility;
}

/** How the directory shows a price to a visitor: the amount, "sign in to see it", or "ask at the practice". */
export type PriceAccess = { access: "VISIBLE"; priceFromMinor: number } | { access: "SIGN_IN" } | { access: "ON_REQUEST" };

export function priceFor(service: Pick<LocationServiceInput, "priceFromMinor" | "priceVisibility">, signedIn: boolean): PriceAccess {
  if (service.priceFromMinor === null || service.priceVisibility === "HIDDEN") return { access: "ON_REQUEST" };
  if (service.priceVisibility === "SIGNED_IN" && !signedIn) return { access: "SIGN_IN" };
  return { access: "VISIBLE", priceFromMinor: service.priceFromMinor };
}

export interface LocationServiceItem extends LocationServiceInput {
  id: string;
  position: number;
  currency: "EUR";
}

export type ServicesProblem = "TOO_MANY" | "NAME" | "DUPLICATE" | "DURATION" | "PRICE";

/** 400 LOCATION_SERVICES_INVALID, details.reason and details.index (0-based row). */
export class LocationServicesError extends AppError {
  constructor(reason: ServicesProblem, index?: number) {
    super("LOCATION_SERVICES_INVALID", "The services are not valid.", 400, { reason, ...(index !== undefined ? { index } : {}) });
  }
}

/** Checks the list in the order given (that order is kept). */
export function normalizeServices(items: LocationServiceInput[]): LocationServiceInput[] {
  if (items.length > MAX_SERVICES) throw new LocationServicesError("TOO_MANY");
  const keys = new Set<string>();
  return items.map((item, index) => {
    const customName = item.code ? null : (item.customName ?? "").trim().replace(/\s+/g, " ");
    if (!item.code && (!customName || customName.length < CUSTOM_NAME_MIN || customName.length > CUSTOM_NAME_MAX)) {
      throw new LocationServicesError("NAME", index);
    }
    const key = item.code ? `code:${item.code}` : `name:${customName!.toLocaleLowerCase("el")}`;
    if (keys.has(key)) throw new LocationServicesError("DUPLICATE", index);
    keys.add(key);
    const minutes = item.durationMinutes;
    if (!Number.isInteger(minutes) || minutes < MIN_SERVICE_MINUTES || minutes > MAX_SERVICE_MINUTES || minutes % TIME_STEP_MINUTES) {
      throw new LocationServicesError("DURATION", index);
    }
    const price = item.priceFromMinor;
    if (price !== null && (!Number.isInteger(price) || price < 0 || price > MAX_SERVICE_PRICE_MINOR)) throw new LocationServicesError("PRICE", index);
    const english = item.code ? "" : (item.customNameEn ?? "").trim().replace(/\s+/g, " ");
    if (english.length > CUSTOM_NAME_MAX) throw new LocationServicesError("NAME", index);
    return { code: item.code, customName: item.code ? null : customName, customNameEn: english || null, durationMinutes: minutes, priceFromMinor: price, priceVisibility: item.priceVisibility };
  });
}
