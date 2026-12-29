import type { RequestMeta } from "@/platform/utils/request-meta";
import type { DbClient } from "@/platform/database/transaction";
import type { TransactionRunner } from "./users.service";
import { AUDIT_ACTIONS, type AuditRecorder } from "@/platform/audit/audit.types";
import { ForbiddenError } from "@/platform/errors/app.errors";
import type { User } from "../models/user.model";
import type { PasswordsRepository } from "../repositories/passwords.repository";
import type { SessionsRepository } from "../repositories/sessions.repository";
import type { UsersRepository } from "../repositories/users.repository";
import { UserNotFoundError, WrongPasswordError } from "../errors/users.errors";

/** Days between closing an account and erasing its personal data (support can still reopen it in between). */
export const ERASURE_AFTER_DAYS = 30;

export interface AccountClosureDeps {
  users: UsersRepository;
  sessions: SessionsRepository;
  passwords: PasswordsRepository;
  /** Checks a password against its stored hash (Better Auth's own check in production). */
  verifyPassword: (hash: string, password: string) => Promise<boolean>;
  /** The other modules end what the account was part of (appointments, chair rentals); see AdminUsersService. */
  runAccountDeactivated: (user: User, actorId: string, tx: DbClient) => Promise<Record<string, number>>;
  audit: AuditRecorder;
  runInTransaction: TransactionRunner;
  now?: () => Date;
}

/**
 * A user closes their own account (GDPR erasure request, 29 Dec 2026). With their password confirmed the account goes
 * to CLOSURE_PENDING at once: every session ends, upcoming appointments and chair rentals are cancelled (the other
 * side is told), and the person can no longer sign in. After 30 days the personal data is erased by the jobs runner
 * (src/composition/account-erasure.ts). Staff accounts cannot close themselves.
 */
export class AccountClosureService {
  constructor(private readonly deps: AccountClosureDeps) {}

  async closeMyAccount(userId: string, password: string, meta: Partial<RequestMeta> = {}): Promise<{ effects: Record<string, number>; erasureAfter: Date }> {
    const now = this.deps.now?.() ?? new Date();
    const hash = await this.deps.passwords.findHash(userId);
    if (!hash || !(await this.deps.verifyPassword(hash, password))) {
      throw new WrongPasswordError();
    }
    return this.deps.runInTransaction(async (tx) => {
      const user = await this.deps.users.findById(userId, tx);
      if (!user) throw new UserNotFoundError();
      if (user.staffRoles.length) throw new ForbiddenError("Staff accounts are closed by an administrator.");
      user.changeStatus("CLOSURE_PENDING", now);
      await this.deps.users.save(user, tx);
      const revokedSessions = await this.deps.sessions.revokeAllForUser(user.id, tx);
      const effects = await this.deps.runAccountDeactivated(user, user.id, tx);
      await this.deps.audit.record(
        {
          action: AUDIT_ACTIONS.accountClosureRequested,
          entityType: "user",
          entityId: user.id,
          actorUserId: user.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { revokedSessions, ...effects },
        },
        tx,
      );
      return { effects, erasureAfter: new Date(now.getTime() + ERASURE_AFTER_DAYS * 86_400_000) };
    });
  }
}
