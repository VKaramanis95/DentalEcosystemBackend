import type { RequestMeta } from "@/platform/utils/request-meta";
import type { DbClient } from "@/platform/database/transaction";
import { buildPageMeta, toSkipTake, type PageMeta, type PageRequest } from "@/platform/validation/pagination";
import {
  StaffRoleAlreadyAssignedError,
  StaffRoleNotFoundError,
  UserNotFoundError,
} from "../errors/users.errors";
import type { AccountType, PlatformRole, User, UserStatus, VerificationStatus } from "../models/user.model";
import { assertCanChangeStatus, assertCanRevokeRole, assertHasPermission } from "../policies/users.policy";
import type { SessionsRepository } from "../repositories/sessions.repository";
import type { StaffRolesRepository } from "../repositories/staff-roles.repository";
import type { UsersRepository } from "../repositories/users.repository";
import { AUDIT_ACTIONS, type AuditRecorder } from "@/platform/audit/audit.types";
import type { Clock, TransactionRunner } from "./users.service";

/**
 * Another module reacts when an account can no longer be used (suspended, closing, closed): e.g. appointments cancels
 * the person's upcoming visits. Runs inside the status change's transaction; returns what it did, by name (counts).
 */
export type AccountDeactivatedHandler = (
  user: { id: string; accountType: string | null; status: UserStatus },
  context: { actorId: string },
  tx: DbClient,
) => Promise<Record<string, number>>;

/** Optional filters of the staff user list. */
export interface UserListFilters {
  q?: string;
  accountType?: AccountType;
  status?: UserStatus;
}

export interface AdminUsersServiceDeps {
  users: UsersRepository;
  staffRoles: StaffRolesRepository;
  sessions: SessionsRepository;
  audit: AuditRecorder;
  runInTransaction: TransactionRunner;
  clock?: Clock;
}

/**
 * Staff (admin panel) operations on user accounts. Ported from the NestJS UsersService.
 * `actor` is the signed-in staff member; every method re-checks the permission it needs.
 */
export class AdminUsersService {
  private readonly clock: Clock;
  private readonly deactivatedHandlers: AccountDeactivatedHandler[] = [];

  constructor(private readonly deps: AdminUsersServiceDeps) {
    this.clock = deps.clock ?? { now: () => new Date() };
  }

  async list(actor: User, page: PageRequest, filters: UserListFilters = {}): Promise<{ items: User[]; meta: PageMeta }> {
    assertHasPermission(actor, "users.read");
    const { items, total } = await this.deps.users.list({ ...toSkipTake(page), ...filters });
    return { items, meta: buildPageMeta(page, total) };
  }

  async get(actor: User, userId: string): Promise<User> {
    assertHasPermission(actor, "users.read");
    return this.requireUser(userId);
  }

  /** Another module reacts when an account stops being usable (see AccountDeactivatedHandler). */
  onAccountDeactivated(handler: AccountDeactivatedHandler): void {
    this.deactivatedHandlers.push(handler);
  }

  /**
   * Runs the other modules' handlers for an account that can no longer be used (inside the caller's transaction) and
   * adds up what they did, e.g. `{ appointmentsCancelled: 2, rentalsCancelled: 1 }`. Also used when a user closes
   * their own account.
   */
  async runAccountDeactivated(user: User, actorId: string, tx: DbClient): Promise<Record<string, number>> {
    const effects: Record<string, number> = {};
    for (const handler of this.deactivatedHandlers) {
      for (const [key, count] of Object.entries(await handler({ id: user.id, accountType: user.accountType, status: user.status }, { actorId }, tx))) {
        effects[key] = (effects[key] ?? 0) + count;
      }
    }
    return effects;
  }

  /** Changes the account status; if the user can no longer sign in, all their sessions are revoked. */
  async changeStatus(actor: User, userId: string, status: UserStatus, meta: Partial<RequestMeta> = {}): Promise<User> {
    return (await this.changeStatusWithEffects(actor, userId, status, meta)).user;
  }

