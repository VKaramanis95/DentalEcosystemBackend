import { DEFAULT_LOCALE, isLocale, type Locale } from "@/platform/i18n/locale";
import type { TransactionClient, DbClient } from "@/platform/database/transaction";
import type { RequestMeta } from "@/platform/utils/request-meta";
import { AUDIT_ACTIONS, type AuditRecorder } from "@/platform/audit/audit.types";
import { AccountTypeInput, SignUpNamesInput } from "../dtos/users.dto";
import { InvalidAccountTypeError, InvalidNameError, UserNotFoundError } from "../errors/users.errors";
import { ForbiddenError } from "@/platform/errors/app.errors";
import { User, type AccountType, type VerificationStatus, type NewUserState } from "../models/user.model";
import type { UsersRepository } from "../repositories/users.repository";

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
  /** New accounts start PENDING until their email is confirmed (true) or ACTIVE straight away (false). Default true. */
  requireEmailVerification?: boolean;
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
    return {
      accountType: parsed.data,
      ...User.initialStateFor(parsed.data, { requireEmailVerification: this.deps.requireEmailVerification ?? true }),
    };
  }

  /**
   * Everything the server sets on a new account at sign-up: validated account type and names,
   * `name` rebuilt as "First Last", and the starting status / licence review.
   */
  prepareSignUp(input: { accountType: unknown; firstName: unknown; lastName: unknown; locale?: unknown }): NewUserState & {
    accountType: AccountType;
    firstName: string;
    lastName: string;
    name: string;
    locale: Locale;
  } {
    const initial = this.initialStateForSignUp(input.accountType);
    const names = SignUpNamesInput.safeParse({ firstName: input.firstName, lastName: input.lastName });
    if (!names.success) {
      throw new InvalidNameError(
        names.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
      );
    }
    const { firstName, lastName } = names.data;
    // The website's language at sign-up (29 Dec 2026); anything else means Greek.
    const locale = isLocale(input.locale) ? input.locale : DEFAULT_LOCALE;
    return { ...initial, firstName, lastName, name: User.fullName(firstName, lastName), locale };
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

  /**
   * Whether a password-reset email may be sent: only to accounts that can still sign in.
   * Suspended, closed and anonymized accounts get nothing (the response to the caller stays the same).
   */
  async shouldSendPasswordReset(userId: string): Promise<boolean> {
    const user = await this.deps.users.findById(userId);
    return user?.canSignIn() ?? false;
  }

  /** Called after the user set a new password with a reset link (Better Auth has already ended all their sessions). */
  async onPasswordReset(userId: string, meta: Partial<RequestMeta> = {}): Promise<void> {
    await this.deps.audit.record({
      action: AUDIT_ACTIONS.passwordReset,
      entityType: "user",
      entityId: userId,
      actorUserId: userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }

  /** Called after a signed-in user changed their password (all their other sessions have already ended). */
  async onPasswordChanged(userId: string, meta: Partial<RequestMeta> = {}): Promise<void> {
    await this.deps.audit.record({
      action: AUDIT_ACTIONS.passwordChanged,
      entityType: "user",
      entityId: userId,
      actorUserId: userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }

  /** The signed-in user's own account. */
  /**
   * A patient corrects their first and last name. Dentists and other professionals cannot: their name is checked
   * against their licence (support changes it).
   */
  /** The language the user reads the platform in (emails follow it). Any account that can sign in; no audit entry. */
  async setMyLocale(userId: string, locale: Locale): Promise<User> {
    const user = await this.deps.users.findById(userId);
    if (!user) throw new UserNotFoundError();
    if (user.setLocale(locale)) await this.deps.users.save(user);
    return user;
  }

  async renameMe(userId: string, firstName: string, lastName: string, meta: Partial<RequestMeta> = {}, nameLatin?: string | null): Promise<User> {
    return this.deps.runInTransaction(async (tx) => {
      const user = await this.requireUser(userId, tx);
      if (user.accountType !== "PATIENT") throw new ForbiddenError("Only patients change their name here; professionals ask support.");
      const before = user.name;
      user.rename(firstName, lastName);
      if (nameLatin !== undefined) user.setLatinName(nameLatin);
      await this.deps.users.save(user, tx);
      await this.deps.audit.record({ action: AUDIT_ACTIONS.userRenamed, entityType: "user", entityId: user.id, actorUserId: user.id, ipAddress: meta.ipAddress, userAgent: meta.userAgent, metadata: { before, after: user.name, nameLatin: user.nameLatin } }, tx);
      return user;
    });
  }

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

  async setProfessionalVerification(userId: string, status: Exclude<VerificationStatus, "NOT_REQUIRED">, tx: TransactionClient): Promise<void> {
    const owner = await this.requireUser(userId, tx);
    if (status === "PENDING" && owner.verificationStatus === "PENDING") return;
    owner.setVerificationStatus(status);
    await this.deps.users.save(owner, tx);
  }

  private async requireUser(userId: string, db?: DbClient): Promise<User> {
    const user = await this.deps.users.findById(userId, db);
    if (!user) {
      throw new UserNotFoundError();
    }
    return user;
  }
}
