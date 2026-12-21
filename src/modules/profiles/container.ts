import { auditService } from "@/platform/audit/container";
import { runInTransaction } from "@/platform/database/transaction";
import { PrismaDentistProfilesRepository } from "./repositories/dentist-profiles.repository";
import { DentistProfilesService } from "./services/dentist-profiles.service";

export const dentistProfilesService = new DentistProfilesService({
  profiles: new PrismaDentistProfilesRepository(),
  audit: auditService,
  runInTransaction,
});

