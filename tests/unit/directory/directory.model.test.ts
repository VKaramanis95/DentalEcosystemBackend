import { describe, expect, it } from "vitest";
import { dentistSlug, excerpt, featuredService, foldText, idFromSlug, nextSession, parseArea, rentalSessions, serviceNames, servicesAt, type DirectoryService } from "@/modules/directory/models/directory.model";
import { zonedToUtc } from "@/platform/utils/zoned-time";
import { priceFor } from "@/modules/practices";

const ID = "3f2b8c1e-1d2a-4c3b-9e8f-0a1b2c3d4e5f";
const service = (values: Partial<DirectoryService>): DirectoryService => ({
  id: "s1", locationId: "A", code: "CLEANING", customName: null, durationMinutes: 45, priceFromMinor: 4000, priceVisibility: "PUBLIC", position: 0, ...values,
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
    expect(serviceNames(services)).toEqual([{ code: "CLEANING", customName: null, customNameEn: null }, { code: null, customName: "Όψεις πορσελάνης", customNameEn: null }]);
    expect(servicesAt(services, "B", false)).toEqual([{ id: "s1", code: "CLEANING", customName: null, customNameEn: null, durationMinutes: 45, price: { access: "VISIBLE", priceFromMinor: 4000 } }]);
  });
});

describe("rental days in the directory", () => {
  const TZ = "Europe/Athens";
  const at = (local: string) => zonedToUtc(local.slice(0, 10), Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16)), TZ);
  const week = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, intervals: [{ opensAt: 540, closesAt: 900 }] }));

  it("turns rentals into dated working days per address, cut to the window and merged", () => {
    const sessions = rentalSessions(
      [
        // Hourly: Tuesday 12 Jan 2027, 09:00–12:00 and 11:00–13:00 (two rentals, merged).
        { locationId: "A", timezone: TZ, startsAt: at("2027-01-12T09:00"), endsAt: at("2027-01-12T12:00"), workWeek: null },
        { locationId: "A", timezone: TZ, startsAt: at("2027-01-12T11:00"), endsAt: at("2027-01-12T13:00"), workWeek: null },
        // Days: Fri 15 – Mon 18 Jan on the chair's weekday hours (the weekend is closed).
        { locationId: "B", timezone: TZ, startsAt: at("2027-01-15T00:00"), endsAt: at("2027-01-19T00:00"), workWeek: week },
        // Before the window: not shown.
        { locationId: "A", timezone: TZ, startsAt: at("2027-01-05T09:00"), endsAt: at("2027-01-05T10:00"), workWeek: null },
      ],
      at("2027-01-10T00:00"),
      at("2027-01-18T12:00"),
    );
    expect(sessions.get("A")).toEqual([{ date: "2027-01-12", intervals: [{ opens: "09:00", closes: "13:00" }] }]);
    expect(sessions.get("B")).toEqual([
      { date: "2027-01-15", intervals: [{ opens: "09:00", closes: "15:00" }] },
      { date: "2027-01-18", intervals: [{ opens: "09:00", closes: "12:00" }] },
    ]);
  });

  it("finds the next working day across rented addresses", () => {
    const location = (id: string, sessions: { date: string; intervals: { opens: string; closes: string }[] }[]) => ({
      kind: "RENTED" as const, sessions, id, label: null, clinicName: "C", addressLine1: "x", addressLine2: null, postalCode: "15125", municipality: id, timezone: TZ, pin: null, blocks: [],
    });
    expect(nextSession([location("Μαρούσι", [{ date: "2027-01-14", intervals: [{ opens: "09:00", closes: "15:00" }] }]), location("Αθήνα", [{ date: "2027-01-12", intervals: [{ opens: "17:00", closes: "21:00" }] }])]))
      .toMatchObject({ date: "2027-01-12", municipality: "Αθήνα", intervals: [{ opens: "17:00" }] });
    expect(nextSession([])).toBeNull();
  });
});
