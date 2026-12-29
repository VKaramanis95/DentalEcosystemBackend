import { beforeEach, describe, expect, it } from "vitest";
import { PracticesService } from "@/modules/practices/services/practices.service";
import { Location, isInsideGreece } from "@/modules/practices/models/practice.model";
import type { GeocodeAddress, GeocodePoint, Geocoder } from "@/platform/utils/geocoder";
import { FakeAudit, InMemoryPracticesRepository, fakeTransactionRunner } from "../../helpers/fakes";
import { buildUser } from "../../helpers/users";

const NOW = new Date("2026-12-25T10:00:00.000Z");
const address = { addressLine1: "Κηφισίας 10", postalCode: "15125", municipality: "Μαρούσι", chairCount: 1 };
const clinic = { publicName: "Smile Clinic", legalName: null, location: address };
const MAROUSI = { latitude: 38.0561, longitude: 23.8077 };
const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";
const verified = (id: string) => buildUser({ id, accountType: "DENTIST", verificationStatus: "VERIFIED" });

class FakeGeocoder implements Geocoder {
  calls: GeocodeAddress[] = [];
  answer: GeocodePoint | null = MAROUSI;
  async locate(address: GeocodeAddress) {
    this.calls.push(address);
    return this.answer;
  }
}

describe("Location map point (model)", () => {
  const location = () => Location.fromPersistence({ ...Location.newLocation(address, NOW), id: "loc", organizationId: "org", createdAt: NOW, updatedAt: NOW });

  it("accepts points in Greece only, rounded to about a metre", () => {
    expect(isInsideGreece(MAROUSI)).toBe(true);
    expect(isInsideGreece({ latitude: 36.4341, longitude: 28.2176 })).toBe(true); // Rhodes
    expect(isInsideGreece({ latitude: 35.3387, longitude: 25.1442 })).toBe(true); // Heraklion
    expect(isInsideGreece({ latitude: 48.8566, longitude: 2.3522 })).toBe(false); // Paris
    expect(isInsideGreece({ latitude: Number.NaN, longitude: 23 })).toBe(false);
    const item = location();
    expect(() => item.placePin({ latitude: 0, longitude: 0 }, "OWNER")).toThrow(expect.objectContaining({ code: "LOCATION_PIN_INVALID" }));
    item.placePin({ latitude: 38.056123456, longitude: 23.807654321 }, "OWNER");
    expect(item.pin).toEqual({ latitude: 38.05612, longitude: 23.80765, source: "OWNER" });
  });

  it("never replaces the owner's point with an automatic one", () => {
    const item = location();
    item.placePin(MAROUSI, "OWNER");
    expect(item.placePin({ latitude: 38, longitude: 23.7 }, "AUTO")).toBe(false);
    expect(item.pin?.source).toBe("OWNER");
  });

  it("forgets the point when the address moves, keeps it for other edits", () => {
    const item = location();
    item.placePin(MAROUSI, "OWNER");
    item.edit({ ...address, label: "Κέντρο", phone: "2101234567" }, NOW);
    expect(item.pin).not.toBeNull();
    item.edit({ ...address, addressLine1: "Κηφισίας 12" }, NOW);
    expect(item.pin).toBeNull();
  });
});

