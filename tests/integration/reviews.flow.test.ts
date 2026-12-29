import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertTestDatabase } from "../setup";
import { fakeRequest, fakeResponse, testContext } from "../helpers/http";

assertTestDatabase();

const { prisma } = await import("@/platform/database/db");
const { usersService } = await import("@/modules/identity");
const { practicesService, locationDetailsService } = await import("../helpers/practices");
const { getPublicDentist, searchDentists } = await import("@/modules/directory");
const { appointmentsService, reviewsService, favoritesService, listDentistReviews } = await import("@/modules/appointments");

const DOMAIN = "@reviews-flow.test.local";

async function createUser(name: string, extra: Record<string, unknown>): Promise<string> {
  const user = await prisma.user.create({ data: { name: `${name} Test`, firstName: name, lastName: "Δοκιμή", email: `${name}${DOMAIN}`, emailVerified: true, status: "ACTIVE", ...extra } });
  return user.id;
}

async function cleanUp(): Promise<void> {
  const ids = (await prisma.user.findMany({ where: { email: { endsWith: DOMAIN } }, select: { id: true } })).map((user: { id: string }) => user.id);
  await prisma.appointmentReview.deleteMany({ where: { dentistId: { in: ids } } });
  await prisma.appointment.deleteMany({ where: { dentistId: { in: ids } } });
  await prisma.auditLog.deleteMany({ where: { actorUserId: { in: ids } } });
  await prisma.organization.deleteMany({ where: { createdById: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
}

async function call(handler: typeof listDentistReviews, query: Record<string, string>) {
  const { res, result } = fakeResponse();
  await handler(fakeRequest({ query }), res, testContext);
  return result as { status: number; body: { data: any; meta: any } };
}

describe("reviews flow", () => {
  beforeAll(cleanUp);
  afterAll(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  it("lets the patient review a completed visit once; texts go public after approval; stars count at once", async () => {
    const load = (id: string) => usersService.loadSignedInUser(id);
    const adminId = await createUser("admin", {});
    await prisma.platformRoleAssignment.create({ data: { userId: adminId, role: "VERIFICATION_ADMIN" } });
    const dentistId = await createUser("dentist", { accountType: "DENTIST", verificationStatus: "VERIFIED" });
    await prisma.dentistProfile.create({ data: { userId: dentistId, displayName: "Ελένη Αξιολογούμενη", city: "Αθήνα", specialty: "GENERAL", languages: ["el"], biography: "" } });
    const clinic = await practicesService.createClinic(await load(dentistId), { publicName: "Smile Review", location: { addressLine1: "Κηφισίας 1", postalCode: "151 25", municipality: "Μαρούσι", chairCount: 1 } });
    const locationId = clinic.location.id;
    await practicesService.reviewLocation(await load(adminId), locationId, "APPROVED", null);
    await locationDetailsService.setServices(await load(dentistId), locationId, [{ code: "CHECKUP", customName: null, durationMinutes: 30, priceFromMinor: null, priceVisibility: "PUBLIC" }]);
    const patientId = await createUser("Νίκος", { accountType: "PATIENT" });

    const visit = (startsAt: Date, status: "COMPLETED" | "CONFIRMED", closedAt: Date | null) =>
      prisma.appointment.create({
        data: { patientId, dentistId, locationId, serviceCode: "CHECKUP", durationMinutes: 30, startsAt, endsAt: new Date(startsAt.getTime() + 1_800_000), timezone: "Europe/Athens", status, closedAt },
      });
    const done = await visit(new Date(Date.now() - 86_400_000), "COMPLETED", new Date(Date.now() - 3_600_000));
    const old = await visit(new Date(Date.now() - 40 * 86_400_000), "COMPLETED", new Date(Date.now() - 39 * 86_400_000));
    const coming = await visit(new Date(Date.now() + 5 * 86_400_000), "CONFIRMED", null);

    const mine = await appointmentsService.listMine(await load(patientId), "past", { page: 1, limit: 20 });
    expect(mine.items.map((item) => item.appointment.id)).toEqual([done.id, old.id]);

    await expect(reviewsService.create(await load(patientId), coming.id, { rating: 5, comment: "" })).rejects.toMatchObject({ code: "REVIEW_NOT_ALLOWED", details: { reason: "NOT_COMPLETED" } });
    await expect(reviewsService.create(await load(patientId), old.id, { rating: 5, comment: "" })).rejects.toMatchObject({ details: { reason: "EXPIRED" } });
    await expect(reviewsService.create(await load(dentistId), done.id, { rating: 5, comment: "" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const created = await reviewsService.create(await load(patientId), done.id, { rating: 4, comment: "Πολύ προσεκτική και ευγενική." });
    await expect(reviewsService.create(await load(patientId), done.id, { rating: 1, comment: "" })).rejects.toMatchObject({ details: { reason: "ALREADY_REVIEWED" } });
    expect(created.author).toBe("Νίκος Δ.");

    // Stars count at once, the comment shows only once approved.
    let page = await call(listDentistReviews, { slug: dentistId });
    expect(page.body.meta.summary).toEqual({ average: 4, count: 1, stars: [0, 0, 0, 1, 0] });
    expect(page.body.data[0]).toMatchObject({ rating: 4, author: "Νίκος Δ.", comment: null, reply: null, visit: { serviceCode: "CHECKUP", clinicName: "Smile Review" } });
    expect((await call(getPublicDentist, { slug: dentistId })).body.data.rating).toEqual({ average: 4, count: 1 });
    expect((await call(searchDentists, { q: "Αξιολογούμενη" })).body.data.items[0].rating).toEqual({ average: 4, count: 1 });

    const toCheck = await reviewsService.listForModeration(await load(adminId), "TO_CHECK", { page: 1, limit: 20 });
    expect(toCheck.items.map((item) => item.review.id)).toEqual([created.review.id]);
    await expect(reviewsService.listForModeration(await load(dentistId), "TO_CHECK", { page: 1, limit: 20 })).rejects.toMatchObject({ status: 403 });
    await reviewsService.moderate(await load(adminId), created.review.id, { part: "COMMENT", decision: "APPROVED" });
    await reviewsService.reply(await load(dentistId), created.review.id, "Ευχαριστούμε πολύ!");
    await reviewsService.moderate(await load(adminId), created.review.id, { part: "REPLY", decision: "APPROVED" });
    page = await call(listDentistReviews, { slug: dentistId });
    expect(page.body.data[0]).toMatchObject({ comment: "Πολύ προσεκτική και ευγενική.", reply: "Ευχαριστούμε πολύ!" });

    // Hidden: gone from the public and the average.
    await reviewsService.setHidden(await load(adminId), created.review.id, true, "Έλεγχος");
    page = await call(listDentistReviews, { slug: dentistId });
    expect(page.body.data).toEqual([]);
    expect(page.body.meta.summary).toMatchObject({ average: null, count: 0 });
    const received = await reviewsService.listReceived(await load(dentistId), { page: 1, limit: 20 });
    expect(received.items[0]!.review.toSnapshot()).toMatchObject({ hidden: true, hiddenReason: "Έλεγχος" });

    const told = await prisma.notification.findMany({ where: { userId: dentistId } });
    expect(told.map((item: { type: string }) => item.type)).toContain("REVIEW_RECEIVED");
    const staffTold = (await prisma.notification.findMany({ where: { userId: adminId } })).map((item: { type: string }) => item.type);
    expect(staffTold.filter((type: string) => type === "ADMIN_REVIEW_TO_CHECK")).toHaveLength(2);

    // The patient sees their own review (hidden ones too) on "My reviews".
    const myReviews = await reviewsService.listMine(await load(patientId), { page: 1, limit: 20 });
    expect(myReviews.meta.total).toBe(1);
    expect(myReviews.items[0]!.dentist.id).toBe(dentistId);

    // Favourites: saved once, listed as cards, removed; the dentist cannot save.
    await favoritesService.add(await load(patientId), dentistId);
    await favoritesService.add(await load(patientId), dentistId);
    expect((await favoritesService.list(await load(patientId))).map((item) => item.id)).toEqual([dentistId]);
    await expect(favoritesService.add(await load(dentistId), dentistId)).rejects.toMatchObject({ code: "APPOINTMENT_PATIENTS_ONLY" });
    await favoritesService.remove(await load(patientId), dentistId);
    expect(await favoritesService.ids(await load(patientId))).toEqual([]);

    // The patient corrects their name.
    const renamed = await usersService.renameMe(patientId, "Νικόλαος", "Δοκιμή");
    expect(await prisma.user.findUniqueOrThrow({ where: { id: patientId }, select: { name: true, firstName: true } })).toEqual({ name: "Νικόλαος Δοκιμή", firstName: "Νικόλαος" });
    expect(renamed.name).toBe("Νικόλαος Δοκιμή");
    await usersService.renameMe(patientId, "Νικόλαος", "Δοκιμή", {}, "Nick Dokimi");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: patientId }, select: { nameLatin: true } })).nameLatin).toBe("Nick Dokimi");
  });
});
