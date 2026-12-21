import { describe, expect, it } from "vitest";
import { CreateRentalRequest, RentalListQuery } from "@/modules/rent-a-chair/dtos/rentals.dto";

describe("rental DTOs", () => {
  it("accepts one of the three period shapes and a default empty message", () => {
    expect(CreateRentalRequest.parse({ period: { unit: "HOUR", date: "2027-01-13", startHour: 9, endHour: 13 } })).toEqual({
      period: { unit: "HOUR", date: "2027-01-13", startHour: 9, endHour: 13 },
      message: "",
    });
    expect(CreateRentalRequest.safeParse({ period: { unit: "DAY", startDate: "2027-02-30", endDate: "2027-03-01" } }).success).toBe(false);
    expect(CreateRentalRequest.safeParse({ period: { unit: "CALENDAR_MONTH", startMonth: "2027-13", months: 1 } }).success).toBe(false);
    expect(CreateRentalRequest.safeParse({ period: { unit: "CALENDAR_MONTH", startMonth: "2027-02", months: 25 } }).success).toBe(false);
    expect(CreateRentalRequest.safeParse({ period: { unit: "HOUR", date: "2027-01-13", startHour: 9, endHour: 25 } }).success).toBe(false);
  });

  it("reads statuses as a comma-separated list", () => {
    expect(RentalListQuery.parse({ status: "PENDING, ACCEPTED" }).status).toEqual(["PENDING", "ACCEPTED"]);
    expect(RentalListQuery.parse({}).status).toEqual([]);
    expect(RentalListQuery.safeParse({ status: "BOOKED" }).success).toBe(false);
  });
});
