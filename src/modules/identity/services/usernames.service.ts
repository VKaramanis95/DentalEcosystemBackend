import { UsernameTakenError, UsernameNotAvailableError } from "../errors/usernames.errors";
import type { RequestMeta } from "@/platform/utils/request-meta";
import type { DbClient, TransactionClient } from "@/platform/database/transaction";
import type { User } from "../models/user.model";
import { PublicUsername, assertUsernameAllowed, normalizeUsername } from "../models/username.model";
import type { UsernamesRepository } from "../repositories/usernames.repository";
import { AUDIT_ACTIONS, type AuditAction, type AuditMetadata, type AuditRecorder } from "@/platform/audit/audit.types";

export interface UsernamesServiceDeps {
  usernames: UsernamesRepository;
  audit: AuditRecorder;
  runInTransaction: <T>(work: (tx: TransactionClient) => Promise<T>) => Promise<T>;
  now?: () => Date;
}

/**
 * Public usernames for Marketplace and Rent a Chair. Any non-staff account chooses one (at sign-up, and may change it);
 * it must follow the rules (not the person's real names, no contact details) and be free. No staff approval (25 Dec 2026).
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

  /**
   * Before signing up (25 Dec 2026): the same rules as a request (format, not the person's own names, not taken),
   * so the registration form can refuse a username before the account exists. Throws USERNAME_INVALID / USERNAME_TAKEN.
   */
  async checkAvailable(value: string, names: (string | null | undefined)[]): Promise<void> {
    assertUsernameAllowed(value, names);
    if (await this.deps.usernames.isTaken(normalizeUsername(value), "")) throw new UsernameTakenError();
  }

  /** Sets the username (or changes it); public at once. 409 USERNAME_TAKEN when someone else has it. */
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
      await this.audit(AUDIT_ACTIONS.usernameRequested, user.id, user.id, meta, { username: record.username }, tx);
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
