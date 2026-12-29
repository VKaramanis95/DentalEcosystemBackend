import { beforeEach, describe, expect, it } from "vitest";
import { PracticesService } from "@/modules/practices/services/practices.service";
import { LocationDetailsService } from "@/modules/practices/services/location-details.service";
import type { LocationDetailsRepository } from "@/modules/practices/repositories/location-details.repository";
import { insideHours, isoWeekday, normalizeOpeningHours, normalizeServices, parseClock, type LocationServiceInput, type LocationServiceItem, type OpeningDay } from "@/modules/practices/models/location-details.model";
import { OpeningHoursRequest, toOpeningDays, toOpeningHoursResponse } from "@/modules/practices/dtos/location-details.dto";
import { FakeAudit, InMemoryPracticesRepository, fakeTransactionRunner } from "../../helpers/fakes";
import { buildUser } from "../../helpers/users";

const verified = (id: string) => buildUser({ id, accountType: "DENTIST", verificationStatus: "VERIFIED" });
const owner = verified("11111111-1111-4111-8111-111111111111");
const other = verified("22222222-2222-4222-8222-222222222222");
const clinic = { publicName: "Smile Clinic", legalName: "Smile IKE", location: { addressLine1: "Κηφισίας 10", postalCode: "15125", municipality: "Μαρούσι", chairCount: 2 } };
const at = (opens: string, closes: string) => ({ opensAt: parseClock(opens)!, closesAt: parseClock(closes)! });

class InMemoryDetails implements LocationDetailsRepository {
  hours = new Map<string, OpeningDay[]>();
  services = new Map<string, LocationServiceItem[]>();
  async getOpeningHours(id: string) {
    return this.hours.get(id) ?? [];
  }
  async replaceOpeningHours(id: string, days: OpeningDay[]) {
    this.hours.set(id, days);
  }
  async getServices(id: string) {
    return this.services.get(id) ?? [];
  }
  async replaceServices(id: string, items: LocationServiceInput[]) {
    this.services.set(id, items.map((item, position) => ({ ...item, id: `00000000-0000-4000-8000-00000000000${position}`, position, currency: "EUR" as const })));
  }
  async getDentistServices(userId: string) {
    return this.getServices(`dentist:${userId}`);
  }
  async replaceDentistServices(userId: string, items: LocationServiceInput[]) {
    return this.replaceServices(`dentist:${userId}`, items);
  }
  specialties = new Map<string, string>();
  async dentistSpecialty(userId: string) {
    return this.specialties.get(userId) ?? null;
  }
}

describe("opening hours rules", () => {
  it("keeps up to two sorted intervals a day and drops closed days", () => {
    const week = normalizeOpeningHours([
      { weekday: 3, intervals: [at("17:00", "21:00"), at("09:00", "14:00")] },
      { weekday: 1, intervals: [at("09:00", "24:00")] },
      { weekday: 7, intervals: [] },
    ]);
    expect(week).toEqual([
      { weekday: 1, intervals: [{ opensAt: 540, closesAt: 1440 }] },
      { weekday: 3, intervals: [{ opensAt: 540, closesAt: 840 }, { opensAt: 1020, closesAt: 1260 }] },
    ]);
  });

  it.each([
    [[{ weekday: 8, intervals: [] }], "WEEKDAY"],
    [[{ weekday: 2, intervals: [] }, { weekday: 2, intervals: [] }], "DUPLICATE_DAY"],
    [[{ weekday: 2, intervals: [at("08:00", "09:00"), at("10:00", "11:00"), at("12:00", "13:00")] }], "TOO_MANY_INTERVALS"],
    [[{ weekday: 2, intervals: [at("09:00", "09:00")] }], "ORDER"],
    [[{ weekday: 2, intervals: [at("09:07", "10:00")] }], "STEP"],
    [[{ weekday: 2, intervals: [at("09:00", "14:00"), at("13:00", "18:00")] }], "OVERLAP"],
    [[{ weekday: 2, intervals: [{ opensAt: -1, closesAt: 600 }] }], "TIME"],
  ])("rejects %j as %s", (days, reason) => {
    expect(() => normalizeOpeningHours(days as OpeningDay[])).toThrowError(expect.objectContaining({ code: "OPENING_HOURS_INVALID", details: expect.objectContaining({ reason }) }));
  });

  it("reads and writes HH:MM", () => {
    const body = OpeningHoursRequest.parse({ days: [{ weekday: 5, intervals: [{ opens: "09:30", closes: "24:00" }] }] });
    expect(toOpeningDays(body)).toEqual([{ weekday: 5, intervals: [{ opensAt: 570, closesAt: 1440 }] }]);
    expect(toOpeningHoursResponse({ timezone: "Europe/Athens", days: toOpeningDays(body) }).days[0]?.intervals[0]).toEqual({ opens: "09:30", closes: "24:00" });
    expect(OpeningHoursRequest.safeParse({ days: [{ weekday: 5, intervals: [{ opens: "9:30", closes: "12:00" }] }] }).success).toBe(false);
  });
});

