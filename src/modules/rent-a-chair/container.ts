import { auditService } from "@/platform/audit/container";
import { runInTransaction } from "@/platform/database/transaction";
import { PrismaChairsRepository } from "./repositories/chairs.repository";
import { getOwnedLocation, isLocationOwner } from "@/modules/practices";
import { ChairsService } from "./services/chairs.service";

export const chairsService = new ChairsService({
  chairs: new PrismaChairsRepository(),
  practices: { getOwnedLocation, isLocationOwner },
  audit: auditService,
  runInTransaction,
});

