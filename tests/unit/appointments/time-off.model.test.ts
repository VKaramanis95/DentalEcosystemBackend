import { describe, expect, it } from "vitest";
import { localTimeOff, timeOffSpan } from "@/modules/appointments/models/time-off.model";

const TZ = "Europe/Athens";

describe("time off", () => {
  it("covers whole days from the first day's start to the last day's end, or set hours", () => {
    expect(timeOffSpan({ startDate: "2027-01-12", endDate: "2027-01-14" }, TZ)).toEqual({ startsAt: new Date("2027-01-11T22:00:00Z"), endsAt: new Date("2027-01-14T22:00:00Z") });
    expect(timeOffSpan({ startDate: "2027-01-12", endDate: "2027-01-12", startTime: "14:00", endTime: "24:00" }, TZ)).toEqual({
      startsAt: new Date("2027-01-12T12:00:00Z"),
      endsAt: new Date("2027-01-12T22:00:00Z"),
    });
    // Summer time (UTC+3).
    expect(timeOffSpan({ startDate: "2027-07-01", endDate: "2027-07-01", startTime: "09:00", endTime: "13:00" }, TZ).startsAt).toEqual(new Date("2027-07-01T06:00:00Z"));
  });

  it("refuses spans that end before they start or last over a year", () => {
    expect(() => timeOffSpan({ startDate: "2027-01-12", endDate: "2027-01-12", startTime: "14:00", endTime: "10:00" }, TZ)).toThrow(expect.objectContaining({ code: "TIME_OFF_INVALID", details: { reason: "END_BEFORE_START" } }));
    expect(() => timeOffSpan({ startDate: "2027-01-01", endDate: "2028-03-01" }, TZ)).toThrow(expect.objectContaining({ details: { reason: "TOO_LONG" } }));
    expect(() => timeOffSpan({ startDate: "2027-01-12", endDate: "2027-01-12", startTime: "24:00", endTime: "24:00" }, TZ)).toThrow(expect.objectContaining({ details: { reason: "TIME" } }));
  });

  it("shows itself as entered", () => {
    const days = timeOffSpan({ startDate: "2027-01-12", endDate: "2027-01-14" }, TZ);
    expect(localTimeOff(days.startsAt, days.endsAt, TZ)).toEqual({ startDate: "2027-01-12", startTime: "00:00", endDate: "2027-01-14", endTime: "24:00", allDay: true });
    const hours = timeOffSpan({ startDate: "2027-01-12", endDate: "2027-01-12", startTime: "10:00", endTime: "12:30" }, TZ);
    expect(localTimeOff(hours.startsAt, hours.endsAt, TZ)).toEqual({ startDate: "2027-01-12", startTime: "10:00", endDate: "2027-01-12", endTime: "12:30", allDay: false });
  });
});
