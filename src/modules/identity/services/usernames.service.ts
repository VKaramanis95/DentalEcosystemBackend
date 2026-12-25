import { UsernameTakenError, UsernameNotAvailableError } from "../errors/usernames.errors";
import { NotFoundError } from "@/platform/errors/app.errors";
import { buildPageMeta, toSkipTake, type PageMeta, type PageRequest } from "@/platform/validation/pagination";
import type { RequestMeta } from "@/platform/utils/request-meta";
import type { DbClient, TransactionClient } from "@/platform/database/transaction";
import type { User } from "../models/user.model";
import { PublicUsername, assertUsernameAllowed, normalizeUsername, type UsernameDecision, type UsernameState } from "../models/username.model";
import { assertHasPermission } from "../policies/users.policy";
import { rolesWithPermission } from "../policies/permissions";
import { NOTIFICATION_LINKS, type Notifier } from "@/modules/notifications";
import type { UsernameReviewItem, UsernamesRepository } from "../repositories/usernames.repository";
import { AUDIT_ACTIONS, type AuditAction, type AuditMetadata, type AuditRecorder } from "@/platform/audit/audit.types";

export interface UsernamesServiceDeps {
  usernames: UsernamesRepository;
  audit: AuditRecorder;
  runInTransaction: <T>(work: (tx: TransactionClient) => Promise<T>) => Promise<T>;
  now?: () => Date;
  /** Notifications: staff about usernames to check, the user about the decision. */
  notify?: Notifier;
}

/**
 * Public usernames for Marketplace and Rent a Chair. Any non-staff account may choose one; it must not contain
 * the person's real first or last name; staff with verification.review approve it before it is shown.
 */
export class UsernamesService {
  constructor(private readonly deps: UsernamesServiceDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  private assertAllowed(user: User): void {
    if (user.isStaff() || user.accountType === null) throw new UsernameNotAvailableError();
  }

  async getApprovedUsername(userId: string, db?: DbClient): Promise<string | null> {
    return (await this.deps.usernames.findByUserId(userId, db))?.approvedUsername ?? null;
  }

  async getMine(user: User): Promise<PublicUsername | null> {
    this.assertAllowed(user);
    return this.deps.usernames.findByUserId(user.id);
  }

  /** Requests a new username (or the first one). Returns the record and whether it now waits for review. */
  async request(user: User, value: string, meta: Partial<RequestMeta> = {}): Promise<PublicUsername> {
    this.assertAllowed(user);
    assertUsernameAllowed(value, [user.firstName, user.lastName]);
    return this.deps.runInTransaction(async (tx) => {
      if (await this.deps.usernames.isTaken(normalizeUsername(value), user.id, tx)) throw new UsernameTakenError();
      const now = this.now();
      const existing = await this.deps.usernames.findByUserId(user.id, tx);
      const record = existing ?? PublicUsername.request(user.id, value, now);
      if (existing && !existing.change(value, now)) return existing;
      await this.deps.usernames.save(record, tx);
      await this.audit(AUDIT_ACTIONS.usernameRequested, user.id, user.id, meta, { state: record.state }, tx);
      if (record.state === "PENDING") {
        await this.deps.notify?.toStaff(
          rolesWithPermission("verification.review"),
          { type: "ADMIN_USERNAME_REQUESTED", data: { username: record.username }, link: NOTIFICATION_LINKS.adminVerification },
          tx,
          user.id,
        );
      }
      return record;
    });
  }

  async listForReview(actor: User, query: PageRequest & { state?: UsernameState }): Promise<{ items: UsernameReviewItem[]; meta: PageMeta }> {
    assertHasPermission(actor, "verification.review");
    const { items, total } = await this.deps.usernames.listForReview({ state: query.state, ...toSkipTake(query) });
    return { items, meta: buildPageMeta(query, total) };
  }

  async review(actor: User, userId: string, decision: UsernameDecision, reason: string | null, meta: Partial<RequestMeta> = {}): Promise<PublicUsername> {
    assertHasPermission(actor, "verification.review");
    return this.deps.runInTransaction(async (tx) => {
      const record = await this.deps.usernames.findByUserId(userId, tx);
      if (!record) throw new NotFoundError("Username");
      record.review(decision, actor.id, this.now(), reason);
      await this.deps.usernames.save(record, tx);
      await this.audit(AUDIT_ACTIONS.usernameReviewed, actor.id, userId, meta, { decision }, tx);
      await this.deps.notify?.toUsers(
        [userId],
        {
          type: decision === "APPROVED" ? "USERNAME_APPROVED" : "USERNAME_REJECTED",
          data: { username: record.username, reason: decision === "APPROVED" ? null : reason },
          link: NOTIFICATION_LINKS.profile,
        },
        tx,
      );
      return record;
    });
  }

  private audit(action: AuditAction, actorUserId: string, userId: string, meta: Partial<RequestMeta>, metadata: AuditMetadata, db: DbClient): Promise<void> {
    return this.deps.audit.record(
      { action, entityType: "public_username", entityId: userId, actorUserId, ipAddress: meta.ipAddress, userAgent: meta.userAgent, metadata },
      db,
    );
  }
}
