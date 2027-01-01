import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertTestDatabase } from "../setup";
import { addDays, zonedDate } from "@/platform/utils/zoned-time";

assertTestDatabase();

// Imported after the guard so nothing connects to a non-test database.
const { prisma } = await import("@/platform/database/db");
const { giveHours, practicesService } = await import("../helpers/practices");
const { usersService } = await import("@/modules/identity");
const { licencesService } = await import("@/modules/verification");
const { chairsService, rentalsService } = await import("@/modules/rent-a-chair");
const { notificationsService } = await import("@/modules/notifications");

const DOMAIN = "@notifications-flow.test.local";
const email = (name: string): string => `${name}${DOMAIN}`;
const address = { addressLine1: "Ερμού 5", postalCode: "105 63", municipality: "Αθήνα", chairCount: 1, phone: "+30 210 4444444" };
const chairInput = {
  code: "Chair N",
  description: "Bright surgery with a modern chair and full suction.",
  conditions: "",
  exclusions: "",
  facilities: [],
  rates: [{ unit: "DAY" as const, priceMinor: 8000, minimumUnits: 1, taxIncluded: true }],
};
const start = addDays(zonedDate(new Date(), "Europe/Athens"), 40);

async function createUser(name: string, extra: Record<string, unknown>): Promise<string> {
  const user = await prisma.user.create({ data: { name: `${name} Test`, firstName: name, lastName: "Test", email: email(name), emailVerified: true, status: "ACTIVE", ...extra } });
  return user.id;
}

async function cleanUp(): Promise<void> {
  const users = await prisma.user.findMany({ where: { email: { endsWith: DOMAIN } }, select: { id: true } });
  const ids = users.map((user: { id: string }) => user.id);
  await prisma.auditLog.deleteMany({ where: { actorUserId: { in: ids } } });
  await prisma.organization.deleteMany({ where: { createdById: { in: ids } } });
  // Notifications and licences go with the user (cascade).
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
}

const types = async (userId: string) => (await prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, select: { type: true } })).map((row) => row.type);

