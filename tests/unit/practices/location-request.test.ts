import { describe, expect, it } from "vitest";
import { LocationRequest } from "@/modules/practices";

const address = { addressLine1: "Ηλία Βενέζη 1", postalCode: "12461", municipality: "Χαϊδάρι", chairCount: 1 };

describe("LocationRequest (29 Dec 2026)", () => {
  it("wants the area in Greek letters", () => {
    expect(LocationRequest.safeParse(address).success).toBe(true);
    const latin = LocationRequest.safeParse({ ...address, municipality: "Chaidari" });
    expect(latin.success).toBe(false);
    expect(latin.error?.issues[0]?.message).toMatch(/Greek letters/);
  });
});
