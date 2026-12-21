import { addDays, addMonths, daysBetween, zonedToUtc } from "@/platform/utils/zoned-time";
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

export interface RentalPeriod {
  unit: ChairRateUnit;
  startsAt: Date;
  endsAt: Date;
  quantity: number;
}

/** Turns the chosen period into UTC instants and a quantity; checks its shape (not the minimum or the dates' future). */
export function toRentalPeriod(input: RentalPeriodInput, timeZone: string): RentalPeriod {
  switch (input.unit) {
    case "HOUR": {
      if (input.endHour <= input.startHour) throw new RentalPeriodError("END_BEFORE_START");
      return {
        unit: "HOUR",
        startsAt: zonedToUtc(input.date, input.startHour * 60, timeZone),
        endsAt: zonedToUtc(input.date, input.endHour * 60, timeZone),
        quantity: input.endHour - input.startHour,
      };
    }
    case "DAY": {
      const days = daysBetween(input.startDate, input.endDate) + 1;
      if (days < 1) throw new RentalPeriodError("END_BEFORE_START");
      if (days > MAX_RENTAL_DAYS) throw new RentalPeriodError("TOO_LONG");
      return {
        unit: "DAY",
        startsAt: zonedToUtc(input.startDate, 0, timeZone),
        endsAt: zonedToUtc(addDays(input.endDate, 1), 0, timeZone),
        quantity: days,
      };
    }
    case "CALENDAR_MONTH": {
      return {
        unit: "CALENDAR_MONTH",
        startsAt: zonedToUtc(addMonths(input.startMonth, 0), 0, timeZone),
        endsAt: zonedToUtc(addMonths(input.startMonth, input.months), 0, timeZone),
        quantity: input.months,
      };
    }
  }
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
  unitPriceMinor: number;
  totalMinor: number;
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
      unitPriceMinor: rate.priceMinor,
      totalMinor: rate.priceMinor * period.quantity,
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
  get unitPriceMinor(): number { return this.props.unitPriceMinor; }
  get totalMinor(): number { return this.props.totalMinor; }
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

  /** Whether the two periods share any time. */
  overlaps(other: { startsAt: Date; endsAt: Date }): boolean {
    return this.props.startsAt.getTime() < other.endsAt.getTime() && other.startsAt.getTime() < this.props.endsAt.getTime();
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

  /** The renter takes back a request that is still waiting. */
  withdraw(now: Date): void {
    this.assertPending(now, "withdrawn");
    Object.assign(this.props, { status: "WITHDRAWN", decidedAt: now });
  }

  toSnapshot(): RentalProps {
    return { ...this.props };
  }
}
