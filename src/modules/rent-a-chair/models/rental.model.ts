import { commissionOf } from "./commission.model";
import { addDays, addMonths, daysBetween, zonedDate, zonedToUtc } from "@/platform/utils/zoned-time";
import { insideHours, isoWeekday, type OpeningDay } from "@/modules/practices";
import { containsContactDetails, type ChairRateUnit, type ChairRateVersion } from "./chair.model";
import {
  RentalCancelTooLateError,
  RentalContactDetailsError,
  RentalMinimumError,
  RentalPeriodError,
  RentalStateError,
} from "../errors/rentals.errors";

/**
 * A request to rent a chair, and once accepted the rental (decided 19 and 21 Dec 2026).
 * - A verified dentist asks for a period by the hour (whole hours within one day), the day (whole local days)
 *   or the calendar month (whole months), at least the chair's minimum for that unit.
 * - The price is frozen from the price version current at the request.
 * - PENDING → ACCEPTED or DECLINED by the owner, WITHDRAWN by the renter, EXPIRED once it starts unanswered.
 * - When the owner accepts one, waiting requests for overlapping times are DECLINED automatically.
 * - The period is [startsAt, endsAt) in UTC, built from the address's local time.
 * - Cancelling (22 Dec 2026): either side may cancel an ACCEPTED rental up to 48 hours before it starts (CANCELLED).
 *   The 3rd cancellation by the same person on the same side within 90 days blocks that side for 14 days.
 * - Hours (22 Dec 2026): hourly rentals fall inside the chair's weekly hours (set by the owner, inside the opening
 *   hours). Day and month rentals are worked in the clinic's rental hours on each open day; a day rental is charged
 *   per open day. The clinic's week is frozen on the rental, and overlaps compare the actual working times, so a day
 *   rental on a clinic open 09:00–14:00 and an hourly rental 17:00–21:00 can share a chair.
 */

export const RENTAL_STATUSES = ["PENDING", "ACCEPTED", "DECLINED", "WITHDRAWN", "EXPIRED", "CANCELLED"] as const;
export type RentalStatus = (typeof RENTAL_STATUSES)[number];
export const RENTAL_SIDES = ["RENTER", "HOST"] as const;
export type RentalSide = (typeof RENTAL_SIDES)[number];

/** Cancelling needs this much notice before the start. */
export const CANCEL_NOTICE_HOURS = 48;
/** This many cancellations on one side within CANCEL_WINDOW_DAYS block that side for BLOCK_DAYS. */
export const CANCEL_LIMIT = 3;
export const CANCEL_WINDOW_DAYS = 90;
export const BLOCK_DAYS = 14;

/** The last moment an accepted rental can be cancelled. */
export const cancelDeadline = (startsAt: Date): Date => new Date(startsAt.getTime() - CANCEL_NOTICE_HOURS * 3_600_000);

export const MAX_RENTAL_MESSAGE = 1000;
export const MAX_DECLINE_REASON = 500;
/** How far ahead a rental may start. */
export const MAX_DAYS_AHEAD = 365;
export const MAX_RENTAL_DAYS = 366;
export const MAX_RENTAL_MONTHS = 24;

/** The period as the renter chose it, in the address's local time. */
export type RentalPeriodInput =
  | { unit: "HOUR"; date: string; startHour: number; endHour: number }
  | { unit: "DAY"; startDate: string; endDate: string }
  | { unit: "CALENDAR_MONTH"; startMonth: string; months: number };

/** When a day or month rental is worked: the clinic's week at the request; null = continuous (hourly, older rows). */
export interface WorkPattern {
  workWeek: OpeningDay[] | null;
}

export interface RentalPeriod extends WorkPattern {
  unit: ChairRateUnit;
  startsAt: Date;
  endsAt: Date;
  quantity: number;
}

/** The chair's hours: when it can be rented, by the hour, the day or the month. */
export interface RentalSchedule {
  hours: readonly OpeningDay[];
}

const intervalsOn = (week: readonly OpeningDay[], weekday: number) => week.find((day) => day.weekday === weekday)?.intervals ?? [];

