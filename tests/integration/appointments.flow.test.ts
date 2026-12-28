import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertTestDatabase } from "../setup";
import { fakeRequest, fakeResponse, testContext } from "../helpers/http";

assertTestDatabase();

// Imported after the guard so nothing connects to a non-test database.
const { prisma } = await import("@/platform/database/db");
const { usersService } = await import("@/modules/identity");
const { practicesService, locationDetailsService, giveHours } = await import("../helpers/practices");
const { getPublicDentist } = await import("@/modules/directory");
const { appointmentsService, getAvailability } = await import("@/modules/appointments");
const { chairsService, rentalsService } = await import("@/modules/rent-a-chair");
const { addDays, zonedDate } = await import("@/platform/utils/zoned-time");

const DOMAIN = "@appointments-flow.test.local";
const TZ = "Europe/Athens";
const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

async function createUser(name: string, extra: Record<string, unknown>): Promise<string> {
  const user = await prisma.user.create({
    data: { name: `${name} Test`, firstName: name, lastName: "Test", email: `${name}${DOMAIN}`, emailVerified: true, status: "ACTIVE", ...extra },
  });
  return user.id;
}

async function cleanUp(): Promise<void> {
  const users = await prisma.user.findMany({ where: { email: { endsWith: DOMAIN } }, select: { id: true } });
  const ids = users.map((user: { id: string }) => user.id);
  await prisma.appointment.deleteMany({ where: { OR: [{ patientId: { in: ids } }, { dentistId: { in: ids } }] } });
  await prisma.auditLog.deleteMany({ where: { actorUserId: { in: ids } } });
  await prisma.organization.deleteMany({ where: { createdById: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
}

async function call(handler: typeof getAvailability, query: Record<string, string>) {
  const { res, result } = fakeResponse();
  await handler(fakeRequest({ query }), res, testContext);
  return result as { status: number; body: { data: any; meta: any } };
}

describe("appointments flow", () => {
  beforeAll(cleanUp);
  afterAll(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  it("books free times instantly, never twice, and keeps addresses and rentals consistent", async () => {
    const load = (id: string) => usersService.loadSignedInUser(id);
    const adminId = await createUser("admin", {});
    await prisma.platformRoleAssignment.create({ data: { userId: adminId, role: "VERIFICATION_ADMIN" } });

    // An owner with patient hours every day 09:00–13:00 and a check-up of 30 minutes.
    const ownerId = await createUser("owner", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    await prisma.dentistProfile.create({ data: { userId: ownerId, displayName: "Ελένη Ιδιοκτήτρια", city: "Αθήνα", specialty: "GENERAL", languages: ["el"], biography: "" } });
    const clinic = await practicesService.createClinic(await load(ownerId), { publicName: "Smile Μαρούσι", location: { addressLine1: "Κηφισίας 10", postalCode: "151 25", municipality: "Μαρούσι", chairCount: 2 } });
    const locationId = clinic.location.id;
    await practicesService.reviewLocation(await load(adminId), locationId, "APPROVED", null);
    await locationDetailsService.setOpeningHours(await load(ownerId), locationId, EVERY_DAY.map((weekday) => ({ weekday, intervals: [{ opensAt: 540, closesAt: 780 }] })));
    await locationDetailsService.setServices(await load(ownerId), locationId, [{ code: "CHECKUP", customName: null, durationMinutes: 30, priceFromMinor: 3000, priceVisibility: "PUBLIC" }]);
    const patientId = await createUser("patient", { accountType: "PATIENT" });
    const secondId = await createUser("second", { accountType: "PATIENT" });

    const day = addDays(zonedDate(new Date(), TZ), 3);
    const publicProfile = (await call(getPublicDentist, { slug: ownerId })).body.data;
    const serviceId = publicProfile.locations[0].services[0].id;
    expect(serviceId).toEqual(expect.any(String));

    const free = await call(getAvailability, { slug: ownerId, locationId, serviceId, from: day, days: "1" });
    expect(free.body.data).toMatchObject({ timezone: TZ, durationMinutes: 30, days: [{ date: day }] });
    expect(free.body.data.days[0].times.slice(0, 3)).toEqual(["09:00", "09:15", "09:30"]);
    expect(free.body.data.days[0].times.at(-1)).toBe("12:30");

    // Two patients ask for the same time at once: one gets it.
    const booking = { dentistId: ownerId, locationId, serviceId, date: day, time: "09:00" };
    const results = await Promise.allSettled([
      appointmentsService.book(await load(patientId), booking),
      appointmentsService.book(await load(secondId), booking),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.find((result) => result.status === "rejected")).toMatchObject({ reason: { code: "SLOT_NOT_AVAILABLE" } });
    const after = await call(getAvailability, { slug: ownerId, locationId, serviceId, from: day, days: "1" });
    expect(after.body.data.days[0].times.slice(0, 2)).toEqual(["09:30", "09:45"]);

    // Upcoming visits block hiding the address; the dentist sees the visit with the patient's name.
    await expect(practicesService.setLocationActive(await load(ownerId), locationId, false)).rejects.toMatchObject({ code: "LOCATION_IN_USE", details: { blockers: ["APPOINTMENTS"] } });
    const mine = await appointmentsService.listForDentist(await load(ownerId), "upcoming", { page: 1, limit: 20 });
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0]!.patient.name).toMatch(/Test$/);

    // A renter at the same address: patients book inside the rental's day; cancelling the rental cancels the visits.
    const renterId = await createUser("renter", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    await prisma.dentistProfile.create({ data: { userId: renterId, displayName: "Κώστας Ενοικιαστής", city: "Αθήνα", specialty: "PERIODONTICS", languages: ["el"], biography: "" } });
    const { chair } = await chairsService.create(await load(ownerId), locationId, {
      code: "Έδρα 2", description: "Φωτεινή έδρα με αναρρόφηση και αποστείρωση.", conditions: "", exclusions: "", facilities: [],
      rates: [{ unit: "DAY", priceMinor: 8000, minimumUnits: 1, taxIncluded: true }],
    });
    await giveHours(await load(ownerId), locationId, chair.id);
    await chairsService.publish(await load(ownerId), chair.id);
    const rentalDay = addDays(zonedDate(new Date(), TZ), 5);
    const requested = await rentalsService.request(await load(renterId), chair.id, { period: { unit: "DAY", startDate: rentalDay, endDate: rentalDay } });
    await rentalsService.accept(await load(ownerId), requested.rental.id);
    const renterProfile = (await call(getPublicDentist, { slug: renterId })).body.data;
    const renterService = renterProfile.locations[0].services.find((item: { code: string }) => item.code === "CHECKUP");
    const renterFree = await call(getAvailability, { slug: renterId, locationId, serviceId: renterService.id, from: rentalDay, days: "1" });
    expect(renterFree.body.data.days[0].times[0]).toBe("07:00");
    const rented = await appointmentsService.book(await load(secondId), { dentistId: renterId, locationId, serviceId: renterService.id, date: rentalDay, time: "07:00" });
    expect(rented.place.kind).toBe("RENTED");
    expect((await rentalsService.get(await load(renterId), requested.rental.id)).appointments).toBe(1);

    const { appointmentsCancelled } = await rentalsService.cancel(await load(ownerId), requested.rental.id, "Βλάβη στην έδρα");
    expect(appointmentsCancelled).toBe(1);
    const cancelled = await prisma.appointment.findUniqueOrThrow({ where: { id: rented.appointment.id } });
    expect(cancelled).toMatchObject({ status: "CANCELLED", cancelledBy: "SYSTEM", cancelReason: "Βλάβη στην έδρα" });
    const told = await prisma.notification.findMany({ where: { userId: secondId }, orderBy: { createdAt: "asc" } });
    expect(told.map((item: { type: string }) => item.type)).toEqual(["APPOINTMENT_CONFIRMED", "APPOINTMENT_CANCELLED"]);

    // Cancelled visits free the address again for hiding; history still keeps it from being deleted.
    const first = mine.items[0]!.appointment;
    const patientOfFirst = first.patientId;
    await appointmentsService.cancel(await load(patientOfFirst), first.id, null);
    await expect(practicesService.setLocationActive(await load(ownerId), locationId, false)).resolves.toBeTruthy();
    const ownerDentistTold = await prisma.notification.findMany({ where: { userId: ownerId, type: { startsWith: "APPOINTMENT" } } });
    expect(ownerDentistTold.map((item: { type: string }) => item.type).sort()).toEqual(["APPOINTMENT_BOOKED", "APPOINTMENT_CANCELLED"]);
  });
});
