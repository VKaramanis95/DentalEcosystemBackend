import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertTestDatabase } from "../setup";

assertTestDatabase();

// Imported after the guard so nothing connects to a non-test database.
const { prisma } = await import("@/platform/database/db");
const { giveHours } = await import("../helpers/practices");
const { usersService } = await import("@/modules/identity");
const { practicesService } = await import("../helpers/practices");
const { chairsService } = await import("@/modules/rent-a-chair");

const DOMAIN = "@chairs-flow.test.local";
const email = (name: string): string => `${name}${DOMAIN}`;
const address = { addressLine1: "Ερμού 5", postalCode: "105 63", municipality: "Αθήνα", chairCount: 2 };
const chairInput = {
  code: "Chair 1",
  description: "Bright surgery with a modern chair and full suction.",
  conditions: "Weekdays 09:00–17:00",
  exclusions: "",
  facilities: [
    { code: "SUCTION" as const, availability: "INCLUDED" as const, extraPriceMinor: null },
    { code: "DENTAL_ASSISTANT" as const, availability: "EXTRA" as const, extraPriceMinor: 3000 },
  ],
  rates: [{ unit: "DAY" as const, priceMinor: 8000, minimumUnits: 1, taxIncluded: true }],
};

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
  // Addresses, chairs, listings, facilities and prices go with the clinic (cascade).
  await prisma.organization.deleteMany({ where: { createdById: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
}

describe("chairs flow", () => {
  beforeAll(cleanUp);
  afterAll(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  it("draft → wait for the address → publish → staff check → reprice → live edit → deactivate/reactivate → chair limit → delete", async () => {
    const ownerId = await createUser("owner", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    const otherId = await createUser("other", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    const adminId = await createUser("admin", {});
    await prisma.platformRoleAssignment.create({ data: { userId: adminId, role: "VERIFICATION_ADMIN" } });
    const load = (id: string) => usersService.loadSignedInUser(id);

    const { location } = await practicesService.createClinic(await load(ownerId), { publicName: "Chair Clinic", location: address });
    const { chair } = await chairsService.create(await load(ownerId), location.id, chairInput);
    expect(chair.listing.state).toBe("DRAFT");
    await expect(chairsService.create(await load(ownerId), location.id, { ...chairInput, code: "CHAIR 1" })).rejects.toMatchObject({ code: "CHAIR_CODE_TAKEN" });
    await expect(chairsService.listForLocation(await load(otherId), location.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(chairsService.publish(await load(ownerId), chair.id)).rejects.toMatchObject({ code: "CHAIR_NOT_READY" });

    await practicesService.reviewLocation(await load(adminId), location.id, "APPROVED", null);
    await giveHours(await load(ownerId), location.id, chair.id);
    expect((await chairsService.publish(await load(ownerId), chair.id)).chair.listing.state).toBe("PUBLISHED");
    const queue = await chairsService.listForReview(await load(adminId), { page: 1, limit: 100, toCheck: true });
    expect(queue.items.map((item) => item.chair.id)).toContain(chair.id);
    const item = queue.items.find((entry) => entry.chair.id === chair.id)!;
    expect(item.owners.map((owner) => owner.email)).toEqual([email("owner")]);
    expect(item.chair.listing.facilities).toHaveLength(2);

    expect((await chairsService.review(await load(adminId), chair.id, "APPROVED", null)).listing.state).toBe("PUBLISHED");

    const repriced = await chairsService.setRates(await load(ownerId), chair.id, [
      { unit: "DAY", priceMinor: 9000, minimumUnits: 1, taxIncluded: true },
      { unit: "HOUR", priceMinor: 2500, minimumUnits: 2, taxIncluded: true },
    ]);
    expect(repriced.chair.listing.state).toBe("PUBLISHED");
    expect(await prisma.chairRateVersion.count({ where: { listingId: chair.listing.id } })).toBe(3);

    const edited = await chairsService.update(await load(ownerId), chair.id, { ...chairInput, exclusions: "No implant work" });
    expect(edited.changedLive).toBe(true);
    expect(await prisma.chairListing.findUniqueOrThrow({ where: { id: chair.listing.id } })).toMatchObject({ state: "PUBLISHED", exclusions: "No implant work", reviewedAt: null });

    await chairsService.review(await load(adminId), chair.id, "REJECTED", "Remove the brand names");
    await expect(chairsService.publish(await load(ownerId), chair.id)).rejects.toMatchObject({ code: "CHAIR_DEACTIVATED" });
    expect((await chairsService.review(await load(adminId), chair.id, "APPROVED", null)).listing.state).toBe("PUBLISHED");

    const second = await chairsService.create(await load(ownerId), location.id, { ...chairInput, code: "Chair 2" });
    await expect(chairsService.create(await load(ownerId), location.id, { ...chairInput, code: "Chair 3" })).rejects.toMatchObject({ code: "CHAIR_LIMIT_REACHED", details: { limit: 2 } });
    await chairsService.delete(await load(ownerId), second.chair.id);

    await chairsService.delete(await load(ownerId), chair.id);
    expect(await prisma.chairRateVersion.count({ where: { listingId: chair.listing.id } })).toBe(0);

    const actions = (await prisma.auditLog.findMany({ where: { entityType: "chair", entityId: chair.id } })).map((row) => row.action);
    expect(actions).toEqual(expect.arrayContaining(["chairs.created", "chairs.published", "chairs.reviewed", "chairs.rates_changed", "chairs.updated", "chairs.deleted"]));
  });
});