  /**
   * As changeStatus, also saying what else changed: when the account can no longer sign in (suspended, closing,
   * closed), the other modules' handlers run in the same transaction, e.g. `{ appointmentsCancelled: 3 }`.
   */
  async changeStatusWithEffects(
    actor: User,
    userId: string,
    status: UserStatus,
    meta: Partial<RequestMeta> = {},
  ): Promise<{ user: User; effects: Record<string, number> }> {
    assertHasPermission(actor, "users.manage");
    return this.deps.runInTransaction(async (tx) => {
      const target = await this.requireUser(userId, tx);
      assertCanChangeStatus(actor, target);
      const statusBefore = target.status;
      const canStillSignIn = target.changeStatus(status, this.clock.now());
      await this.deps.users.save(target, tx);
      const revokedSessions = canStillSignIn ? 0 : await this.deps.sessions.revokeAllForUser(target.id, tx);
      const effects = canStillSignIn ? {} : await this.runAccountDeactivated(target, actor.id, tx);
      await this.audit(
        AUDIT_ACTIONS.userStatusChanged,
        actor,
        target.id,
        meta,
        { statusBefore, statusAfter: target.status, revokedSessions, ...effects },
        tx,
      );
      return { user: target, effects };
    });
  }

  /** Licence review result for a dentist or dental technician. */
  async setVerification(
    actor: User,
    userId: string,
    verificationStatus: VerificationStatus,
    meta: Partial<RequestMeta> = {},
  ): Promise<User> {
    assertHasPermission(actor, "verification.review");
    return this.deps.runInTransaction(async (tx) => {
      const target = await this.requireUser(userId, tx);
      const before = target.verificationStatus;
      target.setVerificationStatus(verificationStatus);
      await this.deps.users.save(target, tx);
      await this.audit(
        AUDIT_ACTIONS.userVerificationChanged,
        actor,
        target.id,
        meta,
        { verificationBefore: before, verificationAfter: target.verificationStatus },
        tx,
      );
      return target;
    });
  }

  async assignStaffRole(actor: User, userId: string, role: PlatformRole, meta: Partial<RequestMeta> = {}): Promise<User> {
    assertHasPermission(actor, "staff.manage");
    return this.deps.runInTransaction(async (tx) => {
      await this.requireUser(userId, tx);
      if (await this.deps.staffRoles.hasActiveRole(userId, role, tx)) {
        throw new StaffRoleAlreadyAssignedError();
      }
      await this.deps.staffRoles.assign(userId, role, actor.id, tx);
      await this.audit(AUDIT_ACTIONS.staffRoleAssigned, actor, userId, meta, { role }, tx);
      return this.requireUser(userId, tx);
    });
  }

  async revokeStaffRole(actor: User, userId: string, role: PlatformRole, meta: Partial<RequestMeta> = {}): Promise<User> {
    assertHasPermission(actor, "staff.manage");
    assertCanRevokeRole(actor, userId, role);
    return this.deps.runInTransaction(async (tx) => {
      const revoked = await this.deps.staffRoles.revoke(userId, role, this.clock.now(), tx);
      if (revoked === 0) {
        throw new StaffRoleNotFoundError();
      }
      await this.audit(AUDIT_ACTIONS.staffRoleRevoked, actor, userId, meta, { role }, tx);
      return this.requireUser(userId, tx);
    });
  }

  /** Permanently deletes the account (sessions and credentials are removed with it). */
  async delete(actor: User, userId: string, meta: Partial<RequestMeta> = {}): Promise<void> {
    assertHasPermission(actor, "staff.manage");
    await this.deps.runInTransaction(async (tx) => {
      const target = await this.requireUser(userId, tx);
      // Written first: the audit row keeps the deleted user's id in entityId.
      await this.audit(
        AUDIT_ACTIONS.userDeleted,
        actor,
        target.id,
        meta,
        { accountType: target.accountType, status: target.status },
        tx,
      );
      await this.deps.users.delete(target.id, tx);
    });
  }

  private async requireUser(userId: string, db?: DbClient): Promise<User> {
    const user = await this.deps.users.findById(userId, db);
    if (!user) {
      throw new UserNotFoundError();
    }
    return user;
  }

  private async audit(
    action: (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS],
    actor: User,
    targetUserId: string,
    meta: Partial<RequestMeta>,
    metadata: Record<string, string | number | boolean | null>,
    db: DbClient,
  ): Promise<void> {
    await this.deps.audit.record(
      {
        action,
        entityType: "user",
        entityId: targetUserId,
        actorUserId: actor.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata,
      },
      db,
    );
  }
}
