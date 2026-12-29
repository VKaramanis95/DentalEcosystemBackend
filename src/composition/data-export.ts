import { requireAuth } from "@/modules/identity";
import { prisma } from "@/platform/database/db";
import { auditService } from "@/platform/audit/container";
import { AUDIT_ACTIONS } from "@/platform/audit/audit.types";
import type { RouteHandler } from "@/platform/middleware/api-handler";
import { metaFromNodeRequest } from "@/platform/utils/request-meta";

const iso = (date: Date | null | undefined) => date?.toISOString() ?? null;

/**
 * Everything the platform keeps about the signed-in user, as one JSON document (GDPR right of access, 29 Dec 2026).
 * Lives in composition because it reads every module's tables. Other people appear only as far as the user's own
 * records need them (the dentist of a visit, the patient's name on a dentist's visit), never their contact details.
 */
export async function buildDataExport(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      id: true, email: true, name: true, firstName: true, lastName: true, nameLatin: true, accountType: true, status: true,
      verificationStatus: true, emailVerified: true, createdAt: true, lastLoginAt: true, closureRequestedAt: true,
    },
  });
  const [username, profile, licences, phone, favourites, asPatient, asDentist, reviewsWritten, reviewsReceived, rentals, practices, timeOff, notifications, activity] = await Promise.all([
    prisma.publicUsername.findUnique({ where: { userId }, select: { username: true, approvedUsername: true, state: true, submittedAt: true } }),
    prisma.dentistProfile.findUnique({ where: { userId }, select: { displayName: true, displayNameLatin: true, city: true, specialty: true, phone: true, languages: true, biography: true, biographyEn: true, createdAt: true } }),
    prisma.professionalLicence.findMany({ where: { userId }, select: { registrationNumber: true, issuingBody: true, country: true, status: true, submittedAt: true, reviewedAt: true, rejectionReason: true }, orderBy: { submittedAt: "asc" } }),
    prisma.patientContact.findUnique({ where: { userId }, select: { phone: true, updatedAt: true } }),
    prisma.favoriteDentist.findMany({ where: { patientId: userId }, select: { createdAt: true, dentist: { select: { name: true, dentistProfile: { select: { displayName: true } } } } } }),
    prisma.appointment.findMany({
      where: { patientId: userId },
      orderBy: { startsAt: "asc" },
      select: {
        startsAt: true, endsAt: true, status: true, serviceCode: true, serviceName: true, priceFromMinor: true, patientNote: true,
        cancelledBy: true, cancelledAt: true, cancelReason: true, rescheduleCount: true, createdAt: true,
        dentist: { select: { name: true, dentistProfile: { select: { displayName: true } } } },
        location: { select: { addressLine1: true, municipality: true, organization: { select: { publicName: true } } } },
      },
    }),
    prisma.appointment.findMany({
      where: { dentistId: userId },
      orderBy: { startsAt: "asc" },
      select: {
        startsAt: true, endsAt: true, status: true, serviceCode: true, serviceName: true, cancelledBy: true, cancelledAt: true, cancelReason: true, createdAt: true,
        patient: { select: { firstName: true, lastName: true, name: true } },
        location: { select: { addressLine1: true, municipality: true } },
      },
    }),
    prisma.appointmentReview.findMany({ where: { patientId: userId }, select: { rating: true, comment: true, commentState: true, reply: true, createdAt: true, dentist: { select: { name: true } } } }),
    prisma.appointmentReview.findMany({ where: { dentistId: userId }, select: { rating: true, comment: true, commentState: true, reply: true, replyState: true, createdAt: true } }),
    prisma.chairRental.findMany({
      where: { OR: [{ renterId: userId }, { chair: { location: { organization: { memberships: { some: { userId, role: "OWNER" } } } } } }] },
      orderBy: { startsAt: "asc" },
      select: { renterId: true, unit: true, startsAt: true, endsAt: true, quantity: true, unitPriceMinor: true, totalMinor: true, status: true, createdAt: true, chair: { select: { code: true } } },
    }),
    prisma.organization.findMany({
      where: { memberships: { some: { userId } } },
      select: { publicName: true, publicNameLatin: true, createdAt: true, locations: { select: { addressLine1: true, addressLine2: true, postalCode: true, municipality: true, active: true, reviewState: true } } },
    }),
    prisma.dentistTimeOff.findMany({ where: { dentistId: userId }, select: { startsAt: true, endsAt: true, note: true, createdAt: true } }),
    prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, select: { type: true, data: true, createdAt: true, readAt: true } }),
    prisma.auditLog.findMany({ where: { actorUserId: userId }, orderBy: { createdAt: "asc" }, select: { action: true, createdAt: true, ipAddress: true } }),
  ]);
  const dentistName = (d: { name: string; dentistProfile?: { displayName: string } | null }) => d.dentistProfile?.displayName ?? d.name;
  return {
    exportedAt: new Date().toISOString(),
    account: { ...user, createdAt: iso(user.createdAt), lastLoginAt: iso(user.lastLoginAt), closureRequestedAt: iso(user.closureRequestedAt) },
    username,
    dentistProfile: profile,
    licences,
    mobilePhoneForAppointments: phone?.phone ?? null,
    favouriteDentists: favourites.map((item) => ({ dentist: dentistName(item.dentist), savedAt: iso(item.createdAt) })),
    appointmentsAsPatient: asPatient.map(({ dentist, location, ...visit }) => ({ ...visit, dentist: dentistName(dentist), clinic: location.organization.publicName, address: `${location.addressLine1}, ${location.municipality}` })),
    appointmentsAsDentist: asDentist.map(({ patient, location, ...visit }) => ({ ...visit, patient: [patient.firstName, patient.lastName].filter(Boolean).join(" ") || patient.name, address: `${location.addressLine1}, ${location.municipality}` })),
    reviewsWritten: reviewsWritten.map(({ dentist, ...review }) => ({ ...review, dentist: dentist.name })),
    reviewsReceived,
    chairRentals: rentals.map(({ renterId, chair, ...rental }) => ({ ...rental, role: renterId === userId ? "RENTER" : "OWNER", chair: chair.code })),
    practices,
    timeOff,
    notifications,
    activity,
  };
}

/** GET /api/v1/users/me/export – downloads the user's data as a JSON file. */
export const exportMyData: RouteHandler = async (req, res) => {
  const { user } = await requireAuth(req, { allowLimitedAccess: true });
  const data = await buildDataExport(user.id);
  const meta = metaFromNodeRequest(req);
  await auditService.record({ action: AUDIT_ACTIONS.dataExported, entityType: "user", entityId: user.id, actorUserId: user.id, ipAddress: meta.ipAddress, userAgent: meta.userAgent, metadata: {} });
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="dental-ecosystem-data-${new Date().toISOString().slice(0, 10)}.json"`);
  res.setHeader("Cache-Control", "no-store");
  res.status(200).send(JSON.stringify(data, null, 2));
};
