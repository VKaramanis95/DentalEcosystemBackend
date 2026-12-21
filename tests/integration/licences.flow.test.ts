import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertTestDatabase } from "../setup";

assertTestDatabase();

// Imported after the guard so nothing connects to a non-test database.
const { auth } = await import("@/modules/identity");
const { prisma } = await import("@/platform/database/db");
const { usersService } = await import("@/modules/identity");
const { licencesService } = await import("@/modules/verification");

const DOMAIN = "@licences-flow.test.local";
const password = "correct-horse-battery-staple";
const email = (name: string): string => `${name}${DOMAIN}`;
const details = { registrationNumber: " 12345 ", issuingBody: "Dental Association of Attica", country: "gr" };

async function signUp(name: string, accountType: string): Promise<string> {
  const response = await auth.api.signUpEmail({
    body: { name: `${name} Test`, firstName: name, lastName: "Test", email: email(name), password, accountType } as never,
    asResponse: true,
  });
  expect(response.status).toBe(200);
  return (await prisma.user.findUniqueOrThrow({ where: { email: email(name) } })).id;
}

async function createVerificationAdmin(): Promise<string> {
  const user = await prisma.user.create({
    data: { name: "Verifier Test", firstName: "Verifier", lastName: "Test", email: email("verifier"), emailVerified: true, status: "ACTIVE" },
  });
  await prisma.platformRoleAssignment.create({ data: { userId: user.id, role: "VERIFICATION_ADMIN" } });
  return user.id;
}

async function cleanUp(): Promise<void> {
  const users = await prisma.user.findMany({ where: { email: { endsWith: DOMAIN } }, select: { id: true } });
  const ids = users.map((user: { id: string }) => user.id);
  await prisma.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: ids } }, { entityId: { in: ids } }] } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
}

describe("professional licence flow", () => {
  beforeAll(cleanUp);
  afterAll(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  it("dentist submits, corrects, is rejected, resubmits and is verified; the history is kept", async () => {
    const dentistId = await signUp("dentist", "DENTIST");
    const adminId = await createVerificationAdmin();
    const dentist = () => usersService.loadSignedInUser(dentistId);
    const admin = await usersService.loadSignedInUser(adminId);

    expect(await licencesService.getMine(await dentist())).toEqual({ required: true, licence: null });

    const first = await licencesService.submit(await dentist(), details);
    expect(first).toMatchObject({ registrationNumber: "12345", country: "GR", status: "PENDING" });

    const corrected = await licencesService.submit(await dentist(), { ...details, registrationNumber: "12346" });
    expect(corrected.id).toBe(first.id);
    expect(await prisma.professionalLicence.count({ where: { userId: dentistId } })).toBe(1);

    const queue = await licencesService.listForReview(admin, { page: 1, limit: 100, status: "PENDING" });
    const mine = queue.items.find((item) => item.licence.id === first.id);
    expect(mine?.owner).toMatchObject({ email: email("dentist"), accountType: "DENTIST" });

    await licencesService.review(admin, first.id, "REJECTED", "Number not found in the register");
    expect((await dentist()).verificationStatus).toBe("REJECTED");
    expect((await licencesService.getMine(await dentist())).licence).toMatchObject({ status: "REJECTED", rejectionReason: "Number not found in the register" });

    const second = await licencesService.submit(await dentist(), { ...details, registrationNumber: "54321" });
    expect(second.id).not.toBe(first.id);
    expect((await dentist()).verificationStatus).toBe("PENDING");

    await licencesService.review(admin, second.id, "VERIFIED", null);
    expect((await dentist()).isProfessionallyVerified()).toBe(true);
    await expect(licencesService.submit(await dentist(), details)).rejects.toMatchObject({ code: "LICENCE_ALREADY_VERIFIED" });

    expect(await prisma.professionalLicence.count({ where: { userId: dentistId } })).toBe(2);
    const actions = (await prisma.auditLog.findMany({ where: { entityType: "professional_licence", entityId: { in: [first.id, second.id] } }, orderBy: { createdAt: "asc" } })).map((row) => row.action);
    expect(actions).toEqual(["licences.submitted", "licences.corrected", "licences.reviewed", "licences.submitted", "licences.reviewed"]);
  });

  it("refuses a licence for a patient and keeps a licence away from other account types", async () => {
    const patientId = await signUp("patient", "PATIENT");
    const patient = await usersService.loadSignedInUser(patientId);
    expect(await licencesService.getMine(patient)).toEqual({ required: false, licence: null });
    await expect(licencesService.submit(patient, details)).rejects.toMatchObject({ code: "LICENCE_NOT_REQUIRED" });
  });

  it("deletes the licences with their owner", async () => {
    const technicianId = await signUp("technician", "DENTAL_TECHNICIAN");
    await licencesService.submit(await usersService.loadSignedInUser(technicianId), details);
    await prisma.user.delete({ where: { id: technicianId } });
    expect(await prisma.professionalLicence.count({ where: { userId: technicianId } })).toBe(0);
  });
});