describe("notifications flow", () => {
  beforeAll(cleanUp);
  afterAll(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  it("follows a dentist from licence to rental, and tells staff what waits for a check", async () => {
    const dentistId = await createUser("dentist", { accountType: "DENTIST", verificationStatus: "PENDING" });
    const renterId = await createUser("renter", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    const checkerId = await createUser("checker", {});
    await prisma.platformRoleAssignment.create({ data: { userId: checkerId, role: "VERIFICATION_ADMIN" } });
    const catalogueId = await createUser("catalogue", {});
    await prisma.platformRoleAssignment.create({ data: { userId: catalogueId, role: "CATALOGUE_ADMIN" } });
    const load = (id: string) => usersService.loadSignedInUser(id);

    // Licence: staff who check licences hear about it; the dentist hears the decision.
    const licence = await licencesService.submit(await load(dentistId), { registrationNumber: "77001", issuingBody: "Οδοντιατρικός Σύλλογος Αθηνών", country: "GR" });
    await licencesService.review(await load(checkerId), licence.id, "VERIFIED", null);
    expect(await types(dentistId)).toEqual(["LICENCE_APPROVED"]);

    // Clinic address: staff check it, the owner hears the decision.
    const { location } = await practicesService.createClinic(await load(dentistId), { publicName: "Notify Clinic", location: address });
    await practicesService.reviewLocation(await load(checkerId), location.id, "APPROVED", null);

    // Chair: staff hear it was published.
    const { chair } = await chairsService.create(await load(dentistId), location.id, chairInput);
    await giveHours(await load(dentistId), location.id, chair.id);
    await chairsService.publish(await load(dentistId), chair.id);
    expect(await types(checkerId)).toEqual(["ADMIN_LICENCE_SUBMITTED", "ADMIN_LOCATION_SUBMITTED", "ADMIN_CHAIR_PUBLISHED"]);
    expect(await types(catalogueId)).toEqual([]);

    // Rental: the owner hears of the request, the renter of the decision.
    const request = await rentalsService.request(await load(renterId), chair.id, { period: { unit: "DAY", startDate: start, endDate: start } });
    await rentalsService.accept(await load(dentistId), request.rental.id);
    expect(await types(dentistId)).toEqual(["LICENCE_APPROVED", "LOCATION_APPROVED", "RENTAL_REQUESTED"]);
    expect(await types(renterId)).toEqual(["RENTAL_ACCEPTED"]);

    // The bell: list, count, mark read; emails wait in the outbox.
    const { items, meta } = await notificationsService.list(dentistId, { page: 1, limit: 20 });
    expect(items[0]).toMatchObject({ type: "RENTAL_REQUESTED", link: "/dashboard/dentist/locations?view=owner", data: { code: "Chair N", unit: "DAY" } });
    expect(meta.unread).toBe(3);
    expect(await notificationsService.markRead(renterId, items[0]!.id)).toBe(false);
    expect(await notificationsService.markRead(dentistId, items[0]!.id)).toBe(true);
    expect(await notificationsService.unreadCount(dentistId)).toBe(2);
    expect(await prisma.notification.count({ where: { userId: dentistId, emailWanted: true, emailedAt: null } })).toBe(3);
  });

  it("publishes a chair the owner published before the address was approved, when staff approve it", async () => {
    const ownerId = await createUser("early", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    const checkerId = await createUser("checker2", {});
    await prisma.platformRoleAssignment.create({ data: { userId: checkerId, role: "VERIFICATION_ADMIN" } });
    const load = (id: string) => usersService.loadSignedInUser(id);
    const { location } = await practicesService.createClinic(await load(ownerId), { publicName: "Early Clinic", location: { ...address, addressLine1: "Ερμού 7" } });
    const { chair } = await chairsService.create(await load(ownerId), location.id, chairInput);
    await giveHours(await load(ownerId), location.id, chair.id);
    expect((await chairsService.publish(await load(ownerId), chair.id)).waitingForAddress).toBe(true);
    expect(await prisma.chairListing.findUniqueOrThrow({ where: { resourceId: chair.id } })).toMatchObject({ state: "DRAFT", publishWhenApproved: true });

    await practicesService.reviewLocation(await load(checkerId), location.id, "APPROVED", null);
    expect(await prisma.chairListing.findUniqueOrThrow({ where: { resourceId: chair.id } })).toMatchObject({ state: "PUBLISHED", publishWhenApproved: false });
    expect(await types(ownerId)).toEqual(["LOCATION_APPROVED", "CHAIRS_PUBLISHED"]);
  });

  it("sends each waiting email once, even when two runs meet, and keeps a failed one for later (30 Dec 2026)", async () => {
    const reader = await createUser("ClaimReader", { accountType: "PATIENT" });
    await prisma.notification.updateMany({ where: { emailWanted: true, emailedAt: null }, data: { emailedAt: new Date() } });
    for (const link of ["/x", "/y", "/z"]) await notificationsService.toUsers([reader], { type: "APPOINTMENT_REMINDER", data: {}, link });
    const sent: string[] = [];
    let down = true;
    const mailer = {
      send: async (message: { to: string; subject: string; text: string }) => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        if (down && sent.length === 2) throw new Error("timeout");
        sent.push(message.to);
      },
    };
    const options = { enabled: true, websiteUrl: "https://dental.gr" };
    const runs = await Promise.all([notificationsService.sendPendingEmails(mailer, options), notificationsService.sendPendingEmails(mailer, options)]);
    expect(runs[0]! + runs[1]!).toBe(2);
    expect(sent).toHaveLength(2);
    const left = await prisma.notification.findMany({ where: { userId: reader, emailedAt: null }, select: { emailClaimedAt: true } });
    expect(left).toEqual([{ emailClaimedAt: null }]);
    down = false;
    expect(await notificationsService.sendPendingEmails(mailer, options)).toBe(1);
    expect(await prisma.notification.count({ where: { userId: reader, emailedAt: null } })).toBe(0);
  });
});

