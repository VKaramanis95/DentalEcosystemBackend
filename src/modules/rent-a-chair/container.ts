import { auditService } from "@/platform/audit/container";
import { runInTransaction } from "@/platform/database/transaction";
import { PrismaChairsRepository } from "./repositories/chairs.repository";
import { PrismaRentalsRepository } from "./repositories/rentals.repository";
import { PrismaReviewsRepository } from "./repositories/reviews.repository";
import { getLocationSummary, getOpeningHoursFor, getOwnedLocation, isLocationOwner, registerLocationUsageCheck } from "@/modules/practices";
import { ChairsService } from "./services/chairs.service";
import { RentalsService } from "./services/rentals.service";

const chairs = new PrismaChairsRepository();

export const rentalsService = new RentalsService({
  rentals: new PrismaRentalsRepository(),
  reviews: new PrismaReviewsRepository(),
  chairs,
  practices: { getLocationSummary, isLocationOwner, openingHoursFor: getOpeningHoursFor },
  audit: auditService,
  runInTransaction,
});

export const chairsService = new ChairsService({
  chairs,
  practices: { getOwnedLocation, isLocationOwner },
  audit: auditService,
  runInTransaction,
  hasActiveRentals: (chairId, db) => rentalsService.hasActiveForChair(chairId, db),
  hostRatings: (userIds) => rentalsService.hostRatings(userIds),
  blockedHosts: () => rentalsService.blockedHosts(),
  openingHoursFor: (ids) => getOpeningHoursFor(ids),
});

// Waiting or current rentals at an address block deactivating or deleting it (practices asks; rent-a-chair answers).
registerLocationUsageCheck(async (locationId, db) => ((await rentalsService.hasActiveAtLocation(locationId, db)) ? ["CHAIR_RENTALS"] : []));
