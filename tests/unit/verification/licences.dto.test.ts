import { describe, expect, it } from "vitest";
import { LicenceDetailsRequest, ReviewLicenceRequest } from "@/modules/verification/dtos/licences.dto";

describe("licence DTOs", () => {
  it("accepts and trims licence details", () => {
    expect(LicenceDetailsRequest.parse({ registrationNumber: " 123 ", issuingBody: " Body ", country: " GR " })).toEqual({
      registrationNumber: "123",
      issuingBody: "Body",
      country: "GR",
    });
  });

  it("refuses empty or too long details", () => {
    expect(LicenceDetailsRequest.safeParse({ registrationNumber: "  ", issuingBody: "Body", country: "GR" }).success).toBe(false);
    expect(LicenceDetailsRequest.safeParse({ registrationNumber: "1".repeat(41), issuingBody: "Body", country: "GR" }).success).toBe(false);
    expect(LicenceDetailsRequest.safeParse({ registrationNumber: "1", issuingBody: "Body", country: "G" }).success).toBe(false);
  });

  it("needs a reason only for a rejection", () => {
    expect(ReviewLicenceRequest.safeParse({ decision: "VERIFIED" }).success).toBe(true);
    expect(ReviewLicenceRequest.safeParse({ decision: "REJECTED" }).success).toBe(false);
    expect(ReviewLicenceRequest.safeParse({ decision: "REJECTED", reason: "Wrong number" }).success).toBe(true);
    expect(ReviewLicenceRequest.safeParse({ decision: "PENDING" }).success).toBe(false);
  });
});
