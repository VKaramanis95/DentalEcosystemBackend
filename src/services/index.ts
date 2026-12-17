import { runInTransaction } from "@/lib/transaction";
import { PrismaAuditRepository } from "@/repositories/audit.repository";
import { PrismaSessionsRepository } from "@/repositories/sessions.repository";
import { PrismaStaffRolesRepository } from "@/repositories/staff-roles.repository";
import { PrismaUsersRepository } from "@/repositories/users.repository";
import { AdminUsersService } from "./admin-users.service";
import { AuditService } from "./audit.service";
import { UsersService } from "./users.service";

/**
 * Creates the service instances once and wires them to their repositories.
 * Controllers, middleware and Better Auth hooks import services from here.
 */
const usersRepository = new PrismaUsersRepository();
const transaction = <T>(work: Parameters<typeof runInTransaction<T>>[0]) => runInTransaction(work);

export const auditService = new AuditService(new PrismaAuditRepository());

export const usersService = new UsersService({
  users: usersRepository,
  audit: auditService,
  runInTransaction: transaction,
});

export const adminUsersService = new AdminUsersService({
  users: usersRepository,
  staffRoles: new PrismaStaffRolesRepository(),
  sessions: new PrismaSessionsRepository(),
  audit: auditService,
  runInTransaction: transaction,
});
