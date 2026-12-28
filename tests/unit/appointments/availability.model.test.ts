import { describe, expect, it } from "vitest";
import { bookingRange, freeSlots, ownWindows, rentedWindows, slotsByDate } from "@/modules/appointments/models/availability.model";

const TZ = "Europe/Athens";
const at = (iso: string) => new Date(iso).getTime();
const NOW = new Date("2027-01-11T06:00:00.000Z"); // Monday 08:00 in Athens

describe("availability", () => {
  it("turns weekly hours into windows on each date (Athens time) and rentals into their blocks", () => {
    // 2027-01-12 is a Tuesday (weekday 2): 09:00–14:00 and 17:00–20:00 local = 07:00–12:00 and 15:00–18:00 UTC.
    const week = [{ weekday: 2, intervals: [{ opensAt: 540, closesAt: 840 }, { opensAt: 1020, closesAt: 1200 }] }];
    expect(ownWindows(week, ["2027-01-11", "2027-01-12"], TZ)).toEqual([
      { startsAt: at("2027-01-12T07:00:00Z"), endsAt: at("2027-01-12T12:00:00Z"), rentalId: null },
      { startsAt: at("2027-01-12T15:00:00Z"), endsAt: at("2027-01-12T18:00:00Z"), rentalId: null },
    ]);
    expect(rentedWindows([{ rentalId: "r1", startsAt: new Date("2027-01-13T07:00:00Z"), endsAt: new Date("2027-01-13T13:00:00Z") }])).toEqual([
      { startsAt: at("2027-01-13T07:00:00Z"), endsAt: at("2027-01-13T13:00:00Z"), rentalId: "r1" },
    ]);
  });

  it("offers 15-minute steps that fit, skips busy times, keeps 2 hours' notice and 8 weeks ahead", () => {
    const windows = [{ startsAt: at("2027-01-11T07:00:00Z"), endsAt: at("2027-01-11T09:30:00Z"), rentalId: null }];
    const busy = [{ startsAt: at("2027-01-11T08:15:00Z"), endsAt: at("2027-01-11T08:45:00Z") }];
    const slots = freeSlots(windows, busy, 30, bookingRange(NOW)).map((slot) => new Date(slot.startsAt).toISOString().slice(11, 16));
    // Notice: nothing before 08:00 UTC (10:00 local). 08:00–08:30 and 08:30 clash with 08:15–08:45; 09:15 would end after 09:30.
    expect(slots).toEqual(["08:45", "09:00"]);
    const far = [{ startsAt: at("2027-03-20T07:00:00Z"), endsAt: at("2027-03-20T09:00:00Z"), rentalId: null }];
    expect(freeSlots(far, [], 30, bookingRange(NOW))).toEqual([]);
  });

  it("lists every asked date with its local start times", () => {
    const slots = [{ startsAt: at("2027-01-12T07:00:00Z"), rentalId: null }, { startsAt: at("2027-01-12T07:15:00Z"), rentalId: null }];
    expect(slotsByDate(slots, ["2027-01-12", "2027-01-13"], TZ)).toEqual([
      { date: "2027-01-12", times: ["09:00", "09:15"] },
      { date: "2027-01-13", times: [] },
    ]);
  });
});
