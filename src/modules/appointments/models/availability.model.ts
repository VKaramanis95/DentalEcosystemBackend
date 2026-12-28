import { formatClock, isoWeekday, type OpeningDay } from "@/modules/practices";
import type { RentalBlock } from "@/modules/directory";
import { addDays, zonedDate, zonedParts, zonedToUtc } from "@/platform/utils/zoned-time";

/**
 * Free times for booking (27 Dec 2026). A dentist works at an own address in its weekly patient hours, and at a
 * rented chair in the rental's working times. A visit fits inside one such window, never overlaps another of the
 * dentist's confirmed visits (any address), starts on a 15-minute step from the window's start, at least 2 hours from
 * now, and at most 8 weeks ahead (as far as "Find a dentist" shows).
 */
export const SLOT_STEP_MINUTES = 15;
export const MIN_NOTICE_MINUTES = 120;
export const BOOKING_DAYS = 56;
/** Days one availability call returns. */
export const MAX_AVAILABILITY_DAYS = 14;

const MINUTE = 60_000;

/** A time the dentist works at the address (UTC ms); `rentalId` when it is a rented chair. */
export interface WorkWindow {
  startsAt: number;
  endsAt: number;
  rentalId: string | null;
}

export interface BusyTime {
  startsAt: number;
  endsAt: number;
}

export interface FreeSlot {
  startsAt: number;
  rentalId: string | null;
}

/** The address's weekly patient hours on each local date. */
export function ownWindows(week: readonly OpeningDay[], dates: readonly string[], timeZone: string): WorkWindow[] {
  return dates.flatMap((date) => {
    const day = week.find((item) => item.weekday === isoWeekday(date));
    return (day?.intervals ?? []).map((interval) => ({
      startsAt: zonedToUtc(date, interval.opensAt, timeZone).getTime(),
      endsAt: zonedToUtc(date, interval.closesAt, timeZone).getTime(),
      rentalId: null,
    }));
  });
}

/** The working blocks of the dentist's rentals at the address. */
export function rentedWindows(blocks: readonly RentalBlock[]): WorkWindow[] {
  return blocks.map((block) => ({ startsAt: block.startsAt.getTime(), endsAt: block.endsAt.getTime(), rentalId: block.rentalId }));
}

/** Booking limits from now: the earliest start (2 hours ahead) and the last day that can be booked. */
export function bookingRange(now: Date): { earliest: number; latest: number } {
  return { earliest: now.getTime() + MIN_NOTICE_MINUTES * MINUTE, latest: now.getTime() + BOOKING_DAYS * 86_400_000 };
}

/** Every start of a visit of `durationMinutes` that fits in a window and clashes with nothing busy. */
export function freeSlots(
  windows: readonly WorkWindow[],
  busy: readonly BusyTime[],
  durationMinutes: number,
  range: { earliest: number; latest: number },
): FreeSlot[] {
  const length = durationMinutes * MINUTE;
  const step = SLOT_STEP_MINUTES * MINUTE;
  const taken = [...busy].sort((a, b) => a.startsAt - b.startsAt);
  const found = new Map<number, FreeSlot>();
  for (const window of [...windows].sort((a, b) => a.startsAt - b.startsAt)) {
    let start = window.startsAt;
    if (start < range.earliest) start += Math.ceil((range.earliest - start) / step) * step;
    for (; start + length <= window.endsAt && start <= range.latest; start += step) {
      const end = start + length;
      if (taken.some((time) => time.startsAt < end && start < time.endsAt)) continue;
      if (!found.has(start)) found.set(start, { startsAt: start, rentalId: window.rentalId });
    }
  }
  return [...found.values()].sort((a, b) => a.startsAt - b.startsAt);
}

/** Local dates from `first`, `days` of them. */
export function localDates(first: string, days: number): string[] {
  return Array.from({ length: days }, (_, index) => addDays(first, index));
}

/** "09:15" for an instant in the zone. */
export function localClock(instant: number, timeZone: string): string {
  const parts = zonedParts(new Date(instant), timeZone);
  return formatClock(parts.hour * 60 + parts.minute);
}

/** Free starts grouped per local date, as "HH:MM" (every date asked for, empty when nothing is free). */
export function slotsByDate(slots: readonly FreeSlot[], dates: readonly string[], timeZone: string): { date: string; times: string[] }[] {
  const byDate = new Map<string, string[]>(dates.map((date) => [date, []]));
  for (const slot of slots) byDate.get(zonedDate(new Date(slot.startsAt), timeZone))?.push(localClock(slot.startsAt, timeZone));
  return [...byDate.entries()].map(([date, times]) => ({ date, times }));
}

/** The UTC span of local dates [first, first + days) in the zone (to load busy times). */
export function datesSpan(first: string, days: number, timeZone: string): { from: Date; until: Date } {
  return { from: zonedToUtc(first, 0, timeZone), until: zonedToUtc(addDays(first, days), 0, timeZone) };
}
