import { env } from "@/config/env";
import { runInTransaction } from "@/lib/transaction";
import { PrismaAuditRepository } from "@/repositories/audit.repository";
import { PrismaDentistProfilesRepository } from "@/repositories/dentist-profiles.repository";
import { PrismaLicencesRepository } from "@/repositories/licences.repository";
import { PrismaChairsRepository } from "@/repositories/chairs.repository";
import { PrismaUsernamesRepository } from "@/repositories/usernames.repository";
import { PrismaPracticesRepository } from "@/repositories/practices.repository";
import { PrismaSessionsRepository } from "@/repositories/sessions.repository";
import { PrismaStaffRolesRepository } from "@/repositories/staff-roles.repository";
import { PrismaUsersRepository } from "@/repositories/users.repository";
import { AdminUsersService } from "./admin-users.service";
import { AuditService } from "./audit.service";
import { DentistProfilesService } from "./dentist-profiles.service";
import { LicencesService } from "./licences.service";
import { ChairsService } from "./chairs.service";
import { UsernamesService } from "./usernames.service";
import { PracticesService } from "./practices.service";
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
  requireEmailVerification: env.REQUIRE_EMAIL_VERIFICATION === "true",
});

export const adminUsersService = new AdminUsersService({
  users: usersRepository,
  staffRoles: new PrismaStaffRolesRepository(),
  sessions: new PrismaSessionsRepository(),
  audit: auditService,
  runInTransaction: transaction,
});

export const licencesService = new LicencesService({
  licences: new PrismaLicencesRepository(),
  users: usersRepository,
  audit: auditService,
  runInTransaction: transaction,
});

export const dentistProfilesService = new DentistProfilesService({
  profiles: new PrismaDentistProfilesRepository(),
  audit: auditService,
  runInTransaction: transaction,
});

export const practicesService = new PracticesService({
  practices: new PrismaPracticesRepository(),
  audit: auditService,
  runInTransaction: transaction,
});

export const chairsService = new ChairsService({
  chairs: new PrismaChairsRepository(),
  practices: new PrismaPracticesRepository(),
  audit: auditService,
  runInTransaction: transaction,
});

export const usernamesService = new UsernamesService({
  usernames: new PrismaUsernamesRepository(),
  audit: auditService,
  runInTransaction: transaction,
});
