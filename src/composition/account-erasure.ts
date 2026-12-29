import { prisma } from "@/platform/database/db";
import { auditService } from "@/platform/audit/container";
import { AUDIT_ACTIONS } from "@/platform/audit/audit.types";
import { logger } from "@/platform/utils/logger";

/** Days after closing an account before its personal data is erased (same as identity's ERASURE_AFTER_DAYS). */
const ERASURE_AFTER_DAYS = 30;

/** The name every erased account gets; reviews then show "Ανώνυμος". */
export const ERASED_NAME = "Ανώνυμος";

/**
 * Erases the personal data of accounts closed at least 30 days ago (status CLOSURE_PENDING → ANONYMIZED), across
 * modules in one transaction per account (29 Dec 2026, GDPR). This lives in composition because it touches every
 * module's tables.
 *
 * Removed: name and email (replaced), sign-in data and sessions, username, mobile phone, favourites, notifications,
 * dentist profile, licence details, staff roles, time off, morning-summary records.
 * Kept without personal data: appointments, reviews (author "Ανώνυμος"), chair rentals, practices and the audit log,
 * which the other people involved and the platform's records still need.
 */
export async function eraseClosedAccounts(options: { now?: Date } = {}): Promise<string[]> {
  const now = options.now ?? new Date();
  const due = await prisma.user.findMany({
    where: { status: "CLOSURE_PENDING", closureRequestedAt: { lte: new Date(now.getTime() - ERASURE_AFTER_DAYS * 86_400_000) } },
    select: { id: true },
    take: 100,
  });
  const erased: string[] = [];
  for (const { id } of due) {
    try {
      await prisma.$transaction(async (tx) => {
        // Claim it: another run may have erased it meanwhile.
        const { count } = await tx.user.updateMany({
          where: { id, status: "CLOSURE_PENDING" },
          data: {
            status: "ANONYMIZED",
            closedAt: now,
            anonymizedAt: now,
            name: ERASED_NAME,
            firstName: null,
            lastName: null,
            nameLatin: null,
            email: `erased-${id}@erased.invalid`,
            emailVerified: false,
            image: null,
            lastLoginAt: null,
          },
        });
        if (count !== 1) return;
        await tx.session.deleteMany({ where: { userId: id } });
        await tx.account.deleteMany({ where: { userId: id } });
        await tx.publicUsername.deleteMany({ where: { userId: id } });
        await tx.patientContact.deleteMany({ where: { userId: id } });
        await tx.favoriteDentist.deleteMany({ where: { OR: [{ patientId: id }, { dentistId: id }] } });
        await tx.notification.deleteMany({ where: { userId: id } });
        await tx.dentistProfile.deleteMany({ where: { userId: id } });
        await tx.professionalLicence.deleteMany({ where: { userId: id } });
        await tx.platformRoleAssignment.deleteMany({ where: { userId: id } });
        await tx.dentistTimeOff.deleteMany({ where: { dentistId: id } });
        await tx.dentistDaySummary.deleteMany({ where: { dentistId: id } });
        await auditService.record({ action: AUDIT_ACTIONS.accountErased, entityType: "user", entityId: id, actorUserId: null, metadata: {} }, tx);
        erased.push(id);
      });
    } catch (error) {
      logger.error("accounts.erase_failed", { userId: id, error });
    }
  }
  return erased;
}
