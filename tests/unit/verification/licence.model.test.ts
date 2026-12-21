import { describe, expect, it } from "vitest";
import { Licence, normalizeLicenceDetails } from "@/modules/verification/models/licence.model";

const NOW = new Date("2026-12-18T10:00:00.000Z");
const LATER = new Date("2026-12-19T10:00:00.000Z");

function pending(): Licence {
  return Licence.fromPersistence({
    ...Licence.newSubmission("user-1", { registrationNumber: "12345", issuingBody: "Dental Association of Attica", country: "GR" }, NOW),
    id: "licence-1",
    createdAt: NOW,
    updatedAt: NOW,
  });
}

describe("Licence model", () => {
  it("normalizes the details: trims, collapses spaces, upper-cases a two-letter country", () => {
    expect(normalizeLicenceDetails({ registrationNumber: "  12  345 ", issuingBody: " Dental   Association ", country: "gr" })).toEqual({
      registrationNumber: "12 345",
      issuingBody: "Dental Association",
      country: "GR",
    });
    expect(normalizeLicenceDetails({ registrationNumber: "1", issuingBody: "Body", country: " Cyprus " }).country).toBe("Cyprus");
  });

  it("starts a new submission PENDING with no review", () => {
    const licence = pending();
    expect(licence.status).toBe("PENDING");
    expect(licence.isPending()).toBe(true);
    expect(licence.reviewedAt).toBeNull();
    expect(licence.rejectionReason).toBeNull();
  });

  it("lets the owner correct a PENDING licence and moves the submission time", () => {
    const licence = pending();
    licence.correct({ registrationNumber: "999", issuingBody: "Another body", country: "cy" }, LATER);
    expect(licence.registrationNumber).toBe("999");
    expect(licence.country).toBe("CY");
    expect(licence.submittedAt).toEqual(LATER);
  });

  it("approves a PENDING licence once", () => {
    const licence = pending();
    licence.review("VERIFIED", "admin-1", LATER, "ignored");
    expect(licence.status).toBe("VERIFIED");
    expect(licence.reviewedById).toBe("admin-1");
    expect(licence.reviewedAt).toEqual(LATER);
    expect(licence.rejectionReason).toBeNull();
    expect(() => licence.review("REJECTED", "admin-1", LATER, "late")).toThrow(expect.objectContaining({ code: "LICENCE_NOT_PENDING" }));
  });

  it("rejects only with a reason", () => {
    const licence = pending();
    expect(() => licence.review("REJECTED", "admin-1", LATER, "   ")).toThrow(expect.objectContaining({ code: "REJECTION_REASON_REQUIRED" }));
    licence.review("REJECTED", "admin-1", LATER, "  Number not found in the register ");
    expect(licence.status).toBe("REJECTED");
    expect(licence.rejectionReason).toBe("Number not found in the register");
    expect(licence.needsNewSubmission()).toBe(true);
  });

  it("refuses to correct a verified or rejected licence", () => {
    const verified = pending();
    verified.review("VERIFIED", "admin-1", LATER);
    expect(() => verified.correct({ registrationNumber: "1", issuingBody: "Body", country: "GR" }, LATER)).toThrow(
      expect.objectContaining({ code: "LICENCE_ALREADY_VERIFIED" }),
    );
    const rejected = pending();
    rejected.review("REJECTED", "admin-1", LATER, "Wrong body");
    expect(() => rejected.correct({ registrationNumber: "1", issuingBody: "Body", country: "GR" }, LATER)).toThrow(
      expect.objectContaining({ code: "LICENCE_NOT_PENDING" }),
    );
  });
});
