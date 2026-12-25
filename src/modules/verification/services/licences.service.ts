import { CannotReviewOwnLicenceError, LicenceAlreadyVerifiedError, LicenceNotFoundError, LicenceNotRequiredError } from "../errors/licences.errors";
import { buildPageMeta, toSkipTake, type PageMeta, type PageRequest } from "@/platform/validation/pagination";
import type { RequestMeta } from "@/platform/utils/request-meta";
import type { DbClient, TransactionClient } from "@/platform/database/transaction";
import { Licence, type LicenceDecision, type LicenceDetails, type LicenceStatus } from "../models/licence.model";
import type { UserRead as User } from "@/modules/identity";
import { assertHasPermission, rolesWithPermission } from "@/modules/identity";
import { NOTIFICATION_LINKS, type Notifier } from "@/modules/notifications";
import type { LicenceForReview, LicencesRepository } from "../repositories/licences.repository";
import { AUDIT_ACTIONS, type AuditAction, type AuditMetadata, type AuditRecorder } from "@/platform/audit/audit.types";

export interface LicencesServiceDeps {
  licences: LicencesRepository;
  setProfessionalVerification: typeof import("@/modules/identity").setProfessionalVerification;
  audit: AuditRecorder;
  runInTransaction: <T>(work: (tx: TransactionClient) => Promise<T>) => Promise<T>;
  now?: () => Date;
  /** Notifications: staff about licences to check, the professional about the decision. */
  notify?: Notifier;
}

/** What the signed-in professional sees about their own licence. */
export interface MyLicence {
  /** False for account types without licence verification (patients, businesses, service technicians). */
  required: boolean;
  licence: Licence | null;
}

/**
 * Professional licence verification for dentists and dental technicians.
 * The professional submits their details (at registration or later); a verification admin approves or rejects them.
 * The decision is copied to the user's verificationStatus, which the rest of the platform reads.
 */
export class LicencesService {
  constructor(private readonly deps: LicencesServiceDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  async getMine(user: User): Promise<MyLicence> {
    if (!user.requiresLicenceVerification()) return { required: false, licence: null };
    return { required: true, licence: await this.deps.licences.findCurrentForUser(user.id) };
  }

  /**
   * Submits or corrects the signed-in professional's licence details.
   * - No licence yet, or the last one was rejected: a new PENDING submission, and the account goes back to PENDING review.
   * - The current one is still PENDING: the details are corrected in place.
   * - The current one is VERIFIED: refused (409), changes go through support.
   */
  async submit(user: User, details: LicenceDetails, meta: Partial<RequestMeta> = {}): Promise<Licence> {
    if (!user.requiresLicenceVerification()) throw new LicenceNotRequiredError();
    return this.deps.runInTransaction(async (tx) => {
      const now = this.now();
      const current = await this.deps.licences.findCurrentForUser(user.id, tx);
      if (current?.status === "VERIFIED") throw new LicenceAlreadyVerifiedError();

      if (current?.isPending()) {
        current.correct(details, now);
        await this.deps.licences.save(current, tx);
        await this.audit(AUDIT_ACTIONS.licenceCorrected, user.id, current.id, meta, {}, tx);
        return current;
      }

      const licence = await this.deps.licences.create(Licence.newSubmission(user.id, details, now), tx);
      await this.deps.setProfessionalVerification(user.id, "PENDING", tx);
      await this.audit(AUDIT_ACTIONS.licenceSubmitted, user.id, licence.id, meta, { resubmission: current !== null }, tx);
      await this.deps.notify?.toStaff(
        rolesWithPermission("verification.review"),
        { type: "ADMIN_LICENCE_SUBMITTED", data: { name: [user.firstName, user.lastName].filter(Boolean).join(" ") || user.name }, link: NOTIFICATION_LINKS.adminVerification },
        tx,
        user.id,
      );
      return licence;
    });
  }

  /** The review queue for verification admins (default: PENDING only, oldest first). */
  async listForReview(
    actor: User,
    query: PageRequest & { status?: LicenceStatus },
  ): Promise<{ items: LicenceForReview[]; meta: PageMeta }> {
    assertHasPermission(actor, "verification.review");
    const { items, total } = await this.deps.licences.listForReview({ status: query.status, ...toSkipTake(query) });
    return { items, meta: buildPageMeta(query, total) };
  }

  /** Approves or rejects a PENDING licence and sets the owner's verificationStatus to match. */
  async review(
    actor: User,
    licenceId: string,
    decision: LicenceDecision,
    reason: string | null,
    meta: Partial<RequestMeta> = {},
  ): Promise<Licence> {
    assertHasPermission(actor, "verification.review");
    return this.deps.runInTransaction(async (tx) => {
      const licence = await this.deps.licences.findById(licenceId, tx);
      if (!licence) throw new LicenceNotFoundError();
      if (licence.userId === actor.id) throw new CannotReviewOwnLicenceError();
      licence.review(decision, actor.id, this.now(), reason);
      await this.deps.licences.save(licence, tx);

      await this.deps.setProfessionalVerification(licence.userId, decision, tx);

      await this.audit(AUDIT_ACTIONS.licenceReviewed, actor.id, licence.id, meta, { decision, ownerId: licence.userId }, tx);
      await this.deps.notify?.toUsers(
        [licence.userId],
        { type: decision === "VERIFIED" ? "LICENCE_APPROVED" : "LICENCE_REJECTED", data: { reason: decision === "VERIFIED" ? null : reason }, link: NOTIFICATION_LINKS.verification },
        tx,
      );
      return licence;
    });
  }

  private audit(
    action: AuditAction,
    actorUserId: string,
    licenceId: string,
    meta: Partial<RequestMeta>,
    metadata: AuditMetadata,
    db: DbClient,
  ): Promise<void> {
    return this.deps.audit.record(
      {
        action,
        entityType: "professional_licence",
        entityId: licenceId,
        actorUserId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata,
      },
      db,
    );
  }
}
