import { parseClock } from "@/modules/practices";
import { addDays, zonedDate, zonedParts, zonedToUtc } from "@/platform/utils/zoned-time";
import { TimeOffInvalidError } from "../errors/appointments.errors";

/**
 * A dentist's time off (28 Dec 2026): whole days (from the first date's start to the last date's end) or set hours,
 * at one address or at all of them. Nothing can be booked with the dentist then; visits already booked are shown
 * first and, only if the dentist confirms, cancelled with a reason (the patients are told).
 */
export const MAX_TIME_OFF_DAYS = 366;
export const MAX_TIME_OFF_NOTE = 200;
/** The zone of time off for all addresses (every address is in Greece today). */
export const DEFAULT_TIME_ZONE = "Europe/Athens";

export interface TimeOffProps {
  id: string;
  dentistId: string;
  locationId: string | null;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  note: string;
  createdAt: Date;
}

export interface TimeOffInput {
  locationId?: string | null;
  startDate: string;
  endDate: string;
  /** Both empty: whole days. Otherwise from startTime on startDate to endTime ("24:00" allowed) on endDate. */
  startTime?: string | null;
  endTime?: string | null;
  note?: string;
}

/** The UTC span of the time off in the zone; 400 when the end is not after the start or it is longer than a year. */
export function timeOffSpan(input: TimeOffInput, timeZone: string): { startsAt: Date; endsAt: Date } {
  const from = input.startTime ? parseClock(input.startTime) : 0;
  const to = input.endTime ? parseClock(input.endTime) : null;
  if (from === null || from >= 1440 || (input.endTime && to === null)) throw new TimeOffInvalidError("TIME");
  const startsAt = zonedToUtc(input.startDate, from, timeZone);
  const endsAt = to === null ? zonedToUtc(addDays(input.endDate, 1), 0, timeZone) : zonedToUtc(input.endDate, to, timeZone);
  if (endsAt.getTime() <= startsAt.getTime()) throw new TimeOffInvalidError("END_BEFORE_START");
  if (endsAt.getTime() - startsAt.getTime() > (MAX_TIME_OFF_DAYS + 1) * 86_400_000) throw new TimeOffInvalidError("TOO_LONG");
  return { startsAt, endsAt };
}

/** Local start and end as entered: an end at local midnight shows as "24:00" of the day before. */
export function localTimeOff(startsAt: Date, endsAt: Date, timeZone: string) {
  const clock = (date: Date) => {
    const parts = zonedParts(date, timeZone);
    return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
  };
  const startTime = clock(startsAt);
  const endsAtMidnight = clock(endsAt) === "00:00";
  const endDate = endsAtMidnight ? zonedDate(new Date(endsAt.getTime() - 1), timeZone) : zonedDate(endsAt, timeZone);
  const endTime = endsAtMidnight ? "24:00" : clock(endsAt);
  return { startDate: zonedDate(startsAt, timeZone), startTime, endDate, endTime, allDay: startTime === "00:00" && endTime === "24:00" };
}
