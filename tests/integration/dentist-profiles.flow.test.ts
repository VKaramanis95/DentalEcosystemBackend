import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertTestDatabase } from "../setup";

assertTestDatabase();

// Imported after the guard so nothing connects to a non-test database.
const { auth } = await import("@/modules/identity");
const { prisma } = await import("@/platform/database/db");
const { usersService } = await import("@/modules/identity");
const { dentistProfilesService } = await import("@/modules/profiles");

const DOMAIN = "@dentist-profiles-flow.test.local";
const email = (name: string): string => `${name}${DOMAIN}`;

async function signUp(name: string, accountType: string): Promise<string> {
  const response = await auth.api.signUpEmail({
    body: { name: `${name} Test`, firstName: name, lastName: "Test", email: email(name), password: "correct-horse-battery-staple", accountType } as never,
    asResponse: true,
  });
  expect(response.status).toBe(200);
  return (await prisma.user.findUniqueOrThrow({ where: { email: email(name) } })).id;
}

async function cleanUp(): Promise<void> {
  const users = await prisma.user.findMany({ where: { email: { endsWith: DOMAIN } }, select: { id: true } });
  const ids = users.map((user: { id: string }) => user.id);
  await prisma.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: ids } }, { entityId: { in: ids } }] } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
}

describe("dentist profile flow", () => {
  beforeAll(cleanUp);
  afterAll(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  it("creates, updates and deletes the profile with the account", async () => {
    const id = await signUp("maria", "DENTIST");
    const dentist = await usersService.loadSignedInUser(id);
    expect(await dentistProfilesService.getMine(dentist)).toEqual({ profile: null, suggestedDisplayName: "Dr. maria Test", professionallyVerified: false });

    await dentistProfilesService.saveMine(dentist, { displayName: "Dr. Maria Test", city: "Athens", specialty: "ORTHODONTICS", phone: "+30 210 1234567", languages: ["el", "en"], biography: "Line one\n\nLine two" });
    const saved = await dentistProfilesService.saveMine(dentist, { displayName: "Dr. Maria Test", city: "Patra", specialty: "ORTHODONTICS", phone: null, languages: [], biography: "" });
    expect(saved).toMatchObject({ city: "Patra", phone: null, languages: [], biography: "" });
    const english = await dentistProfilesService.saveMine(dentist, { displayName: "Dr. Μαρία Τεστ", city: "Patra", specialty: "ORTHODONTICS", displayNameLatin: "Dr. Maria Test", biography: "Ορθοδοντικός.", biographyEn: "Orthodontist." });
    expect([english.displayNameLatin, english.biographyEn]).toEqual(["Dr. Maria Test", "Orthodontist."]);
    expect(await prisma.dentistProfile.count({ where: { userId: id } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: "dentist_profiles.saved", entityId: id } })).toBe(3);

    await prisma.user.delete({ where: { id } });
    expect(await prisma.dentistProfile.count({ where: { userId: id } })).toBe(0);
  });

  it("refuses a profile for a patient", async () => {
    const patient = await usersService.loadSignedInUser(await signUp("patient", "PATIENT"));
    await expect(dentistProfilesService.getMine(patient)).rejects.toMatchObject({ code: "PROFILE_NOT_AVAILABLE" });
  });
});
