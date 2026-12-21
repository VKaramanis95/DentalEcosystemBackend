import { describe, expect, it } from "vitest";
import { Location, PracticeLink, isValidGreekPostalCode, normalizeLocationInput } from "@/modules/practices/models/practice.model";

const NOW = new Date("2026-12-19T10:00:00.000Z");
const LATER = new Date("2026-12-20T10:00:00.000Z");
const address = { addressLine1: " Λεωφ.  Κηφισίας 10 ", postalCode: "151 25", municipality: " Μαρούσι ", label: "", phone: " +30 210 1234567 ", chairCount: 2 };

const location = () => Location.fromPersistence({ ...Location.newLocation(address, NOW), id: "loc-1", organizationId: "org-1", createdAt: NOW, updatedAt: NOW });
const approved = () => {
  const item = location();
  item.review("APPROVED", "admin-1", NOW);
  return item;
};

describe("practice models", () => {
  it("normalizes an address and checks Greek postal codes", () => {
    expect(normalizeLocationInput(address)).toEqual({
      label: null, addressLine1: "Λεωφ. Κηφισίας 10", addressLine2: null, postalCode: "15125", municipality: "Μαρούσι", phone: "+30 210 1234567", chairCount: 2,
    });
    expect(isValidGreekPostalCode("151 25")).toBe(true);
    expect(isValidGreekPostalCode("1512")).toBe(false);
    expect(isValidGreekPostalCode("ABCDE")).toBe(false);
  });

  it("starts a new address PENDING in Greece", () => {
    expect(location()).toMatchObject({ reviewState: "PENDING", countryCode: "GR", timezone: "Europe/Athens" });
    expect(location().isApproved()).toBe(false);
  });

  it("sends a moved address back to review but not a phone or label change", () => {
    const item = approved();
    expect(item.edit({ ...address, phone: "2101111111", label: "Κέντρο" }, LATER)).toBe(false);
    expect(item.reviewState).toBe("APPROVED");
    expect(item.edit({ ...address, addressLine1: "Αγίου Κωνσταντίνου 2" }, LATER)).toBe(true);
    expect(item).toMatchObject({ reviewState: "PENDING", reviewedAt: null, submittedAt: LATER });
  });

  it("sends an address back to review when it declares more chairs, not fewer", () => {
    const item = approved();
    expect(item.edit({ ...address, chairCount: 1 }, LATER)).toBe(false);
    expect(item).toMatchObject({ reviewState: "APPROVED", chairCount: 1 });
    expect(item.edit({ ...address, chairCount: 3 }, LATER)).toBe(true);
    expect(item).toMatchObject({ reviewState: "PENDING", chairCount: 3 });
  });

  it("is public only while approved and active, and keeps its review state when deactivated", () => {
    const item = approved();
    expect(item.isPublic()).toBe(true);
    expect(item.deactivate(LATER)).toBe(true);
    expect(item.deactivate(LATER)).toBe(false);
    expect(item).toMatchObject({ active: false, deactivatedAt: LATER, reviewState: "APPROVED" });
    expect(item.isPublic()).toBe(false);
    expect(item.reactivate()).toBe(true);
    expect(item).toMatchObject({ active: true, deactivatedAt: null });
    expect(location().isPublic()).toBe(false);
  });

  it("resubmits a rejected address on any edit", () => {
    const item = location();
    item.review("REJECTED", "admin-1", NOW, "Ο αριθμός δεν βρέθηκε");
    expect(item.rejectionReason).toBe("Ο αριθμός δεν βρέθηκε");
    expect(item.edit({ ...address, phone: "2109999999" }, LATER)).toBe(true);
    expect(item).toMatchObject({ reviewState: "PENDING", rejectionReason: null });
  });

  it("reviews a PENDING address once and rejects only with a reason", () => {
    const item = location();
    expect(() => item.review("REJECTED", "admin-1", NOW, " ")).toThrow(expect.objectContaining({ code: "REJECTION_REASON_REQUIRED" }));
    item.review("APPROVED", "admin-1", NOW);
    expect(item.isApproved()).toBe(true);
    expect(() => item.review("REJECTED", "admin-1", NOW, "late")).toThrow(expect.objectContaining({ code: "LOCATION_NOT_PENDING" }));
  });

  it("approves the owner's own link and lets associates request, be decided, leave or be revoked", () => {
    expect(PracticeLink.owned("d1", "loc-1", NOW)).toMatchObject({ source: "OWNED", approvalState: "APPROVED" });
    const link = PracticeLink.fromPersistence({ ...PracticeLink.request("d2", "loc-1", NOW), id: "link-1", createdAt: NOW, updatedAt: NOW });
    expect(link.approvalState).toBe("PENDING");
    expect(() => link.reopen(NOW)).toThrow(expect.objectContaining({ code: "CONFLICT" }));
    expect(() => link.end(false, "owner", NOW)).toThrow(expect.objectContaining({ code: "CONFLICT" }));
    link.decide("APPROVED", "owner", LATER);
    expect(link).toMatchObject({ approvalState: "APPROVED", decidedById: "owner" });
    expect(() => link.decide("DECLINED", "owner", LATER)).toThrow(expect.objectContaining({ code: "PRACTICE_REQUEST_CLOSED" }));
    link.end(false, "owner", LATER);
    expect(link.approvalState).toBe("REVOKED");
    link.reopen(LATER);
    expect(link.approvalState).toBe("PENDING");
    link.end(true, "d2", LATER);
    expect(link.approvalState).toBe("WITHDRAWN");
  });

  it("never ends the owner's own link", () => {
    const own = PracticeLink.fromPersistence({ ...PracticeLink.owned("d1", "loc-1", NOW), id: "link-1", createdAt: NOW, updatedAt: NOW });
    expect(() => own.end(true, "d1", NOW)).toThrow(expect.objectContaining({ code: "CONFLICT" }));
  });
});
