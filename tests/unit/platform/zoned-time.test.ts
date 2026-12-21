import { describe, expect, it } from "vitest";
import { addDays, addMonths, daysBetween, zonedDate, zonedToUtc } from "@/platform/utils/zoned-time";

const ATHENS = "Europe/Athens";

describe("zoned time (Europe/Athens)", () => {
  it("turns local wall-clock time into UTC in winter (UTC+2) and summer (UTC+3)", () => {
    expect(zonedToUtc("2027-01-12", 9 * 60, ATHENS).toISOString()).toBe("2027-01-12T07:00:00.000Z");
    expect(zonedToUtc("2027-07-01", 9 * 60, ATHENS).toISOString()).toBe("2027-07-01T06:00:00.000Z");
    expect(zonedToUtc("2027-02-01", 0, ATHENS).toISOString()).toBe("2027-01-31T22:00:00.000Z");
    expect(zonedToUtc("2027-01-12", 24 * 60, ATHENS).toISOString()).toBe("2027-01-12T22:00:00.000Z");
  });

  it("handles the daylight-saving changes", () => {
    // 28 March 2027: 03:00 → 04:00; 03:30 does not exist and moves forward by the gap.
    expect(zonedToUtc("2027-03-28", 2 * 60, ATHENS).toISOString()).toBe("2027-03-28T00:00:00.000Z");
    expect(zonedToUtc("2027-03-28", 5 * 60, ATHENS).toISOString()).toBe("2027-03-28T02:00:00.000Z");
    expect(zonedToUtc("2027-03-29", 0, ATHENS).getTime() - zonedToUtc("2027-03-28", 0, ATHENS).getTime()).toBe(23 * 3_600_000);
    // 31 October 2027: 04:00 → 03:00, a 25-hour day.
    expect(zonedToUtc("2027-11-01", 0, ATHENS).getTime() - zonedToUtc("2027-10-31", 0, ATHENS).getTime()).toBe(25 * 3_600_000);
  });

  it("does calendar arithmetic on local dates", () => {
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
    expect(daysBetween("2027-01-12", "2027-01-14")).toBe(2);
    expect(addMonths("2027-11", 3)).toBe("2028-02-01");
    expect(zonedDate(new Date("2027-01-31T22:30:00Z"), ATHENS)).toBe("2027-02-01");
  });
});
