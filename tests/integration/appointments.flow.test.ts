import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertTestDatabase } from "../setup";
import { fakeRequest, fakeResponse, testContext } from "../helpers/http";

assertTestDatabase();

// Imported after the guard so nothing connects to a non-test database.
const { prisma } = await import("@/platform/database/db");
const { usersService, adminUsersService } = await import("@/modules/identity");
const { practicesService, locationDetailsService, giveHours } = await import("../helpers/practices");
const { getPublicDentist } = await import("@/modules/directory");
const { appointmentsService, getAvailability, getNextTimes } = await import("@/modules/appointments");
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
  await prisma.dentistTimeOff.deleteMany({ where: { dentistId: { in: ids } } });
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

    // The results card shows the first free times (here: the check-up at the owner's address).
    const cards = await call(getNextTimes, { ids: `${ownerId},${patientId}` });
    expect(cards.body.data).toHaveLength(1);
    expect(cards.body.data[0].places).toHaveLength(1);
    expect(cards.body.data[0].places[0]).toMatchObject({ locationId, kind: "OWN", clinicName: "Smile Μαρούσι", clinicNameLatin: "Smile Marousi", service: { id: serviceId, code: "CHECKUP", customNameEn: null } });
    expect(cards.body.data[0].places[0].days).toHaveLength(6);

    // Two patients ask for the same time at once: one gets it.
    const booking = { dentistId: ownerId, locationId, serviceId, date: day, time: "09:00", phone: "691 234 5678" };
    const results = await Promise.allSettled([
      appointmentsService.book(await load(patientId), booking),
      appointmentsService.book(await load(secondId), booking),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.find((result) => result.status === "rejected")).toMatchObject({ reason: { code: "SLOT_NOT_AVAILABLE" } });
    // The mobile given at booking is saved for the next bookings.
    expect(await prisma.patientContact.count({ where: { userId: { in: [patientId, secondId] }, phone: "+306912345678" } })).toBe(1);
    const after = await call(getAvailability, { slug: ownerId, locationId, serviceId, from: day, days: "1" });
    expect(after.body.data.days[0].times.slice(0, 2)).toEqual(["09:30", "09:45"]);

    // Time off: a visit booked the next day is listed first, then cancelled with a reason; the day is closed.
    const nextDay = addDays(day, 1);
    const thirdId = await createUser("third", { accountType: "PATIENT" });
    await appointmentsService.book(await load(thirdId), { ...booking, date: nextDay, time: "10:00" });
    const wholeDay = { locationId, startDate: nextDay, endDate: nextDay };
    await expect(appointmentsService.addTimeOff(await load(ownerId), wholeDay)).rejects.toMatchObject({ code: "TIME_OFF_CONFLICTS", details: { appointments: [{ start: "10:00" }] } });
    const off = await appointmentsService.addTimeOff(await load(ownerId), { ...wholeDay, cancelAppointments: true, reason: "Άδεια" });
    expect(off.appointmentsCancelled).toBe(1);
    const thirdTold = await prisma.notification.findMany({ where: { userId: thirdId }, orderBy: { createdAt: "asc" } });
    expect(thirdTold.map((item) => [item.type, (item.data as { cause?: string } | null)?.cause ?? null])).toEqual([["APPOINTMENT_CONFIRMED", null], ["APPOINTMENT_CANCELLED", "TIME_OFF"]]);
    expect((await call(getAvailability, { slug: ownerId, locationId, serviceId, from: nextDay, days: "1" })).body.data.days[0].times).toEqual([]);
    await appointmentsService.removeTimeOff(await load(ownerId), off.timeOff.id);
    expect((await call(getAvailability, { slug: ownerId, locationId, serviceId, from: nextDay, days: "1" })).body.data.days[0].times).toHaveLength(15);

    // Reminders: 24 hours before, once, even when two jobs run at the same moment.
    const [visit] = await prisma.appointment.findMany({ where: { dentistId: ownerId, status: "CONFIRMED" }, orderBy: { startsAt: "asc" }, take: 1 });
    const dayBefore = new Date(visit!.startsAt.getTime() - 23 * 3_600_000);
    await prisma.appointment.update({ where: { id: visit!.id }, data: { createdAt: new Date(visit!.startsAt.getTime() - 48 * 3_600_000) } });
    const runs = await Promise.all([appointmentsService.sendReminders({ now: dayBefore }), appointmentsService.sendReminders({ now: dayBefore })]);
    expect(runs.flat().filter((item) => item.appointmentId === visit!.id).map((item) => item.kind)).toEqual(["DAY"]);
    const reminders = await prisma.notification.findMany({ where: { userId: visit!.patientId, type: "APPOINTMENT_REMINDER" } });
    expect(reminders).toHaveLength(1);
    expect(reminders[0]!.data).toMatchObject({ when: "DAY", clinic: "Smile Μαρούσι" });

    // Upcoming visits block hiding the address; the dentist sees the visit with the patient's name.
    await expect(practicesService.setLocationActive(await load(ownerId), locationId, false)).rejects.toMatchObject({ code: "LOCATION_IN_USE", details: { blockers: ["APPOINTMENTS"] } });
    const mine = await appointmentsService.listForDentist(await load(ownerId), "upcoming", { page: 1, limit: 20 });
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0]!.patient.name).toMatch(/Test$/);
    // The English website: names in Latin characters (ELOT 743).
    expect(mine.items[0]).toMatchObject({ dentist: { displayNameLatin: "Eleni Idioktitria" }, place: { clinicNameLatin: "Smile Marousi" } });
    expect(mine.items[0]!.patient.nameLatin).toMatch(/Test$/);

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
    const rented = await appointmentsService.book(await load(secondId), { dentistId: renterId, locationId, serviceId: renterService.id, date: rentalDay, time: "07:00", phone: "6987654321" });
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
    expect(ownerDentistTold.map((item: { type: string }) => item.type).sort()).toEqual(["APPOINTMENT_BOOKED", "APPOINTMENT_BOOKED", "APPOINTMENT_CANCELLED"]);

    // Suspending the dentist cancels every upcoming visit of theirs; their patients are told, the dentist is not.
    await practicesService.setLocationActive(await load(ownerId), locationId, true);
    const fourthId = await createUser("fourth", { accountType: "PATIENT" });
    const later = await appointmentsService.book(await load(fourthId), { ...booking, date: addDays(day, 2), time: "11:00" });
    // The patient moves it to 11:30 the same day: same row, reminders sent again, the dentist told.
    await prisma.appointment.update({ where: { id: later.appointment.id }, data: { reminderDaySentAt: new Date() } });
    const times = await appointmentsService.rescheduleTimes(await load(fourthId), later.appointment.id, { from: addDays(day, 2), days: 1 });
    expect(times.days[0]!.times).toContain("11:30");
    expect(times.days[0]!.times).not.toContain("11:00");
    await appointmentsService.reschedule(await load(fourthId), later.appointment.id, { date: addDays(day, 2), time: "11:30" });
    const movedRow = await prisma.appointment.findUniqueOrThrow({ where: { id: later.appointment.id } });
    expect(movedRow).toMatchObject({ rescheduleCount: 1, reminderDaySentAt: null, status: "CONFIRMED" });
    expect(movedRow.startsAt.getTime() - later.appointment.startsAt.getTime()).toBe(30 * 60_000);
    expect(await prisma.notification.count({ where: { userId: ownerId, type: "APPOINTMENT_RESCHEDULED" } })).toBe(1);
    const supportId = await createUser("support", {});
    await prisma.platformRoleAssignment.create({ data: { userId: supportId, role: "ADMIN" } });
    const waiting = await prisma.appointment.count({ where: { dentistId: ownerId, status: "CONFIRMED", startsAt: { gt: new Date() } } });
    expect(waiting).toBeGreaterThanOrEqual(1);
    // The owner also has a chair rented out for later: suspension ends it (not counted against anyone).
    const laterDay = addDays(zonedDate(new Date(), TZ), 12);
    const again = await rentalsService.request(await load(renterId), chair.id, { period: { unit: "DAY", startDate: laterDay, endDate: laterDay } });
    await rentalsService.accept(await load(ownerId), again.rental.id);
    await expect(chairsService.findPublished(await load(renterId), chair.id)).resolves.toBeTruthy();
    const ownerToldBefore = await prisma.notification.count({ where: { userId: ownerId } });
    const { effects } = await adminUsersService.changeStatusWithEffects(await load(supportId), ownerId, "SUSPENDED");
    expect(effects).toEqual({ appointmentsCancelled: waiting, rentalsCancelled: 1, rentalRequestsClosed: 0 });
    expect(await prisma.chairRental.findUniqueOrThrow({ where: { id: again.rental.id } })).toMatchObject({ status: "CANCELLED", cancelledSide: null, cancelledById: supportId });
    const renterTold = await prisma.notification.findMany({ where: { userId: renterId, type: "RENTAL_CANCELLED" }, orderBy: { createdAt: "desc" }, take: 1 });
    expect(renterTold[0]!.data).toMatchObject({ by: "PLATFORM" });
    // The suspended owner's chairs are no longer found.
    await expect(chairsService.findPublished(await load(renterId), chair.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await prisma.appointment.findUniqueOrThrow({ where: { id: later.appointment.id } })).toMatchObject({ status: "CANCELLED", cancelledBy: "STAFF", cancelledById: supportId });
    const fourthTold = await prisma.notification.findMany({ where: { userId: fourthId, type: "APPOINTMENT_CANCELLED" } });
    expect(fourthTold.map((item) => (item.data as { cause?: string }).cause)).toEqual(["ACCOUNT_INACTIVE"]);
    expect(await prisma.notification.count({ where: { userId: ownerId } })).toBe(ownerToldBefore);
    const record = await appointmentsService.listForStaff(await load(supportId), fourthId, "patient", "past", { page: 1, limit: 20 });
    expect(record.history).toMatchObject({ upcoming: 0, cancelled: 0, cancelledByOthers: 1 });
    expect(record.items[0]!.appointment.id).toBe(later.appointment.id);

    // Staff find people by part of the email, any case, with type and status filters.
    const found = await adminUsersService.list(await load(supportId), { page: 1, limit: 20 }, { q: "FOURTH@APPOINTMENTS-FLOW", accountType: "PATIENT" });
    expect(found.items.map((user) => user.id)).toEqual([fourthId]);
    expect((await adminUsersService.list(await load(supportId), { page: 1, limit: 20 }, { q: "appointments-flow", status: "SUSPENDED" })).items.map((user) => user.id)).toEqual([ownerId]);
  });
});