/** The dates from first to last (inclusive) on which the week has hours. */
function openDates(first: string, last: string, week: readonly OpeningDay[]): string[] {
  const dates: string[] = [];
  for (let date = first; daysBetween(date, last) >= 0; date = addDays(date, 1)) {
    if (intervalsOn(week, isoWeekday(date)).length) dates.push(date);
  }
  return dates;
}

/**
 * Turns the chosen period into UTC instants, a quantity and the work pattern; checks it against the chair's hours
 * (not the minimum or the dates' future). Hourly: the renter's hours, inside the chair's hours. Day and month: worked
 * in the chair's hours on each day they are set; a day rental is charged per such day. Chairs without hours (older
 * listings) keep the old behaviour: any hour, whole calendar days.
 */
export function toRentalPeriod(input: RentalPeriodInput, timeZone: string, schedule: RentalSchedule = { hours: [] }): RentalPeriod {
  if (input.unit === "HOUR") {
    if (input.endHour <= input.startHour) throw new RentalPeriodError("END_BEFORE_START");
    if (schedule.hours.length && !insideHours([...schedule.hours], isoWeekday(input.date), input.startHour * 60, input.endHour * 60)) {
      throw new RentalPeriodError("OUTSIDE_HOURS");
    }
    return {
      unit: "HOUR",
      startsAt: zonedToUtc(input.date, input.startHour * 60, timeZone),
      endsAt: zonedToUtc(input.date, input.endHour * 60, timeZone),
      quantity: input.endHour - input.startHour,
      workWeek: null,
    };
  }

  let first: string;
  let last: string;
  if (input.unit === "DAY") {
    const days = daysBetween(input.startDate, input.endDate) + 1;
    if (days < 1) throw new RentalPeriodError("END_BEFORE_START");
    if (days > MAX_RENTAL_DAYS) throw new RentalPeriodError("TOO_LONG");
    [first, last] = [input.startDate, input.endDate];
  } else {
    [first, last] = [addMonths(input.startMonth, 0), addDays(addMonths(input.startMonth, input.months), -1)];
  }

  const week = schedule.hours.map((day) => ({ weekday: day.weekday, intervals: day.intervals.map((interval) => ({ ...interval })) }));
  if (!week.length) {
    // A chair without hours (older listings): whole calendar days, as before.
    return {
      unit: input.unit,
      startsAt: zonedToUtc(first, 0, timeZone),
      endsAt: zonedToUtc(addDays(last, 1), 0, timeZone),
      quantity: input.unit === "DAY" ? daysBetween(first, last) + 1 : input.months,
      workWeek: null,
    };
  }
  const dates = openDates(first, last, week);
  if (!dates.length) throw new RentalPeriodError("NO_WORKING_DAYS");
  const firstDay = intervalsOn(week, isoWeekday(dates[0]!));
  const lastDay = intervalsOn(week, isoWeekday(dates[dates.length - 1]!));
  return {
    unit: input.unit,
    startsAt: zonedToUtc(dates[0]!, firstDay[0]!.opensAt, timeZone),
    endsAt: zonedToUtc(dates[dates.length - 1]!, lastDay[lastDay.length - 1]!.closesAt, timeZone),
    quantity: input.unit === "DAY" ? dates.length : input.months,
    workWeek: week,
  };
}

type Timed = WorkPattern & { startsAt: Date; endsAt: Date };

/** The actual working blocks of a rental: one block when continuous, else each opening interval on each open date. */
export function workBlocks(rental: Timed, timeZone: string): [number, number][] {
  const week = rental.workWeek;
  if (!week?.length) return [[rental.startsAt.getTime(), rental.endsAt.getTime()]];
  const first = zonedDate(rental.startsAt, timeZone);
  const last = zonedDate(new Date(rental.endsAt.getTime() - 1), timeZone);
  return openDates(first, last, week).flatMap((date) =>
    intervalsOn(week, isoWeekday(date)).map((interval): [number, number] => [
      zonedToUtc(date, interval.opensAt, timeZone).getTime(),
      zonedToUtc(date, interval.closesAt, timeZone).getTime(),
    ]),
  );
}

