import { auditService } from "@/platform/audit/container";
import { runInTransaction } from "@/platform/database/transaction";
import { PrismaChairsRepository } from "./repositories/chairs.repository";
import { PrismaRentalsRepository } from "./repositories/rentals.repository";
import { PrismaReviewsRepository } from "./repositories/reviews.repository";
import { PrismaCommissionRepository } from "./repositories/commission.repository";
import { CommissionService } from "./services/commission.service";
import { ensureDentistServices, getLocationOwnerIds, getLocationSummary, getOwnedLocation, isLocationOwner, registerLocationApprovedHandler, registerLocationUsageCheck } from "@/modules/practices";
import { notificationsService } from "@/modules/notifications";
import { registerAccountDeactivatedHandler } from "@/modules/identity";
import { ChairsService } from "./services/chairs.service";
import { RentalsService } from "./services/rentals.service";

const chairs = new PrismaChairsRepository();

export const commissionService = new CommissionService({ commission: new PrismaCommissionRepository(), audit: auditService, runInTransaction });

export const rentalsService = new RentalsService({
  rentals: new PrismaRentalsRepository(),
  reviews: new PrismaReviewsRepository(),
  chairs,
  practices: { getLocationSummary, isLocationOwner },
  audit: auditService,
  runInTransaction,
  commissionBasisPoints: (db) => commissionService.currentBasisPoints(db),
  notify: notificationsService,
  locationOwnerIds: getLocationOwnerIds,
  ensureRenterServices: ensureDentistServices,
});

export const chairsService = new ChairsService({
  chairs,
  practices: { getOwnedLocation, isLocationOwner },
  audit: auditService,
  runInTransaction,
  hasActiveRentals: (chairId, db) => rentalsService.hasActiveForChair(chairId, db),
  hostRatings: (userIds) => rentalsService.hostRatings(userIds),
  blockedHosts: () => rentalsService.blockedHosts(),
  notify: notificationsService,
  locationOwnerIds: getLocationOwnerIds,
});

// Waiting or current rentals at an address block deactivating or deleting it (practices asks; rent-a-chair answers).
registerLocationUsageCheck(async (locationId, db) => ((await rentalsService.hasActiveAtLocation(locationId, db)) ? ["CHAIR_RENTALS"] : []));


// When staff approve an address, the chairs whose owner already pressed Publish go live (practices calls; rent-a-chair acts).
registerLocationApprovedHandler((locationId, context, db) => chairsService.publishAfterAddressApproval(locationId, context, db));

/** appointments: cancel the renter's patient visits when a rental is cancelled (inside its transaction). */
export const registerRentalCancelledHandler = rentalsService.onRentalCancelled.bind(rentalsService);

// Suspending or closing an account ends its chair rentals and waiting requests (identity asks; rent-a-chair answers).
registerAccountDeactivatedHandler(rentalsService.endForDeactivatedAccount);
/** appointments: how many upcoming visits depend on each rental. */
export const registerRentalAppointmentsCounter = rentalsService.countAppointmentsWith.bind(rentalsService);
