import { describe, expect, it } from "vitest";
import { ChairRental, toRentalPeriod, type NewRentalProps } from "@/modules/rent-a-chair/models/rental.model";
import type { ChairRateVersion } from "@/modules/rent-a-chair/models/chair.model";

const ATHENS = "Europe/Athens";
const NOW = new Date("2027-01-05T10:00:00.000Z");
const LATER = new Date("2027-01-06T10:00:00.000Z");
const rate = (unit: ChairRateVersion["unit"], priceMinor: number, minimumUnits = 1): ChairRateVersion => ({
  id: `rate-${unit}`, unit, active: true, priceMinor, currency: "EUR", minimumUnits, taxIncluded: true, effectiveFrom: NOW,
  });
const days = toRentalPeriod({ unit: "DAY", startDate: "2027-01-12", endDate: "2027-01-14" }, ATHENS);
const asRental = (props: NewRentalProps, id = "r1") => ChairRental.fromPersistence({ ...props, id });
const request = (overrides: Partial<Parameters<typeof ChairRental.request>[0]> = {}) =>
  ChairRental.request({ chairId: "c1", renterId: "u2", period: days, rate: rate("DAY", 8000), message: " Endo work, own microscope. ", now: NOW, ...overrides });

describe("rental period", () => {
  it("builds whole hours of one day, whole days and whole months in local time", () => {
    const hours = toRentalPeriod({ unit: "HOUR", date: "2027-01-13", startHour: 9, endHour: 13 }, ATHENS);
    expect(hours).toMatchObject({ unit: "HOUR", quantity: 4 });
    expect(hours.startsAt.toISOString()).toBe("2027-01-13T07:00:00.000Z");
    expect(hours.endsAt.toISOString()).toBe("2027-01-13T11:00:00.000Z");

    expect(days).toMatchObject({ unit: "DAY", quantity: 3 });
    expect(days.startsAt.toISOString()).toBe("2027-01-11T22:00:00.000Z");
    expect(days.endsAt.toISOString()).toBe("2027-01-14T22:00:00.000Z");

    const months = toRentalPeriod({ unit: "CALENDAR_MONTH", startMonth: "2027-02", months: 2 }, ATHENS);
    expect(months).toMatchObject({ quantity: 2 });
    expect(months.startsAt.toISOString()).toBe("2027-01-31T22:00:00.000Z");
    expect(months.endsAt.toISOString()).toBe("2027-03-31T21:00:00.000Z");
  });

  it("refuses an end before the start and over-long day rentals", () => {
    expect(() => toRentalPeriod({ unit: "HOUR", date: "2027-01-13", startHour: 13, endHour: 13 }, ATHENS)).toThrow(expect.objectContaining({ code: "RENTAL_PERIOD", details: { reason: "END_BEFORE_START" } }));
    expect(() => toRentalPeriod({ unit: "DAY", startDate: "2027-01-14", endDate: "2027-01-12" }, ATHENS)).toThrow(expect.objectContaining({ details: { reason: "END_BEFORE_START" } }));
    expect(() => toRentalPeriod({ unit: "DAY", startDate: "2027-01-01", endDate: "2028-01-02" }, ATHENS)).toThrow(expect.objectContaining({ details: { reason: "TOO_LONG" } }));
  });
});

describe("ChairRental", () => {
  it("freezes the current price and trims the message", () => {
    expect(request()).toMatchObject({ status: "PENDING", quantity: 3, unitPriceMinor: 8000, totalMinor: 24000, rateVersionId: "rate-DAY", message: "Endo work, own microscope." });
  });

  it("checks the unit, the minimum, the start and the message", () => {
    expect(() => request({ rate: undefined })).toThrow(expect.objectContaining({ code: "RENTAL_PERIOD", details: { reason: "UNIT_NOT_OFFERED" } }));
    expect(() => request({ rate: rate("DAY", 8000, 5) })).toThrow(expect.objectContaining({ code: "RENTAL_MINIMUM", details: { unit: "DAY", minimum: 5 } }));
    expect(() => request({ now: new Date("2027-01-12T00:00:00Z") })).toThrow(expect.objectContaining({ details: { reason: "IN_THE_PAST" } }));
    expect(() => request({ now: new Date("2025-12-01T00:00:00Z") })).toThrow(expect.objectContaining({ details: { reason: "TOO_FAR_AHEAD" } }));
    expect(() => request({ message: "Call me on 6912345678" })).toThrow(expect.objectContaining({ code: "RENTAL_CONTACT_DETAILS" }));
  });

  it("is accepted, declined or withdrawn only while it waits", () => {
    const accepted = asRental(request());
    accepted.accept("u1", LATER);
    expect(accepted.toSnapshot()).toMatchObject({ status: "ACCEPTED", decidedById: "u1", decidedAt: LATER });
    expect(() => accepted.withdraw(LATER)).toThrow(expect.objectContaining({ code: "RENTAL_STATE", details: { status: "ACCEPTED" } }));

    const declined = asRental(request());
    declined.decline("u1", LATER, "  Fully booked that week ");
    expect(declined.toSnapshot()).toMatchObject({ status: "DECLINED", declineReason: "Fully booked that week", autoDeclined: false });
    expect(() => asRental(request()).decline("u1", LATER, "email me at a@b.gr")).toThrow(expect.objectContaining({ code: "RENTAL_CONTACT_DETAILS" }));

    const auto = asRental(request());
    auto.decline(null, LATER, null, true);
    expect(auto.toSnapshot()).toMatchObject({ status: "DECLINED", autoDeclined: true, decidedById: null });

    const withdrawn = asRental(request());
    withdrawn.withdraw(LATER);
    expect(withdrawn.toSnapshot().status).toBe("WITHDRAWN");
  });

  it("expires once it starts unanswered", () => {
    const rental = asRental(request());
    const started = new Date("2027-01-12T08:00:00Z");
    expect(rental.statusAt(LATER)).toBe("PENDING");
    expect(rental.statusAt(started)).toBe("EXPIRED");
    expect(() => rental.accept("u1", started)).toThrow(expect.objectContaining({ code: "RENTAL_STATE", details: { status: "EXPIRED" } }));
    expect(rental.toSnapshot().status).toBe("EXPIRED");
  });

  it("knows when two periods share time (end is exclusive)", () => {
    const rental = asRental(request());
    const next = toRentalPeriod({ unit: "DAY", startDate: "2027-01-15", endDate: "2027-01-16" }, ATHENS);
    const inside = toRentalPeriod({ unit: "HOUR", date: "2027-01-14", startHour: 9, endHour: 10 }, ATHENS);
    expect(rental.overlaps(next, ATHENS)).toBe(false);
    expect(rental.overlaps(inside, ATHENS)).toBe(true);
  });
});
