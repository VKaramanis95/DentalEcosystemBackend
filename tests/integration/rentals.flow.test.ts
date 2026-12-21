import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertTestDatabase } from "../setup";
import { addDays, zonedDate } from "@/platform/utils/zoned-time";

assertTestDatabase();

// Imported after the guard so nothing connects to a non-test database.
const { prisma } = await import("@/platform/database/db");
const { usersService } = await import("@/modules/identity");
const { practicesService } = await import("../helpers/practices");
const { chairsService, rentalsService } = await import("@/modules/rent-a-chair");

const DOMAIN = "@rentals-flow.test.local";
const email = (name: string): string => `${name}${DOMAIN}`;
const address = { addressLine1: "Σοφοκλέους 12", postalCode: "124 61", municipality: "Χαϊδάρι", chairCount: 2, phone: "+30 210 5555555" };
const chairInput = {
  code: "Chair 1",
  description: "Bright surgery with a modern chair and full suction.",
  conditions: "",
  exclusions: "",
  facilities: [],
  rates: [
    { unit: "HOUR" as const, priceMinor: 2500, minimumUnits: 2, taxIncluded: true },
    { unit: "DAY" as const, priceMinor: 8000, minimumUnits: 1, taxIncluded: true },
  ],
};
// A month ahead, in Athens time, so the test never depends on today's date.
const start = addDays(zonedDate(new Date(), "Europe/Athens"), 30);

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
  // Addresses, chairs and their rentals go with the clinic (cascade).
  await prisma.organization.deleteMany({ where: { createdById: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
}

describe("rentals flow", () => {
  beforeAll(cleanUp);
  afterAll(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  it("request → accept (overlaps declined) → contact shown → address and chair protected → history", async () => {
    const ownerId = await createUser("owner", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    const renterId = await createUser("renter", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    const secondId = await createUser("second", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    const adminId = await createUser("admin", {});
    await prisma.platformRoleAssignment.create({ data: { userId: adminId, role: "VERIFICATION_ADMIN" } });
    const load = (id: string) => usersService.loadSignedInUser(id);

    const { location } = await practicesService.createClinic(await load(ownerId), { publicName: "Rental Clinic", location: address });
    await practicesService.reviewLocation(await load(adminId), location.id, "APPROVED", null);
    const { chair } = await chairsService.create(await load(ownerId), location.id, chairInput);
    await chairsService.publish(await load(ownerId), chair.id);

    const days = await rentalsService.request(await load(renterId), chair.id, { period: { unit: "DAY", startDate: start, endDate: addDays(start, 2) }, message: "Endodontics" });
    expect(days.rental.toSnapshot()).toMatchObject({ status: "PENDING", quantity: 3, totalMinor: 24000 });
    expect(days.owners.map((owner) => owner.email)).toEqual([email("owner")]);
    const clash = await rentalsService.request(await load(secondId), chair.id, { period: { unit: "HOUR", date: addDays(start, 1), startHour: 9, endHour: 13 } });
    await expect(rentalsService.request(await load(renterId), chair.id, { period: { unit: "DAY", startDate: start, endDate: start } })).rejects.toMatchObject({ code: "RENTAL_DUPLICATE" });

    const incoming = await rentalsService.listIncoming(await load(ownerId), { page: 1, limit: 20, statuses: ["PENDING"] });
    expect(incoming.items.map((item) => item.rental.id).sort()).toEqual([days.rental.id, clash.rental.id].sort());

    const { autoDeclined } = await rentalsService.accept(await load(ownerId), days.rental.id);
    expect(autoDeclined).toBe(1);
    expect(await prisma.chairRental.findUniqueOrThrow({ where: { id: clash.rental.id } })).toMatchObject({ status: "DECLINED", autoDeclined: true });
    await expect(rentalsService.request(await load(secondId), chair.id, { period: { unit: "DAY", startDate: addDays(start, 2), endDate: addDays(start, 3) } })).rejects.toMatchObject({ code: "CHAIR_NOT_AVAILABLE" });

    const mine = await rentalsService.listMine(await load(renterId), { page: 1, limit: 20 });
    expect(mine.items[0]).toMatchObject({ location: { addressLine1: "Σοφοκλέους 12" }, organization: { publicName: "Rental Clinic" } });

    await expect(chairsService.delete(await load(ownerId), chair.id)).rejects.toMatchObject({ code: "CHAIR_IN_USE" });
    await expect(practicesService.setLocationActive(await load(ownerId), location.id, false)).rejects.toMatchObject({ code: "LOCATION_IN_USE", details: { blockers: ["CHAIR_RENTALS"] } });

    const actions = (await prisma.auditLog.findMany({ where: { entityType: "chair_rental", actorUserId: { in: [ownerId, renterId, secondId] } } })).map((row) => row.action);
    expect(actions).toEqual(expect.arrayContaining(["rentals.requested", "rentals.accepted", "rentals.auto_declined"]));
  });

  it("rating after the rental: both sides rate, then ratings show on requests and in Find a chair", async () => {
    const ownerId = await createUser("host2", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    const renterId = await createUser("renter2", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    const adminId = await createUser("admin2", {});
    await prisma.platformRoleAssignment.create({ data: { userId: adminId, role: "VERIFICATION_ADMIN" } });
    const load = (id: string) => usersService.loadSignedInUser(id);
    const { location } = await practicesService.createClinic(await load(ownerId), { publicName: "Rated Clinic", location: address });
    await practicesService.reviewLocation(await load(adminId), location.id, "APPROVED", null);
    const { chair } = await chairsService.create(await load(ownerId), location.id, chairInput);
    await chairsService.publish(await load(ownerId), chair.id);

    // A rental that ended yesterday (the service never creates past rentals, so it is written directly).
    const day = 86_400_000;
    const past = await prisma.chairRental.create({
      data: {
        chairId: chair.id, renterId, unit: "DAY", startsAt: new Date(Date.now() - 3 * day), endsAt: new Date(Date.now() - day), quantity: 2,
        unitPriceMinor: 8000, totalMinor: 16000, status: "ACCEPTED", decidedAt: new Date(Date.now() - 5 * day), decidedById: ownerId,
      },
    });

    await rentalsService.rate(await load(renterId), past.id, { stars: 5, comment: "Excellent" });
    expect((await rentalsService.hostRatings([ownerId])).get(ownerId)).toBeUndefined();
    await expect(rentalsService.rate(await load(renterId), past.id, { stars: 4 })).rejects.toMatchObject({ code: "RENTAL_REVIEW_EXISTS" });
    await rentalsService.rate(await load(ownerId), past.id, { stars: 4 });

    expect((await rentalsService.hostRatings([ownerId])).get(ownerId)).toEqual({ average: 5, count: 1 });
    const incoming = await rentalsService.listIncoming(await load(ownerId), { page: 1, limit: 20 });
    expect(incoming.items[0]).toMatchObject({ renterRating: { average: 4, count: 1 }, hostRating: { average: 5, count: 1 } });
    const found = await chairsService.searchPublished(await load(renterId), { page: 1, limit: 100 });
    expect(found.items.find((item) => item.chair.id === chair.id)?.hostRating).toEqual({ average: 5, count: 1 });
  });

  it("cancel up to 48h before → time free again → 3rd cancellation blocks for 14 days → hours and services saved", async () => {
    const ownerId = await createUser("host3", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    const renterId = await createUser("renter3", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    const adminId = await createUser("admin3", {});
    await prisma.platformRoleAssignment.create({ data: { userId: adminId, role: "VERIFICATION_ADMIN" } });
    const load = (id: string) => usersService.loadSignedInUser(id);
    const { location } = await practicesService.createClinic(await load(ownerId), { publicName: "Cancel Clinic", location: address });
    await practicesService.reviewLocation(await load(adminId), location.id, "APPROVED", null);
    const { chair } = await chairsService.create(await load(ownerId), location.id, chairInput);
    await chairsService.publish(await load(ownerId), chair.id);

    for (const [index, offset] of [40, 41, 42].entries()) {
      const date = addDays(start, offset);
      const view = await rentalsService.request(await load(renterId), chair.id, { period: { unit: "DAY", startDate: date, endDate: date } });
      await rentalsService.accept(await load(ownerId), view.rental.id);
      const { standing } = await rentalsService.cancel(await load(ownerId), view.rental.id, "Repairs");
      expect(standing.cancellations).toBe(index + 1);
      expect(await prisma.chairRental.findUniqueOrThrow({ where: { id: view.rental.id } })).toMatchObject({ status: "CANCELLED", cancelledSide: "HOST", cancelledById: ownerId });
    }
    expect(await prisma.rentalBlock.count({ where: { userId: ownerId, side: "HOST" } })).toBe(1);
    const search = await chairsService.searchPublished(await load(renterId), { page: 1, limit: 50 });
    expect(search.items.map((item) => item.chair.id)).not.toContain(chair.id);
    await expect(rentalsService.request(await load(renterId), chair.id, { period: { unit: "DAY", startDate: addDays(start, 50), endDate: addDays(start, 50) } })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await rentalsService.standing(await load(renterId))).renter.cancellations).toBe(0);

    const { locationDetailsService } = await import("../helpers/practices");
    const week = await locationDetailsService.setOpeningHours(await load(ownerId), location.id, [{ weekday: 1, intervals: [{ opensAt: 1020, closesAt: 1260 }, { opensAt: 540, closesAt: 840 }] }]);
    expect(week.days[0]?.intervals).toEqual([{ opensAt: 540, closesAt: 840 }, { opensAt: 1020, closesAt: 1260 }]);
    expect((await locationDetailsService.getOpeningHours(await load(ownerId), location.id)).days).toEqual(week.days);
    const saved = await locationDetailsService.setServices(await load(ownerId), location.id, [
      { code: "CLEANING", customName: null, durationMinutes: 45, priceFromMinor: 4000 },
      { code: null, customName: "Νάρθηκας νυκτός", durationMinutes: 30, priceFromMinor: null },
    ]);
    expect(saved.map((item) => item.code ?? item.customName)).toEqual(["CLEANING", "Νάρθηκας νυκτός"]);
    await locationDetailsService.setServices(await load(ownerId), location.id, [saved[1]!]);
    expect(await prisma.locationService.count({ where: { locationId: location.id } })).toBe(1);
  });

  it("opening hours: shown with the chair → hourly rentals only while the clinic is open", async () => {
    const ownerId = await createUser("host4", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    const renterId = await createUser("renter4", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    const adminId = await createUser("admin4", {});
    await prisma.platformRoleAssignment.create({ data: { userId: adminId, role: "VERIFICATION_ADMIN" } });
    const load = (id: string) => usersService.loadSignedInUser(id);
    const { locationDetailsService } = await import("../helpers/practices");
    const { location } = await practicesService.createClinic(await load(ownerId), { publicName: "Hours Clinic", location: address });
    await practicesService.reviewLocation(await load(adminId), location.id, "APPROVED", null);
    const { chair } = await chairsService.create(await load(ownerId), location.id, chairInput);
    await chairsService.publish(await load(ownerId), chair.id);

    const date = addDays(start, 60);
    const weekday = ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
    await locationDetailsService.setOpeningHours(await load(ownerId), location.id, [{ weekday, intervals: [{ opensAt: 540, closesAt: 840 }, { opensAt: 1020, closesAt: 1260 }] }]);
    const found = await chairsService.findPublished(await load(renterId), chair.id);
    expect(found.openingHours).toHaveLength(1);

    await expect(rentalsService.request(await load(renterId), chair.id, { period: { unit: "HOUR", date, startHour: 18, endHour: 22 } })).rejects.toMatchObject({ details: { reason: "OUTSIDE_HOURS" } });
    const evening = await rentalsService.request(await load(renterId), chair.id, { period: { unit: "HOUR", date, startHour: 18, endHour: 21 } });
    expect((await rentalsService.accept(await load(ownerId), evening.rental.id)).view.rental.toSnapshot().status).toBe("ACCEPTED");
  });
});
