import type { DbClient } from "@/lib/transaction";
import type { RequestMeta } from "@/lib/request-meta";
import { AUDIT_ACTIONS, type AuditRecorder } from "@/types/audit.types";
import { AccountTypeInput } from "@/dtos/users.dto";
import { InvalidAccountTypeError, UserNotFoundError } from "@/errors/users.errors";
import { User, type AccountType, type NewUserState } from "@/models/user.model";
import type { UsersRepository } from "@/repositories/users.repository";

export interface Clock {
  now(): Date;
}

/** Runs work inside one database transaction (shared/transaction.ts in production, a fake in tests). */
export type TransactionRunner = <T>(work: (tx: DbClient) => Promise<T>) => Promise<T>;

export interface UsersServiceDeps {
  users: UsersRepository;
  audit: AuditRecorder;
  runInTransaction: TransactionRunner;
  clock?: Clock;
}

const systemClock: Clock = { now: () => new Date() };

/**
 * Users business logic. Called by the API controllers and by the Better Auth hooks
 * (sign-up, email verification, session creation). Independent of HTTP.
 */
export class UsersService {
  private readonly clock: Clock;

  constructor(private readonly deps: UsersServiceDeps) {
    this.clock = deps.clock ?? systemClock;
  }

  /**
   * Validates the account type chosen at sign-up and returns the server-owned starting fields.
   * The client can never set status, licence status or platform role.
   */
  initialStateForSignUp(accountType: unknown): NewUserState & { accountType: AccountType } {
    const parsed = AccountTypeInput.safeParse(accountType);
    if (!parsed.success) {
      throw new InvalidAccountTypeError();
    }
    return { accountType: parsed.data, ...User.initialStateFor(parsed.data) };
  }

  async recordSignUp(userId: string, accountType: unknown, meta: Partial<RequestMeta> = {}): Promise<void> {
    const { accountType: validAccountType } = this.initialStateForSignUp(accountType);
    await this.deps.audit.record({
      action: AUDIT_ACTIONS.userSignedUp,
      entityType: "user",
      entityId: userId,
      actorUserId: userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      metadata: { accountType: validAccountType },
    });
  }

  /** Called before a session is created: throws if this user may not sign in. */
  async assertCanStartSession(userId: string): Promise<void> {
    const user = await this.requireUser(userId);
    user.assertCanSignIn();
  }

  /** Called after a session is created: records the login and writes the audit entry together. */
  async onLogin(userId: string, meta: Partial<RequestMeta> = {}): Promise<User> {
    return this.deps.runInTransaction(async (tx) => {
      const user = await this.requireUser(userId, tx);
      user.recordLogin(this.clock.now());
      await this.deps.users.save(user, tx);
      await this.deps.audit.record(
        {
          action: AUDIT_ACTIONS.userLoggedIn,
          entityType: "user",
          entityId: user.id,
          actorUserId: user.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
      return user;
    });
  }

  /** Called after the user verifies their email address. */
  async onEmailVerified(userId: string, meta: Partial<RequestMeta> = {}): Promise<User> {
    return this.deps.runInTransaction(async (tx) => {
      const user = await this.requireUser(userId, tx);
      const statusBefore = user.status;
      user.markEmailVerified();
      await this.deps.users.save(user, tx);
      await this.deps.audit.record(
        {
          action: AUDIT_ACTIONS.emailVerified,
          entityType: "user",
          entityId: user.id,
          actorUserId: user.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { statusBefore, statusAfter: user.status },
        },
        tx,
      );
      return user;
    });
  }

  /** The signed-in user's own account. */
  async getMe(userId: string): Promise<User> {
    return this.requireUser(userId);
  }

  /**
   * Loads the caller for an authenticated request, fresh from the database every time,
   * so suspensions and role changes apply immediately. Throws if the user may no longer sign in.
   */
  async loadSignedInUser(userId: string): Promise<User> {
    const user = await this.requireUser(userId);
    user.assertCanSignIn();
    return user;
  }

  private async requireUser(userId: string, db?: DbClient): Promise<User> {
    const user = await this.deps.users.findById(userId, db);
    if (!user) {
      throw new UserNotFoundError();
    }
    return user;
  }
}
