import { notificationsService } from "@/modules/notifications";
import { auditService } from "@/platform/audit/container";
import { env } from "@/platform/config/env";
import { runInTransaction } from "@/platform/database/transaction";
import { PrismaUsernamesRepository } from "./repositories/usernames.repository";
import { PrismaSessionsRepository } from "./repositories/sessions.repository";
import { PrismaPasswordsRepository } from "./repositories/passwords.repository";
import { AccountClosureService } from "./services/account-closure.service";
import { verifyPassword } from "better-auth/crypto";
import { PrismaStaffRolesRepository } from "./repositories/staff-roles.repository";
import { PrismaUsersRepository } from "./repositories/users.repository";
import { AdminUsersService } from "./services/admin-users.service";
import { UsernamesService } from "./services/usernames.service";
import { UsersService } from "./services/users.service";

const usersRepository = new PrismaUsersRepository();

export const usersService = new UsersService({
  users: usersRepository,
  audit: auditService,
  runInTransaction,
  requireEmailVerification: env.REQUIRE_EMAIL_VERIFICATION === "true",
});

export const adminUsersService = new AdminUsersService({
  users: usersRepository,
  staffRoles: new PrismaStaffRolesRepository(),
  sessions: new PrismaSessionsRepository(),
  audit: auditService,
  runInTransaction,
});

export const accountClosureService = new AccountClosureService({
  users: usersRepository,
  sessions: new PrismaSessionsRepository(),
  passwords: new PrismaPasswordsRepository(),
  verifyPassword: (hash, password) => verifyPassword({ hash, password }),
  runAccountDeactivated: (user, actorId, tx) => adminUsersService.runAccountDeactivated(user, actorId, tx),
  audit: auditService,
  runInTransaction,
});

export const usernamesService = new UsernamesService({
  usernames: new PrismaUsernamesRepository(),
  audit: auditService,
  runInTransaction,
});

export const registerAccountDeactivatedHandler = adminUsersService.onAccountDeactivated.bind(adminUsersService);
export const setProfessionalVerification = usersService.setProfessionalVerification.bind(usersService);
export const getApprovedUsername = usernamesService.getApprovedUsername.bind(usernamesService);
