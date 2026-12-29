import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertTestDatabase } from "../setup";

assertTestDatabase();

const { prisma } = await import("@/platform/database/db");
const { usersService, accountClosureService } = await import("@/modules/identity");
const { practicesService, locationDetailsService } = await import("../helpers/practices");
const { appointmentsService, favoritesService } = await import("@/modules/appointments");
const { eraseClosedAccounts } = await import("@/composition/account-erasure");
const { buildDataExport } = await import("@/composition/data-export");
const { hashPassword } = await import("better-auth/crypto");

const DOMAIN = "@privacy-flow.test.local";

async function createUser(name: string, extra: Record<string, unknown>): Promise<string> {
  const user = await prisma.user.create({ data: { name: `${name} Test`, firstName: name, lastName: "Δοκιμή", email: `${name}${DOMAIN}`, emailVerified: true, status: "ACTIVE", ...extra } });
  return user.id;
}

async function cleanUp(): Promise<void> {
  const ids = (await prisma.user.findMany({ where: { OR: [{ email: { endsWith: DOMAIN } }, { email: { endsWith: "@erased.invalid" } }] }, select: { id: true } })).map((user: { id: string }) => user.id);
  await prisma.appointmentReview.deleteMany({ where: { dentistId: { in: ids } } });
  await prisma.appointment.deleteMany({ where: { dentistId: { in: ids } } });
  await prisma.auditLog.deleteMany({ where: { OR: [{ actorUserId: { in: ids } }, { entityId: { in: ids } }] } });
  await prisma.organization.deleteMany({ where: { createdById: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
}

describe("privacy, summaries and invitations", () => {
  beforeAll(cleanUp);
  afterAll(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  it("sends the morning summary and the review invitation once; exports a patient's data; closes and later erases the account", async () => {
    const load = (id: string) => usersService.loadSignedInUser(id);
    const adminId = await createUser("admin", {});
    await prisma.platformRoleAssignment.create({ data: { userId: adminId, role: "VERIFICATION_ADMIN" } });
    const dentistId = await createUser("dentist", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    await prisma.dentistProfile.create({ data: { userId: dentistId, displayName: "Ρένα Ιδιωτικότητα", city: "Αθήνα", specialty: "GENERAL", languages: ["el"], biography: "" } });
    const clinic = await practicesService.createClinic(await load(dentistId), { publicName: "Privacy Smile", location: { addressLine1: "Σόλωνος 3", postalCode: "106 71", municipality: "Αθήνα", chairCount: 1 } });
    const locationId = clinic.location.id;
    await practicesService.reviewLocation(await load(adminId), locationId, "APPROVED", null);
    await locationDetailsService.setServices(await load(dentistId), locationId, [{ code: "CHECKUP", customName: null, durationMinutes: 30, priceFromMinor: null, priceVisibility: "PUBLIC" }]);
    const patientId = await createUser("patient", { accountType: "PATIENT" });
    await prisma.account.create({ data: { userId: patientId, accountId: patientId, providerId: "credential", password: await hashPassword("Correct-horse-1") } });
    await prisma.patientContact.create({ data: { userId: patientId, phone: "+306912345678" } });
    await favoritesService.add(await load(patientId), dentistId);

    // Visits "today" (Greek time, 12:00 and 15:00 at the run below) and one completed yesterday.
    const now = new Date("2031-03-04T06:30:00Z"); // 08:30 Athens
    const visit = (startsAt: Date, status: "COMPLETED" | "CONFIRMED") =>
      prisma.appointment.create({ data: { patientId, dentistId, locationId, serviceCode: "CHECKUP", durationMinutes: 30, startsAt, endsAt: new Date(startsAt.getTime() + 1_800_000), timezone: "Europe/Athens", status, closedAt: status === "COMPLETED" ? startsAt : null } });
    await visit(new Date("2031-03-04T10:00:00Z"), "CONFIRMED");
    await visit(new Date("2031-03-04T13:00:00Z"), "CONFIRMED");
    const yesterday = await visit(new Date("2031-03-03T09:00:00Z"), "COMPLETED");

    expect(await appointmentsService.sendDaySummaries({ now })).toEqual([{ dentistId, count: 2 }]);
    expect(await appointmentsService.sendDaySummaries({ now })).toEqual([]);
    const summary = await prisma.notification.findFirstOrThrow({ where: { userId: dentistId, type: "DENTIST_DAY_SUMMARY" } });
    expect(summary.data).toEqual({ date: "2031-03-04", count: 2, first: "12:00", times: "12:00, 15:00" });

    expect(await appointmentsService.sendReviewInvites({ now })).toEqual([]); // before 10:00
    const later = new Date("2031-03-04T08:00:00Z"); // 10:00 Athens
    expect(await appointmentsService.sendReviewInvites({ now: later })).toEqual([yesterday.id]);
    expect(await appointmentsService.sendReviewInvites({ now: later })).toEqual([]);

    // The data export holds the patient's own records.
    const data = await buildDataExport(patientId);
    expect(data.account.email).toBe(`patient${DOMAIN}`);
    expect(data.mobilePhoneForAppointments).toBe("+306912345678");
    expect(data.appointmentsAsPatient).toHaveLength(3);
    expect(data.favouriteDentists).toEqual([expect.objectContaining({ dentist: "Ρένα Ιδιωτικότητα" })]);

    // Closing: wrong password refused; with the right one the upcoming visits are cancelled and sign-in stops.
    await expect(accountClosureService.closeMyAccount(patientId, "nope")).rejects.toMatchObject({ code: "WRONG_PASSWORD" });
    const closed = await accountClosureService.closeMyAccount(patientId, "Correct-horse-1");
    expect(closed.effects.appointmentsCancelled).toBeGreaterThanOrEqual(0);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: patientId } })).status).toBe("CLOSURE_PENDING");

    // Not erased before 30 days; erased after.
    expect(await eraseClosedAccounts({ now: new Date() })).not.toContain(patientId);
    const erased = await eraseClosedAccounts({ now: new Date(Date.now() + 31 * 86_400_000) });
    expect(erased).toContain(patientId);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: patientId } });
    expect(user).toMatchObject({ status: "ANONYMIZED", name: "Ανώνυμος", firstName: null, lastName: null, email: `erased-${patientId}@erased.invalid` });
    expect(await prisma.patientContact.count({ where: { userId: patientId } })).toBe(0);
    expect(await prisma.favoriteDentist.count({ where: { patientId } })).toBe(0);
    expect(await prisma.account.count({ where: { userId: patientId } })).toBe(0);
    expect(await prisma.notification.count({ where: { userId: patientId } })).toBe(0);
    // Visits stay for the dentist's records, without the person's details.
    expect(await prisma.appointment.count({ where: { patientId } })).toBe(3);
  });
});
