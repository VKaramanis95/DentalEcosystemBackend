import { auditService } from "@/platform/audit/container";
import { runInTransaction } from "@/platform/database/transaction";
import { PrismaPracticesRepository } from "./repositories/practices.repository";
import { PracticesService } from "./services/practices.service";

export const practicesService = new PracticesService({
  practices: new PrismaPracticesRepository(),
  audit: auditService,
  runInTransaction,
});


export const getOwnedLocation = practicesService.getOwnedLocation.bind(practicesService);
export const getLocationSummary = practicesService.getLocationSummary.bind(practicesService);
export const isLocationOwner = practicesService.isLocationOwner.bind(practicesService);