describe("PracticesService map point", () => {
  let practices: InMemoryPracticesRepository;
  let audit: FakeAudit;
  let geocoder: FakeGeocoder;
  let service: PracticesService;
  const owner = verified(OWNER_ID);

  beforeEach(() => {
    practices = new InMemoryPracticesRepository();
    audit = new FakeAudit();
    geocoder = new FakeGeocoder();
    service = new PracticesService({ practices, audit, runInTransaction: fakeTransactionRunner().run, now: () => NOW, geocoder });
  });

  it("finds a new address on the map after saving it", async () => {
    const { location } = await service.createClinic(owner, clinic);
    expect(geocoder.calls[0]).toMatchObject({ addressLine1: "Κηφισίας 10", postalCode: "15125", municipality: "Μαρούσι", countryCode: "GR" });
    expect(location.pin).toEqual({ ...MAROUSI, source: "AUTO" });
    expect((await practices.findLocation(location.id))?.pin).toEqual({ ...MAROUSI, source: "AUTO" });
  });

  it("saves the address even when it is not found, or found outside Greece", async () => {
    geocoder.answer = null;
    const first = await service.createClinic(owner, clinic);
    expect(first.location.pin).toBeNull();
    geocoder.answer = { latitude: 40.7128, longitude: -74.006 };
    const second = await service.addLocation(owner, first.organization.id, { ...address, addressLine1: "Ερμού 1" });
    expect(second.pin).toBeNull();
    expect(await practices.findLocation(second.id)).not.toBeNull();
  });

  it("looks a moved address up again; a label change does not", async () => {
    const { location } = await service.createClinic(owner, clinic);
    await service.updateLocation(owner, location.id, { ...address, label: "Κέντρο" });
    expect(geocoder.calls).toHaveLength(1);
    geocoder.answer = { latitude: 37.98, longitude: 23.73 };
    const moved = await service.updateLocation(owner, location.id, { ...address, addressLine1: "Ερμού 5", postalCode: "10563", municipality: "Αθήνα" });
    expect(geocoder.calls).toHaveLength(2);
    expect(moved.location.pin).toEqual({ latitude: 37.98, longitude: 23.73, source: "AUTO" });
  });

  it("lets only the owner place the point, and audits it", async () => {
    const { location } = await service.createClinic(owner, clinic);
    await expect(service.setPin(verified(OTHER_ID), location.id, MAROUSI)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(service.setPin(buildUser({ id: OWNER_ID, accountType: "DENTIST", verificationStatus: "PENDING" }), location.id, MAROUSI)).rejects.toMatchObject({ code: "PROFESSIONAL_NOT_VERIFIED" });
    const placed = await service.setPin(owner, location.id, { latitude: 38.0565, longitude: 23.808 });
    expect(placed.pin).toEqual({ latitude: 38.0565, longitude: 23.808, source: "OWNER" });
    expect(placed.reviewState).toBe("PENDING");
    expect(audit.entries.at(-1)).toMatchObject({ action: "locations.pin_set", entityId: location.id, metadata: { source: "OWNER" } });
  });

  it("saves the point checked in the form with the address, without looking it up again", async () => {
    const pin = { latitude: 38.0565, longitude: 23.808, source: "OWNER" as const };
    const { organization, location } = await service.createClinic(owner, { ...clinic, location: { ...address, pin } });
    expect(geocoder.calls).toHaveLength(0);
    expect(location.pin).toEqual(pin);
    const second = await service.addLocation(owner, organization.id, { ...address, addressLine1: "Ερμού 5", pin: { latitude: 37.976, longitude: 23.729, source: "AUTO" } });
    expect(second.pin).toEqual({ latitude: 37.976, longitude: 23.729, source: "AUTO" });
    await expect(service.addLocation(owner, organization.id, { ...address, pin: { latitude: 48.85, longitude: 2.35, source: "OWNER" } })).rejects.toMatchObject({ code: "LOCATION_PIN_INVALID" });
  });

  it("keeps the point sent with a moved address; without one it looks the new address up", async () => {
    const { location } = await service.createClinic(owner, clinic);
    const moved = await service.updateLocation(owner, location.id, { ...address, addressLine1: "Ερμού 5", postalCode: "10563", municipality: "Αθήνα", pin: { latitude: 37.976, longitude: 23.729, source: "OWNER" } });
    expect(moved.location.pin).toEqual({ latitude: 37.976, longitude: 23.729, source: "OWNER" });
    expect(geocoder.calls).toHaveLength(1);
  });

  it("finds a typed address before saving it (verified dentists), or says it was not found", async () => {
    expect(await service.locateAddress(owner, { addressLine1: " Κηφισίας  10 ", postalCode: "151 25", municipality: "Μαρούσι" })).toEqual({ ...MAROUSI, municipality: null });
    expect(geocoder.calls.at(-1)).toMatchObject({ addressLine1: "Κηφισίας 10", postalCode: "15125", countryCode: "GR" });
    await expect(service.locateAddress(buildUser({ accountType: "PATIENT" }), { addressLine1: "x", postalCode: "15125", municipality: "y" })).rejects.toMatchObject({ code: "PROFESSIONAL_NOT_VERIFIED" });
    geocoder.answer = { latitude: 40.71, longitude: -74.0 };
    await expect(service.locateAddress(owner, { addressLine1: "Κηφισίας 10", postalCode: "15125", municipality: "Μαρούσι" })).rejects.toMatchObject({ code: "LOCATION_NOT_FOUND_ON_MAP" });
  });

  it("finds the address again on request, or says it was not found", async () => {
    const { location } = await service.createClinic(owner, clinic);
    await service.setPin(owner, location.id, { latitude: 38.06, longitude: 23.81 });
    expect((await service.locateAgain(owner, location.id)).pin).toEqual({ ...MAROUSI, source: "AUTO" });
    geocoder.answer = null;
    await expect(service.locateAgain(owner, location.id)).rejects.toMatchObject({ code: "LOCATION_NOT_FOUND_ON_MAP", status: 422 });
  });
});
