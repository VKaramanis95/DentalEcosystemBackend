import { describe, expect, it } from "vitest";
import { CreateChairRequest, ReviewChairRequest, SetChairRatesRequest } from "@/modules/rent-a-chair/dtos/chairs.dto";

describe("chair DTOs", () => {
  it("needs a name and a 20+ character description to start a draft, and fills the rest with defaults", () => {
    const description = "Bright surgery with full suction.";
    expect(CreateChairRequest.parse({ code: " Chair 1 ", description: ` ${description} ` })).toEqual({ code: "Chair 1", description, conditions: "", exclusions: "", facilities: [], rates: [] });
    expect(CreateChairRequest.safeParse({ code: "Chair 1" }).success).toBe(false);
    expect(CreateChairRequest.safeParse({ code: "Chair 1", description: "Too short text" }).success).toBe(false);
    expect(CreateChairRequest.safeParse({ code: "", description }).success).toBe(false);
    expect(CreateChairRequest.safeParse({ code: "x".repeat(41) }).success).toBe(false);
  });

  it("checks facilities: known codes, once each, and a price for extras", () => {
    const ok = CreateChairRequest.parse({ code: "A", description: "Bright surgery with full suction.", facilities: [{ code: "SUCTION", availability: "INCLUDED", extraPriceMinor: 200 }, { code: "PARKING", availability: "EXTRA", extraPriceMinor: 500 }] });
    expect(ok.facilities).toEqual([
      { code: "SUCTION", availability: "INCLUDED", extraPriceMinor: null },
      { code: "PARKING", availability: "EXTRA", extraPriceMinor: 500 },
    ]);
    expect(CreateChairRequest.safeParse({ code: "A", facilities: [{ code: "PARKING", availability: "EXTRA" }] }).success).toBe(false);
    expect(CreateChairRequest.safeParse({ code: "A", facilities: [{ code: "LASER", availability: "INCLUDED" }] }).success).toBe(false);
    expect(CreateChairRequest.safeParse({ code: "A", facilities: [{ code: "SUCTION", availability: "INCLUDED" }, { code: "SUCTION", availability: "INCLUDED" }] }).success).toBe(false);
  });

  it("checks prices: whole cents above zero, one per unit", () => {
    expect(SetChairRatesRequest.parse({ rates: [{ unit: "DAY", priceMinor: 8000 }] }).rates[0]).toEqual({ unit: "DAY", priceMinor: 8000, minimumUnits: 1, taxIncluded: true });
    expect(SetChairRatesRequest.parse({ rates: [{ unit: "HOUR", priceMinor: 2500, minimumUnits: 2 }] }).rates[0]).toMatchObject({ minimumUnits: 2 });
    expect(SetChairRatesRequest.safeParse({ rates: [] }).success).toBe(true);
    expect(SetChairRatesRequest.safeParse({ rates: [{ unit: "DAY", priceMinor: 0 }] }).success).toBe(false);
    expect(SetChairRatesRequest.safeParse({ rates: [{ unit: "DAY", priceMinor: 80.5 }] }).success).toBe(false);
    expect(SetChairRatesRequest.safeParse({ rates: [{ unit: "DAY", priceMinor: 8000 }, { unit: "DAY", priceMinor: 9000 }] }).success).toBe(false);
    expect(SetChairRatesRequest.safeParse({ rates: [{ unit: "WEEK", priceMinor: 8000 }] }).success).toBe(false);
  });

  it("needs a reason to reject", () => {
    expect(ReviewChairRequest.safeParse({ decision: "APPROVED" }).success).toBe(true);
    expect(ReviewChairRequest.safeParse({ decision: "REJECTED" }).success).toBe(false);
    expect(ReviewChairRequest.safeParse({ decision: "REJECTED", reason: "Add the room size" }).success).toBe(true);
  });
});

describe("chair search query", () => {
  it("splits facilities, checks codes and coerces numbers", async () => {
    const { ChairSearchQuery } = await import("@/modules/rent-a-chair/dtos/chairs.dto");
    expect(ChairSearchQuery.parse({ facilities: "SUCTION, PARKING", unit: "DAY", maxPriceMinor: "9000" })).toMatchObject({
      facilities: ["SUCTION", "PARKING"], unit: "DAY", maxPriceMinor: 9000, page: 1,
    });
    expect(ChairSearchQuery.parse({})).toMatchObject({ facilities: [], sort: "newest" });
    expect(ChairSearchQuery.parse({ maxPriceMinor: "5000", priceUnit: "HOUR", sort: "price" })).toMatchObject({ maxPriceMinor: 5000, priceUnit: "HOUR", sort: "price" });
    expect(ChairSearchQuery.safeParse({ sort: "cheapest" }).success).toBe(false);
    expect(ChairSearchQuery.safeParse({ facilities: "LASER" }).success).toBe(false);
    expect(ChairSearchQuery.safeParse({ maxPriceMinor: "0" }).success).toBe(false);
  });
});