describe("services rules", () => {
  const custom = (customName: string, durationMinutes = 30): LocationServiceInput => ({ code: null, customName, durationMinutes, priceFromMinor: null, priceVisibility: "PUBLIC" });

  it("accepts catalogue and custom services and tidies names", () => {
    expect(normalizeServices([{ code: "CLEANING", customName: "ignored", durationMinutes: 45, priceFromMinor: 4000, priceVisibility: "PUBLIC" }, custom("  Ναρθηκας   νυκτός ")])).toEqual([
      { code: "CLEANING", customName: null, customNameEn: null, durationMinutes: 45, priceFromMinor: 4000, priceVisibility: "PUBLIC" },
      { code: null, customName: "Ναρθηκας νυκτός", customNameEn: null, durationMinutes: 30, priceFromMinor: null, priceVisibility: "PUBLIC" },
    ]);
  });

  it.each([
    [[custom("A")], "NAME", 0],
    [[{ code: "IMPLANT", customName: null, durationMinutes: 90, priceFromMinor: null, priceVisibility: "PUBLIC" }, { code: "IMPLANT", customName: null, durationMinutes: 60, priceFromMinor: null, priceVisibility: "PUBLIC" }], "DUPLICATE", 1],
    [[custom("Ναρθηκας"), custom("ναρθηκας")], "DUPLICATE", 1],
    [[custom("Ναρθηκας", 7)], "DURATION", 0],
    [[custom("Ναρθηκας", 500)], "DURATION", 0],
    [[{ ...custom("Ναρθηκας"), priceFromMinor: -1 }], "PRICE", 0],
  ])("rejects %j as %s", (items, reason, index) => {
    expect(() => normalizeServices(items as LocationServiceInput[])).toThrowError(expect.objectContaining({ code: "LOCATION_SERVICES_INVALID", details: { reason, index } }));
  });

  it("allows at most 40", () => {
    const many = Array.from({ length: 41 }, (_, i) => custom(`Υπηρεσία ${i}`));
    expect(() => normalizeServices(many)).toThrowError(expect.objectContaining({ details: { reason: "TOO_MANY" } }));
  });
});

