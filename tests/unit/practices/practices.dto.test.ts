import { describe, expect, it } from "vitest";
import { CreateClinicRequest, DecidePracticeRequest, LocationRequest, ReviewLocationRequest } from "@/modules/practices/dtos/practices.dto";

const address = { addressLine1: "Κηφισίας 10", postalCode: "151 25", municipality: "Μαρούσι", chairCount: 2 };

describe("practice DTOs", () => {
  it("accepts a Greek address with optional fields", () => {
    expect(LocationRequest.safeParse(address).success).toBe(true);
    expect(LocationRequest.safeParse({ ...address, phone: "", label: null, addressLine2: "2ος όροφος" }).success).toBe(true);
  });

  it("refuses bad postal codes, phones and empty lines", () => {
    expect(LocationRequest.safeParse({ ...address, postalCode: "1512" }).success).toBe(false);
    expect(LocationRequest.safeParse({ ...address, phone: "12" }).success).toBe(false);
    expect(LocationRequest.safeParse({ ...address, addressLine1: "  " }).success).toBe(false);
    expect(LocationRequest.safeParse({ ...address, municipality: "" }).success).toBe(false);
  });

  it("needs a clinic name and an address to create a clinic", () => {
    expect(CreateClinicRequest.safeParse({ publicName: "Smile", location: address }).success).toBe(true);
    expect(CreateClinicRequest.safeParse({ publicName: "S", location: address }).success).toBe(false);
    expect(CreateClinicRequest.safeParse({ publicName: "Smile" }).success).toBe(false);
  });

  it("checks review and request decisions", () => {
    expect(ReviewLocationRequest.safeParse({ decision: "APPROVED" }).success).toBe(true);
    expect(ReviewLocationRequest.safeParse({ decision: "REJECTED" }).success).toBe(false);
    expect(ReviewLocationRequest.safeParse({ decision: "REJECTED", reason: "Λάθος διεύθυνση" }).success).toBe(true);
    expect(DecidePracticeRequest.safeParse({ decision: "REVOKED" }).success).toBe(false);
  });
});