/** Whether two rentals share any working time. */
export function periodsOverlap(a: Timed, b: Timed, timeZone: string): boolean {
  if (!(a.startsAt.getTime() < b.endsAt.getTime() && b.startsAt.getTime() < a.endsAt.getTime())) return false;
  const left = workBlocks(a, timeZone);
  const right = workBlocks(b, timeZone);
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    const [aStart, aEnd] = left[i]!;
    const [bStart, bEnd] = right[j]!;
    if (aStart < bEnd && bStart < aEnd) return true;
    if (aEnd <= bEnd) i += 1;
    else j += 1;
  }
  return false;
}

export interface RentalProps {
  id: string;
  chairId: string;
  renterId: string;
  unit: ChairRateUnit;
  startsAt: Date;
  endsAt: Date;
  quantity: number;
  rateVersionId: string | null;
  workWeek: OpeningDay[] | null;
  unitPriceMinor: number;
  totalMinor: number;
  /** The platform's commission at the request (basis points, 1000 = 10%) and its amount, from the owner's side. */
  commissionBasisPoints: number;
  commissionMinor: number;
  currency: "EUR";
  taxIncluded: boolean;
  message: string;
  status: RentalStatus;
  declineReason: string | null;
  autoDeclined: boolean;
  requestedAt: Date;
  decidedAt: Date | null;
  decidedById: string | null;
  cancelledAt: Date | null;
  cancelledById: string | null;
  cancelledSide: RentalSide | null;
  cancelReason: string | null;
  /** The renter shows these days at this address in "Find a dentist" (25 Dec 2026); the owner must allow it too. */
  shownInDirectory: boolean;
}

export type NewRentalProps = Omit<RentalProps, "id">;

export class ChairRental {
  private constructor(private props: RentalProps) {}

  /**
   * A new request. `rate` is the chair's current price for the unit (undefined: the chair is not rented that way).
   * Checks the minimum, that it starts in the future and within a year, and that the message has no contact details.
   */
  static request(input: {
    chairId: string;
    renterId: string;
    period: RentalPeriod;
    rate: ChairRateVersion | undefined;
    message: string;
    now: Date;
    /** The platform's commission now, frozen on the rental (basis points). */
    commissionBasisPoints?: number;
  }): NewRentalProps {
    const { period, rate, now } = input;
    if (!rate) throw new RentalPeriodError("UNIT_NOT_OFFERED");
    if (period.startsAt.getTime() <= now.getTime()) throw new RentalPeriodError("IN_THE_PAST");
    if (period.startsAt.getTime() > now.getTime() + MAX_DAYS_AHEAD * 86_400_000) throw new RentalPeriodError("TOO_FAR_AHEAD");
    if (period.quantity < rate.minimumUnits) throw new RentalMinimumError(rate.unit, rate.minimumUnits);
    const message = input.message.trim();
    if (containsContactDetails(message)) throw new RentalContactDetailsError();
    return {
      chairId: input.chairId,
      renterId: input.renterId,
      unit: period.unit,
      startsAt: period.startsAt,
      endsAt: period.endsAt,
      quantity: period.quantity,
      rateVersionId: rate.id,
      workWeek: period.workWeek,
      unitPriceMinor: rate.priceMinor,
      totalMinor: rate.priceMinor * period.quantity,
      commissionBasisPoints: input.commissionBasisPoints ?? 0,
      commissionMinor: commissionOf(rate.priceMinor * period.quantity, input.commissionBasisPoints ?? 0),
      currency: "EUR",
      taxIncluded: rate.taxIncluded,
      message,
      status: "PENDING",
      declineReason: null,
      autoDeclined: false,
      requestedAt: now,
      decidedAt: null,
      decidedById: null,
      cancelledAt: null,
      cancelledById: null,
      cancelledSide: null,
      cancelReason: null,
      shownInDirectory: true,
    };
  }

  static fromPersistence(props: RentalProps): ChairRental {
    return new ChairRental({ ...props });
  }

  get id(): string { return this.props.id; }
  get chairId(): string { return this.props.chairId; }
  get renterId(): string { return this.props.renterId; }
  get unit(): ChairRateUnit { return this.props.unit; }
  get startsAt(): Date { return this.props.startsAt; }
  get endsAt(): Date { return this.props.endsAt; }
  get quantity(): number { return this.props.quantity; }
  get workWeek(): OpeningDay[] | null { return this.props.workWeek; }
  get unitPriceMinor(): number { return this.props.unitPriceMinor; }
  get totalMinor(): number { return this.props.totalMinor; }
  get commissionMinor(): number { return this.props.commissionMinor; }
  get taxIncluded(): boolean { return this.props.taxIncluded; }
  get message(): string { return this.props.message; }
  get declineReason(): string | null { return this.props.declineReason; }
  get autoDeclined(): boolean { return this.props.autoDeclined; }
  get requestedAt(): Date { return this.props.requestedAt; }
  get decidedAt(): Date | null { return this.props.decidedAt; }

