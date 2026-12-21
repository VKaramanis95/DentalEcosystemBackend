import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertTestDatabase } from "../setup";

assertTestDatabase();

// Imported after the guard so nothing connects to a non-test database.
const { prisma } = await import("@/platform/database/db");
const { usersService } = await import("@/modules/identity");
const { practicesService } = await import("../helpers/practices");

const DOMAIN = "@practices-flow.test.local";
const email = (name: string): string => `${name}${DOMAIN}`;
const address = { addressLine1: "Κηφισίας 10", postalCode: "151 25", municipality: "Μαρούσι", chairCount: 2 };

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

describe("practices flow", () => {
  beforeAll(cleanUp);
  afterAll(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  it("clinic → premises review → associate request → approval → revoke, all audited", async () => {
    const ownerId = await createUser("owner", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    const associateId = await createUser("associate", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    const pendingId = await createUser("pending", { accountType: "DENTIST", verificationStatus: "PENDING" });
    const adminId = await createUser("admin", {});
    await prisma.platformRoleAssignment.create({ data: { userId: adminId, role: "VERIFICATION_ADMIN" } });
    const load = (id: string) => usersService.loadSignedInUser(id);

    await expect(practicesService.createClinic(await load(pendingId), { publicName: "Nope", location: address })).rejects.toMatchObject({ code: "PROFESSIONAL_NOT_VERIFIED" });

    const { organization, location } = await practicesService.createClinic(await load(ownerId), { publicName: "Smile Clinic", legalName: "Smile IKE", location: address });
    expect(location).toMatchObject({ reviewState: "PENDING", postalCode: "15125" });
    expect((await practicesService.searchLocations(await load(associateId), { page: 1, limit: 100, q: "Smile" })).items).toHaveLength(0);

    await practicesService.reviewLocation(await load(adminId), location.id, "APPROVED", null);
    const found = await practicesService.searchLocations(await load(associateId), { page: 1, limit: 100, q: "Smile" });
    expect(found.items.map((item) => item.location.id)).toContain(location.id);

    const request = await practicesService.requestToPractise(await load(associateId), location.id);
    const requests = await practicesService.listRequests(await load(ownerId), "PENDING");
    expect(requests.map((item) => item.dentist.email)).toEqual([email("associate")]);
    await practicesService.decideRequest(await load(ownerId), request.id, "APPROVED");
    const associatePractices = await practicesService.listMine(await load(associateId));
    expect(associatePractices).toEqual([expect.objectContaining({ isOwner: false, organization: expect.objectContaining({ publicName: "Smile Clinic" }) })]);

    await practicesService.endPractice(await load(ownerId), request.id);
    expect(await prisma.dentistLocation.findUniqueOrThrow({ where: { id: request.id } })).toMatchObject({ approvalState: "REVOKED" });

    const moved = await practicesService.updateLocation(await load(ownerId), location.id, { ...address, addressLine1: "Κηφισίας 12" });
    expect(moved.backToReview).toBe(true);

    const actions = (await prisma.auditLog.findMany({ where: { actorUserId: { in: [ownerId, associateId, adminId] } }, orderBy: { createdAt: "asc" } })).map((row) => row.action);
    expect(actions).toEqual(expect.arrayContaining(["clinics.created", "locations.reviewed", "practices.requested", "practices.decided", "practices.ended", "locations.updated"]));
    expect(await prisma.organizationMembership.count({ where: { organizationId: organization.id, role: "OWNER" } })).toBe(1);

    const hidden = await practicesService.setClinicActive(await load(ownerId), organization.id, false);
    expect(hidden.every((item) => !item.active)).toBe(true);
    expect(await prisma.location.findUniqueOrThrow({ where: { id: location.id } })).toMatchObject({ active: false });
    await practicesService.setClinicActive(await load(ownerId), organization.id, true);

    await practicesService.deleteClinic(await load(ownerId), organization.id);
    expect(await prisma.organization.findUnique({ where: { id: organization.id } })).toBeNull();
    expect(await prisma.location.count({ where: { organizationId: organization.id } })).toBe(0);
    expect(await prisma.dentistLocation.count({ where: { locationId: location.id } })).toBe(0);
    const ends = (await prisma.auditLog.findMany({ where: { entityId: organization.id } })).map((row) => row.action);
    expect(ends).toEqual(expect.arrayContaining(["clinics.deactivated", "clinics.reactivated", "clinics.deleted"]));
  });
});
