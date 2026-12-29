import "dotenv/config";
import { rolesWithPermission, usersService } from "@/modules/identity";
import { dentistSlug } from "@/modules/directory";
import { appointmentsService, reviewsService } from "@/modules/appointments";
import { disconnectDatabase, prisma } from "@/platform/database/db";

/**
 * Runs the whole review flow on the development database, without waiting for a visit's day:
 *   1. the patient books the dentist's first free time,
 *   2. the visit is moved 2 hours into the past (only this test visit),
 *   3. the dentist marks it completed,
 *   4. the patient reviews it (5 stars and a comment),
 *   5. a staff member approves the comment, so it shows on the dentist's public page.
 *
 *   npm run demo:review-flow
 *   npm run demo:review-flow -- --dentist dentist@example.gr --patient patient@example.gr --admin admin@example.gr
 *   npm run demo:review-flow -- --comment "Άλλο σχόλιο" --stars 4
 *
 * Without emails it takes the first patient account, the first listed dentist with a free time and the first staff
 * member who may approve reviews. It uses the same services as the site (same rules and notifications).
 * It refuses to run when NODE_ENV is production.
 */

const DEMO_PHONE = "+306900000000";
const DEFAULT_COMMENT = "Ο γιατρός ήταν σούπερ καλός! Πολύ προσεκτικός, ευγενικός και εξήγησε τα πάντα με υπομονή.";

function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index > -1 ? process.argv[index + 1] : undefined;
}

async function userByEmail(email: string, what: string): Promise<string> {
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() }, select: { id: true } });
  if (!user) throw new Error(`No account with the email ${email} (${what}).`);
  return user.id;
}

async function pickPatient(): Promise<string> {
  const email = option("patient");
  if (email) return userByEmail(email, "patient");
  const patient = await prisma.user.findFirst({ where: { accountType: "PATIENT", status: "ACTIVE" }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!patient) throw new Error("No active patient account. Register one on the site, or pass --patient <email>.");
  return patient.id;
}

async function pickAdmin(): Promise<string> {
  const email = option("admin");
  if (email) return userByEmail(email, "admin");
  const roles = rolesWithPermission("verification.review");
  const staff = await prisma.platformRoleAssignment.findFirst({ where: { role: { in: roles as never }, revokedAt: null }, orderBy: { grantedAt: "asc" }, select: { userId: true } });
  if (!staff) throw new Error("No staff member who may approve reviews. Create one with npm run admin:create, or pass --admin <email>.");
  return staff.userId;
}

/** The dentist and their first free time (own address or rented chair). */
async function pickDentistAndTime(): Promise<{ dentistId: string; locationId: string; serviceId: string; date: string; time: string; clinicName: string; service: string }> {
  const email = option("dentist");
  const ids = email
    ? [await userByEmail(email, "dentist")]
    : (await prisma.user.findMany({ where: { accountType: "DENTIST", verificationStatus: "VERIFIED", dentistProfile: { isNot: null } }, select: { id: true }, take: 20 })).map((user: { id: string }) => user.id);
  if (!ids.length) throw new Error("No verified dentist with a profile.");
  for (const item of await appointmentsService.nextTimes(ids, { days: 1 })) {
    const place = item.places.find((candidate) => candidate.days.length);
    if (place) {
      return {
        dentistId: item.dentistId,
        locationId: place.locationId,
        serviceId: place.service.id,
        date: place.days[0]!.date,
        time: place.days[0]!.times[0]!,
        clinicName: place.clinicName,
        service: place.service.code ?? place.service.customName ?? "",
      };
    }
  }
  throw new Error(
    email
      ? `${email} has no free time in the next two weeks (approved address, patient hours and services needed; days off close times).`
      : "No listed dentist has a free time in the next two weeks. Pass --dentist <email> of one with an approved address, patient hours and services.",
  );
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === "production") throw new Error("This demo changes data; it does not run in production.");
  const stars = Number(option("stars") ?? 5);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new Error("--stars must be 1 to 5.");
  const comment = option("comment") ?? DEFAULT_COMMENT;

  const patient = await usersService.loadSignedInUser(await pickPatient());
  const admin = await usersService.loadSignedInUser(await pickAdmin());
  const choice = await pickDentistAndTime();
  const dentist = await usersService.loadSignedInUser(choice.dentistId);

  console.log(`1. ${patient.email} books ${choice.service} with ${dentist.email} at ${choice.clinicName}, ${choice.date} ${choice.time}`);
  // A patient without a mobile yet gets a test number (development only), as booking needs one.
  const phone = (await appointmentsService.myPhone(patient)) ? null : DEMO_PHONE;
  if (phone) console.log(`   (no mobile saved for ${patient.email}: the test number ${phone} is saved)`);
  const booked = await appointmentsService.book(patient, { dentistId: choice.dentistId, locationId: choice.locationId, serviceId: choice.serviceId, date: choice.date, time: choice.time, note: "Δοκιμαστικό ραντεβού (demo)", phone });
  const appointmentId = booked.appointment.id;
  const minutes = booked.appointment.toSnapshot().durationMinutes;

  console.log("2. The visit is moved 2 hours into the past (this test visit only)");
  const startsAt = new Date(Date.now() - 2 * 60 * 60 * 1000);
  await prisma.appointment.update({ where: { id: appointmentId }, data: { startsAt, endsAt: new Date(startsAt.getTime() + minutes * 60_000) } });

  console.log("3. The dentist marks it completed");
  await appointmentsService.complete(dentist, appointmentId);

  console.log(`4. The patient reviews it: ${"★".repeat(stars)} «${comment}»`);
  const review = await reviewsService.create(patient, appointmentId, { rating: stars, comment });

  console.log(`5. ${admin.email} approves the comment`);
  await reviewsService.moderate(admin, review.review.id, { part: "COMMENT", decision: "APPROVED" });

  const profile = await prisma.dentistProfile.findUnique({ where: { userId: choice.dentistId }, select: { displayName: true } });
  const slug = dentistSlug(profile?.displayName ?? dentist.name, choice.dentistId);
  const summary = await reviewsService.listPublic(slug, { page: 1, limit: 1 });
  console.log("");
  console.log(`Done. ${profile?.displayName ?? dentist.name}: ★ ${summary.summary.average} (${summary.summary.count} reviews)`);
  console.log(`Dentist's page:   http://localhost:3000/gr/el/find-dentist/${slug}#reviews`);
  console.log("Patient sees it:  My appointments → Past   ·   Dentist: Appointments → Reviews (can reply)");
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? `Stopped: ${error.message}` : error);
    process.exitCode = 1;
  })
  .finally(() => disconnectDatabase());
