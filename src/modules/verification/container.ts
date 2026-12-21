import { setProfessionalVerification } from "@/modules/identity";
import { auditService } from "@/platform/audit/container";
import { runInTransaction } from "@/platform/database/transaction";
import { PrismaLicencesRepository } from "./repositories/licences.repository";
import { LicencesService } from "./services/licences.service";

export const licencesService = new LicencesService({
  licences: new PrismaLicencesRepository(),
  setProfessionalVerification,
  audit: auditService,
  runInTransaction,
});