describe("LocationDetailsService", () => {
  let details: InMemoryDetails;
  let audit: FakeAudit;
  let service: LocationDetailsService;
  let practices: PracticesService;

  beforeEach(() => {
    details = new InMemoryDetails();
    audit = new FakeAudit();
    const tx = fakeTransactionRunner();
    practices = new PracticesService({ practices: new InMemoryPracticesRepository(), audit, runInTransaction: tx.run });
    service = new LocationDetailsService({ details, practices, audit, runInTransaction: tx.run });
  });

  it("lets only the owner read and change hours and services, without a new review", async () => {
    const { location } = await practices.createClinic(owner, clinic);
    await expect(service.getOpeningHours(other, location.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(service.setServices(other, location.id, [])).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(service.setOpeningHours(buildUser({ accountType: "DENTIST", verificationStatus: "PENDING" }), location.id, [])).rejects.toMatchObject({ code: "PROFESSIONAL_NOT_VERIFIED" });

    const week = await service.setOpeningHours(owner, location.id, [{ weekday: 1, intervals: [at("17:00", "21:00"), at("09:00", "14:00")] }]);
    expect(week).toEqual({ timezone: "Europe/Athens", days: [{ weekday: 1, intervals: [{ opensAt: 540, closesAt: 840 }, { opensAt: 1020, closesAt: 1260 }] }] });
    expect((await service.getOpeningHours(owner, location.id)).days).toHaveLength(1);
    expect(audit.entries.at(-1)).toMatchObject({ action: "locations.hours_updated", metadata: { openDays: 1 } });

    const saved = await service.setServices(owner, location.id, [{ code: "FILLING", customName: null, durationMinutes: 45, priceFromMinor: 5000, priceVisibility: "PUBLIC" }]);
    expect(saved[0]).toMatchObject({ code: "FILLING", durationMinutes: 45, priceFromMinor: 5000, currency: "EUR" });
    expect(audit.entries.at(-1)).toMatchObject({ action: "locations.services_updated", metadata: { services: 1 } });
    expect((await practices.getOwnedLocation(owner.id, location.id)).reviewState).toBe("PENDING");
  });

  it("keeps a dentist's own services (for the days they rent a chair); dentists only, same rules", async () => {
    await expect(service.getMyServices(buildUser({ accountType: "PATIENT" }))).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await service.getMyServices(other)).toEqual([]);
    await expect(service.setMyServices(other, [{ code: null, customName: " ", durationMinutes: 30, priceFromMinor: null, priceVisibility: "PUBLIC" }])).rejects.toMatchObject({ code: "LOCATION_SERVICES_INVALID" });
    const saved = await service.setMyServices(other, [{ code: "CLEANING", customName: null, durationMinutes: 45, priceFromMinor: 4000, priceVisibility: "SIGNED_IN" }]);
    expect(saved[0]).toMatchObject({ code: "CLEANING", priceVisibility: "SIGNED_IN" });
    expect(await service.getMyServices(other)).toHaveLength(1);
    expect(audit.entries.at(-1)).toMatchObject({ action: "dentists.services_updated", entityId: other.id, metadata: { services: 1 } });
  });

  it("gives a renter the usual services of their specialty once, without prices", async () => {
    details.specialties.set(owner.id, "PERIODONTICS");
    expect(await service.ensureDentistServices(owner.id, {} as never)).toBe(true);
    expect((await service.getMyServices(owner)).map((item) => [item.code, item.durationMinutes, item.priceFromMinor])).toEqual([
      ["PERIODONTAL", 60, null], ["CLEANING", 45, null], ["CHECKUP", 30, null],
    ]);
    expect(audit.entries.at(-1)).toMatchObject({ action: "dentists.services_updated", metadata: { automatic: true } });
    expect(await service.ensureDentistServices(owner.id, {} as never)).toBe(false);
    // Without a profile: the general dentist's.
    await service.ensureDentistServices(other.id, {} as never);
    expect((await service.getMyServices(other)).map((item) => item.code)).toEqual(["CHECKUP", "CLEANING", "FILLING"]);
  });
});

describe("hours inside opening hours", () => {
  const clinicWeek = [{ weekday: 1, intervals: [at("09:00", "14:00"), at("17:00", "21:00")] }];

  it("checks containment and the weekday of a date", () => {
    expect(insideHours(clinicWeek, 1, 600, 780)).toBe(true);
    expect(insideHours(clinicWeek, 1, 1080, 1320)).toBe(false);
    expect(insideHours(clinicWeek, 1, 780, 1080)).toBe(false);
    expect(isoWeekday("2026-12-21")).toBe(1);
    expect(isoWeekday("2026-12-27")).toBe(7);
  });

});

describe("English names of custom services (29 Dec 2026)", () => {
  it("keeps an English name for custom services only", () => {
    const [catalogue, own] = normalizeServices([
      { code: "CLEANING", customName: null, customNameEn: "Cleaning", durationMinutes: 45, priceFromMinor: null, priceVisibility: "PUBLIC" },
      { code: null, customName: "Ναρθηκας", customNameEn: "  Night   guard ", durationMinutes: 30, priceFromMinor: null, priceVisibility: "PUBLIC" },
    ]);
    expect(catalogue!.customNameEn).toBeNull();
    expect(own!.customNameEn).toBe("Night guard");
  });
});
