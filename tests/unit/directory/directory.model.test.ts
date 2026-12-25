import { describe, expect, it } from "vitest";
import { dentistSlug, excerpt, featuredService, foldText, idFromSlug, parseArea, serviceNames, servicesAt, type DirectoryService } from "@/modules/directory/models/directory.model";
import { priceFor } from "@/modules/practices";

const ID = "3f2b8c1e-1d2a-4c3b-9e8f-0a1b2c3d4e5f";
const service = (values: Partial<DirectoryService>): DirectoryService => ({
  locationId: "A", code: "CLEANING", customName: null, durationMinutes: 45, priceFromMinor: 4000, priceVisibility: "PUBLIC", position: 0, ...values,
});

describe("directory model", () => {
  it("builds readable links that still carry the id", () => {
    expect(dentistSlug("Δρ. Μαρία Παπαδοπούλου", ID)).toBe(`dr-maria-papadopoulou-${ID}`);
    expect(dentistSlug("Γιώργος Χατζηθεοδώρου", ID)).toBe(`giorgos-chatzitheodorou-${ID}`);
    expect(dentistSlug("!!!", ID)).toBe(ID);
    expect(idFromSlug(`maria-papadopoulou-${ID}`)).toBe(ID);
    expect(idFromSlug(`old-name-${ID.toUpperCase()}`)).toBe(ID);
    expect(idFromSlug(ID)).toBe(ID);
    expect(idFromSlug("maria")).toBeNull();
  });

  it("matches typed text without accents or case", () => {
    expect(foldText("  ΑΘΉΝΑ  ")).toBe("αθηνα");
    expect(foldText("Αθήνα")).toBe(foldText("αθηνα"));
    expect(parseArea("151 25")).toEqual({ postalCodePrefix: "15125" });
    expect(parseArea("151")).toEqual({ postalCodePrefix: "151" });
    expect(parseArea("Μαρούσι")).toEqual({ municipality: "μαρουσι" });
    expect(parseArea("  ")).toBeNull();
  });

  it("shortens the biography at a word", () => {
    expect(excerpt("Σύντομο κείμενο")).toBe("Σύντομο κείμενο");
    const long = excerpt("λέξη ".repeat(100));
    expect(long.length).toBeLessThanOrEqual(221);
    expect(long.endsWith("λέξη…")).toBe(true);
  });

  it("shows each price to whom the dentist chose", () => {
    const pub = { priceFromMinor: 4000, priceVisibility: "PUBLIC" as const };
    const members = { priceFromMinor: 80000, priceVisibility: "SIGNED_IN" as const };
    expect(priceFor(pub, false)).toEqual({ access: "VISIBLE", priceFromMinor: 4000 });
    expect(priceFor(members, false)).toEqual({ access: "SIGN_IN" });
    expect(priceFor(members, true)).toEqual({ access: "VISIBLE", priceFromMinor: 80000 });
    expect(priceFor({ priceFromMinor: 4000, priceVisibility: "HIDDEN" }, true)).toEqual({ access: "ON_REQUEST" });
    expect(priceFor({ priceFromMinor: null, priceVisibility: "PUBLIC" }, true)).toEqual({ access: "ON_REQUEST" });
  });

  it("features the searched service, else a check-up, else the first; the lowest price the visitor may see", () => {
    const services = [
      service({ code: "WHITENING", position: 0, priceFromMinor: 25000 }),
      service({ code: "CHECKUP", position: 1, priceFromMinor: 3000, priceVisibility: "SIGNED_IN" }),
      service({ code: "CLEANING", position: 2, locationId: "A", priceFromMinor: 5000 }),
      service({ code: "CLEANING", position: 0, locationId: "B", priceFromMinor: 4000 }),
    ];
    expect(featuredService(services, false, "CLEANING")).toMatchObject({ code: "CLEANING", price: { access: "VISIBLE", priceFromMinor: 4000 } });
    expect(featuredService(services, false)).toMatchObject({ code: "CHECKUP", price: { access: "SIGN_IN" } });
    expect(featuredService(services, true)).toMatchObject({ code: "CHECKUP", price: { access: "VISIBLE", priceFromMinor: 3000 } });
    expect(featuredService([service({ code: "IMPLANT", position: 1 }), service({ code: "XRAY", position: 0, priceFromMinor: null })], false)).toMatchObject({ code: "XRAY", price: { access: "ON_REQUEST" } });
    expect(featuredService([], false)).toBeNull();
  });

  it("lists each service once on the card, and the services of one address with prices", () => {
    const services = [service({ position: 0 }), service({ locationId: "B", position: 0 }), service({ code: null, customName: "Όψεις πορσελάνης", position: 1 })];
    expect(serviceNames(services)).toEqual([{ code: "CLEANING", customName: null }, { code: null, customName: "Όψεις πορσελάνης" }]);
    expect(servicesAt(services, "B", false)).toEqual([{ code: "CLEANING", customName: null, durationMinutes: 45, price: { access: "VISIBLE", priceFromMinor: 4000 } }]);
  });
});
