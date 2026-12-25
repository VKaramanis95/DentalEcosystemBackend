import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertTestDatabase } from "../setup";
import { fakeRequest, fakeResponse, testContext } from "../helpers/http";

assertTestDatabase();

// Imported after the guard so nothing connects to a non-test database.
const { prisma } = await import("@/platform/database/db");
const { usersService } = await import("@/modules/identity");
const { practicesService, locationDetailsService } = await import("../helpers/practices");
const { searchDentists, getPublicDentist, listDentistAreas } = await import("@/modules/directory");
const { directoryService, toDentistCard, toPublicDentist } = await import("../helpers/directory");

const DOMAIN = "@find-dentist-flow.test.local";
const email = (name: string): string => `${name}${DOMAIN}`;
const marousi = { addressLine1: "Κηφισίας 10", postalCode: "151 25", municipality: "Μαρούσι", chairCount: 1 };
const thessaloniki = { addressLine1: "Τσιμισκή 20", postalCode: "546 24", municipality: "Θεσσαλονίκη", chairCount: 1 };

async function createUser(name: string, extra: Record<string, unknown>): Promise<string> {
  const user = await prisma.user.create({
    data: { name: `${name} Test`, firstName: name, lastName: "Test", email: email(name), emailVerified: true, status: "ACTIVE", ...extra },
  });
  return user.id;
}