  /** The stored status, with a request that started unanswered shown as EXPIRED. */
  statusAt(now: Date): RentalStatus {
    if (this.props.status === "PENDING" && this.props.startsAt.getTime() <= now.getTime()) return "EXPIRED";
    return this.props.status;
  }

  /** Whether the two rentals share any working time. */
  overlaps(other: Timed, timeZone: string): boolean {
    return periodsOverlap(this.props, other, timeZone);
  }

  private assertPending(now: Date, action: string): void {
    const status = this.statusAt(now);
    if (status !== "PENDING") {
      if (status === "EXPIRED") this.expire();
      throw new RentalStateError(status, action);
    }
  }

  /** Marks a stale request EXPIRED (stored). Returns whether it changed. */
  expire(): boolean {
    if (this.props.status !== "PENDING") return false;
    this.props.status = "EXPIRED";
    return true;
  }

  accept(ownerId: string, now: Date): void {
    this.assertPending(now, "accepted");
    Object.assign(this.props, { status: "ACCEPTED", decidedAt: now, decidedById: ownerId, declineReason: null });
  }

  /** The owner declines (optional reason), or the platform does because an overlapping request was accepted. */
  decline(deciderId: string | null, now: Date, reason: string | null, automatic = false): void {
    this.assertPending(now, "declined");
    const clean = reason?.trim() || null;
    if (clean && containsContactDetails(clean)) throw new RentalContactDetailsError();
    Object.assign(this.props, { status: "DECLINED", decidedAt: now, decidedById: deciderId, declineReason: clean, autoDeclined: automatic });
  }

  /** Whether this side can still cancel: accepted and at least 48 hours before the start. */
  canCancel(now: Date): boolean {
    return this.props.status === "ACCEPTED" && now.getTime() <= cancelDeadline(this.props.startsAt).getTime();
  }

  /** Either side cancels an accepted rental, at least 48 hours before it starts; optional reason without contact details. */
  cancel(side: RentalSide, userId: string, now: Date, reason: string | null): void {
    if (this.props.status !== "ACCEPTED") throw new RentalStateError(this.statusAt(now), "cancelled");
    if (!this.canCancel(now)) throw new RentalCancelTooLateError(cancelDeadline(this.props.startsAt));
    const clean = reason?.trim() || null;
    if (clean && containsContactDetails(clean)) throw new RentalContactDetailsError();
    Object.assign(this.props, { status: "CANCELLED", cancelledAt: now, cancelledById: userId, cancelledSide: side, cancelReason: clean });
  }

  /**
   * The platform ends an accepted rental that has not ended yet, at any time (e.g. one side's account was suspended):
   * no side is recorded, so it never counts towards anyone's cancellation limit.
   */
  cancelByPlatform(actorId: string, now: Date): void {
    if (this.props.status !== "ACCEPTED" || this.props.endsAt.getTime() <= now.getTime()) throw new RentalStateError(this.statusAt(now), "cancelled");
    Object.assign(this.props, { status: "CANCELLED", cancelledAt: now, cancelledById: actorId, cancelledSide: null, cancelReason: null });
  }

  /** The renter takes back a request that is still waiting. */
  withdraw(now: Date): void {
    this.assertPending(now, "withdrawn");
    Object.assign(this.props, { status: "WITHDRAWN", decidedAt: now });
  }

  /** The renter chooses whether these days appear in "Find a dentist" (requests and accepted rentals). */
  setShownInDirectory(shown: boolean): void {
    if (this.props.status !== "PENDING" && this.props.status !== "ACCEPTED") throw new RentalStateError(this.props.status, "shown in Find a dentist");
    this.props.shownInDirectory = shown;
  }

  toSnapshot(): RentalProps {
    return { ...this.props };
  }
}
