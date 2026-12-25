import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertTestDatabase } from "../setup";

assertTestDatabase();

// Imported after the guard so nothing connects to a non-test database.
const { prisma } = await import("@/platform/database/db");
const { giveHours } = await import("../helpers/practices");
const { usersService } = await import("@/modules/identity");
const { practicesService } = await import("../helpers/practices");
const { chairsService } = await import("@/modules/rent-a-chair");
const { usernamesService } = await import("@/modules/identity");

const DOMAIN = "@find-chair-flow.test.local";
const email = (name: string): string => `${name}${DOMAIN}`;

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
  // Public usernames go with the user (cascade).
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
}

describe("username and find a chair flow", () => {
  beforeAll(cleanUp);
  afterAll(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  it("owner username approval → chair published → another dentist finds it by area, without the address", async () => {
    const ownerId = await createUser("hostowner", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    const searcherId = await createUser("searcher", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    const adminId = await createUser("admin", {});
    await prisma.platformRoleAssignment.create({ data: { userId: adminId, role: "VERIFICATION_ADMIN" } });
    const load = (id: string) => usersService.loadSignedInUser(id);
    const tag = `z${Math.random().toString(36).replace(/[^a-z]/g, "").slice(0, 6)}`;

    await expect(usernamesService.request(await load(ownerId), `${tag}.hostowner`)).rejects.toMatchObject({ code: "USERNAME_INVALID" });
    await usernamesService.request(await load(ownerId), `${tag}_chairs`);
    await expect(usernamesService.request(await load(searcherId), `${tag.toUpperCase()}_CHAIRS`)).rejects.toMatchObject({ code: "USERNAME_TAKEN" });
    await usernamesService.review(await load(adminId), ownerId, "APPROVED", null);

    const { location } = await practicesService.createClinic(await load(ownerId), {
      publicName: "Hidden Clinic", location: { addressLine1: "Μυστική 1", postalCode: "185 31", municipality: "Πειραιάς", chairCount: 2 },
    });
    await practicesService.reviewLocation(await load(adminId), location.id, "APPROVED", null);
    const { chair } = await chairsService.create(await load(ownerId), location.id, {
      code: "Chair A", description: "Quiet surgery with suction and full sterilisation.", conditions: "", exclusions: "",
      facilities: [{ code: "SUCTION", availability: "INCLUDED", extraPriceMinor: null }],
      rates: [{ unit: "DAY", priceMinor: 7000, minimumUnits: 1, taxIncluded: true }],
    });
    const search = async (extra: object = {}) => (await chairsService.searchPublished(await load(searcherId), { page: 1, limit: 100, q: "Πειραι", ...extra })).items;
    expect((await search()).map((item) => item.chair.id)).not.toContain(chair.id);

    await giveHours(await load(ownerId), location.id, chair.id);
    await chairsService.publish(await load(ownerId), chair.id);
    const found = (await search()).find((item) => item.chair.id === chair.id);
    expect(found).toMatchObject({ municipality: "Πειραιάς", hostUsername: `${tag}_chairs` });
    expect((await search({ facilities: ["SUCTION"], unit: "DAY", maxPriceMinor: 7000 })).map((item) => item.chair.id)).toContain(chair.id);
    expect((await search({ unit: "DAY", maxPriceMinor: 6999 })).map((item) => item.chair.id)).not.toContain(chair.id);
    expect((await search({ q: "ΠΕΙΡΑΙΑΣ", maxPriceMinor: 7000, sort: "price" })).map((item) => item.chair.id)).toContain(chair.id);
    expect((await chairsService.searchPublished(await load(ownerId), { page: 1, limit: 100, q: "Πειραι" })).items.map((item) => item.chair.id)).not.toContain(chair.id);

    await chairsService.unpublish(await load(ownerId), chair.id);
    await expect(chairsService.findPublished(await load(searcherId), chair.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