async function cleanUp(): Promise<void> {
  const users = await prisma.user.findMany({ where: { email: { endsWith: DOMAIN } }, select: { id: true } });
  const ids = users.map((user: { id: string }) => user.id);
  await prisma.auditLog.deleteMany({ where: { actorUserId: { in: ids } } });
  await prisma.organization.deleteMany({ where: { createdById: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
}

async function call(handler: typeof searchDentists, query: Record<string, string>) {
  const { res, result } = fakeResponse();
  await handler(fakeRequest({ query }), res, testContext);
  return result as { status: number; body: { data: any; meta: any } };
}

describe("find a dentist flow", () => {
  beforeAll(cleanUp);
  afterAll(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  it("lists verified dentists with approved, active addresses; prices as each dentist chose; nothing private", async () => {
    const load = (id: string) => usersService.loadSignedInUser(id);
    const adminId = await createUser("admin", {});
    await prisma.platformRoleAssignment.create({ data: { userId: adminId, role: "VERIFICATION_ADMIN" } });
    const listed = async (name: string, displayName: string, location: typeof marousi, profile: Record<string, unknown> = {}) => {
      const id = await createUser(name, { accountType: "DENTIST", verificationStatus: "VERIFIED" });
      await prisma.dentistProfile.create({ data: { userId: id, displayName, city: location.municipality, specialty: "GENERAL", phone: "2101234567", languages: ["el"], biography: "Οδοντίατρος με εμπειρία.", ...profile } });
      const created = await practicesService.createClinic(await load(id), { publicName: `${displayName} Clinic`, legalName: "Secret IKE", location: { ...location, phone: "2109999999" } });
      await practicesService.reviewLocation(await load(adminId), created.location.id, "APPROVED", null);
      return { id, ...created };
    };

    const maria = await listed("maria", "Μαρία Παπαδοπούλου", marousi, { specialty: "ORTHODONTICS", languages: ["el", "en"] });
    const nikos = await listed("nikos", "Νίκος Αλεξίου", thessaloniki);
    await practicesService.setPin(await load(maria.id), maria.location.id, { latitude: 38.0561, longitude: 23.8077 });
    await locationDetailsService.setOpeningHours(await load(maria.id), maria.location.id, [{ weekday: 1, intervals: [{ opensAt: 540, closesAt: 840 }] }]);
    await locationDetailsService.setServices(await load(maria.id), maria.location.id, [
      { code: "CLEANING", customName: null, durationMinutes: 45, priceFromMinor: 4000, priceVisibility: "PUBLIC" },
      { code: "IMPLANT", customName: null, durationMinutes: 90, priceFromMinor: 80000, priceVisibility: "SIGNED_IN" },
      { code: "WHITENING", customName: null, durationMinutes: 60, priceFromMinor: 25000, priceVisibility: "HIDDEN" },
    ]);

    // Not listed: licence not verified; address waiting for review; address deactivated.
    const pendingId = await createUser("pending", { accountType: "DENTIST", verificationStatus: "PENDING" });
    await prisma.dentistProfile.create({ data: { userId: pendingId, displayName: "Pending Dentist", city: "Αθήνα", specialty: "GENERAL" } });
    const waiting = await createUser("waiting", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    await prisma.dentistProfile.create({ data: { userId: waiting, displayName: "Waiting Dentist", city: "Αθήνα", specialty: "GENERAL" } });
    await practicesService.createClinic(await load(waiting), { publicName: "Waiting", location: marousi });
    const hidden = await listed("hidden", "Hidden Dentist", marousi);
    await practicesService.setLocationActive(await load(hidden.id), hidden.location.id, false);

    const all = await call(searchDentists, {});
    const names = all.body.data.items.map((item: { displayName: string }) => item.displayName);
    expect(names).toEqual(expect.arrayContaining(["Μαρία Παπαδοπούλου", "Νίκος Αλεξίου"]));
    expect(names).not.toEqual(expect.arrayContaining(["Pending Dentist"]));
    expect(names).not.toContain("Waiting Dentist");
    expect(names).not.toContain("Hidden Dentist");
    expect(all.body.meta).toMatchObject({ signedIn: false });

    const card = all.body.data.items.find((item: { id: string }) => item.id === maria.id);
    expect(card).toMatchObject({
      slug: `maria-papadopoulou-${maria.id}`,
      specialty: "ORTHODONTICS",
      locations: [{ clinicName: "Μαρία Παπαδοπούλου Clinic", municipality: "Μαρούσι", postalCode: "15125", pin: { latitude: 38.0561, longitude: 23.8077 } }],
      serviceCount: 3,
      featuredService: { code: "CLEANING", price: { access: "VISIBLE", priceFromMinor: 4000, currency: "EUR" } },
    });
    const text = JSON.stringify(all.body);
    for (const secret of ["2101234567", "2109999999", "Secret IKE", DOMAIN]) expect(text).not.toContain(secret);
    expect(all.body.data.pins).toEqual(expect.arrayContaining([expect.objectContaining({ dentistId: maria.id, latitude: 38.0561 })]));

    // Filters: area (accents and case do not matter, or a postal code), specialty, service, language, name.
    const ids = async (query: Record<string, string>) => (await call(searchDentists, query)).body.data.items.map((item: { id: string }) => item.id);
    expect(await ids({ area: "μαρουσι" })).toContain(maria.id);
    expect(await ids({ area: "μαρουσι" })).not.toContain(nikos.id);
    expect(await ids({ area: "546" })).toEqual(expect.arrayContaining([nikos.id]));
    expect(await ids({ area: "546" })).not.toContain(maria.id);
    expect(await ids({ specialty: "ORTHODONTICS", area: "Μαρούσι" })).toEqual([maria.id]);
    expect(await ids({ service: "IMPLANT", area: "Μαρούσι" })).toEqual([maria.id]);
    expect(await ids({ language: "en", area: "Μαρούσι" })).toEqual([maria.id]);
    expect(await ids({ q: "ΠΑΠΑΔΟΠΟΥΛΟΥ" })).toEqual([maria.id]);
    expect((await call(searchDentists, { service: "IMPLANT", area: "Μαρούσι" })).body.data.items[0].featuredService).toMatchObject({ code: "IMPLANT", price: { access: "SIGN_IN" } });

    // Profile: by link or id; prices per visibility; 404 for anyone not listed.
    const profile = await call(getPublicDentist, { slug: `any-old-name-${maria.id}` });
    expect(profile.status).toBe(200);
    expect(profile.body.data.locations[0]).toMatchObject({
      hours: [{ weekday: 1, intervals: [{ opens: "09:00", closes: "14:00" }] }],
      services: [
        { code: "CLEANING", price: { access: "VISIBLE", priceFromMinor: 4000 } },
        { code: "IMPLANT", price: { access: "SIGN_IN" } },
        { code: "WHITENING", price: { access: "ON_REQUEST" } },
      ],
    });
    await expect(call(getPublicDentist, { slug: `x-${waiting}` })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(call(getPublicDentist, { slug: `x-${hidden.id}` })).rejects.toMatchObject({ code: "NOT_FOUND" });

    // A signed-in visitor also sees the prices for signed-in users (never the hidden ones).
    const signedIn = toPublicDentist(await directoryService.findBySlug(maria.id), true);
    expect(signedIn.locations[0]!.services.map((service) => service.price)).toEqual([
      { access: "VISIBLE", priceFromMinor: 4000, currency: "EUR" },
      { access: "VISIBLE", priceFromMinor: 80000, currency: "EUR" },
      { access: "ON_REQUEST" },
    ]);
    const { items } = await directoryService.search({ service: "IMPLANT", area: "Μαρούσι", page: 1, limit: 10 });
    expect(toDentistCard(items[0]!, true, "IMPLANT").featuredService).toMatchObject({ price: { access: "VISIBLE", priceFromMinor: 80000 } });

    const areas = (await call(listDentistAreas, {})).body.data;
    expect(areas).toEqual(expect.arrayContaining([expect.objectContaining({ municipality: "Μαρούσι" }), expect.objectContaining({ municipality: "Θεσσαλονίκη" })]));

    // Moving the address clears the point (found again when the geocoder is on; off in tests).
    await practicesService.updateLocation(await load(maria.id), maria.location.id, { ...marousi, addressLine1: "Κηφισίας 20" });
    expect(await prisma.location.findUniqueOrThrow({ where: { id: maria.location.id } })).toMatchObject({ latitude: null, longitude: null, pinSource: null });
  });
});
