import { auditService } from "@/platform/audit/container";
import { runInTransaction } from "@/platform/database/transaction";
import { PrismaPracticesRepository } from "./repositories/practices.repository";
import { PracticesService } from "./services/practices.service";
import { PrismaLocationDetailsRepository } from "./repositories/location-details.repository";
import { LocationDetailsService } from "./services/location-details.service";
import { notificationsService } from "@/modules/notifications";
import { geocoder } from "@/platform/utils/geocoder";

export const practicesService = new PracticesService({
  practices: new PrismaPracticesRepository(),
  audit: auditService,
  runInTransaction,
  notify: notificationsService,
  geocoder,
});

export const locationDetailsService = new LocationDetailsService({
  details: new PrismaLocationDetailsRepository(),
  practices: practicesService,
  audit: auditService,
  runInTransaction,
});


export const getOwnedLocation = practicesService.getOwnedLocation.bind(practicesService);
export const getLocationSummary = practicesService.getLocationSummary.bind(practicesService);
export const isLocationOwner = practicesService.isLocationOwner.bind(practicesService);
export const getLocationOwnerIds = practicesService.locationOwnerIds.bind(practicesService);
/** Other modules react here when staff approve an address (inside the review transaction). */
export const registerLocationApprovedHandler = practicesService.onLocationApproved.bind(practicesService);
/** Other modules report here that an address is still in use (blocks deactivating and deleting it). */
export const registerLocationUsageCheck = practicesService.addUsageCheck.bind(practicesService);

/** rent-a-chair: give a dentist the usual services of their specialty when their first rental is accepted. */
export const ensureDentistServices = locationDetailsService.ensureDentistServices.bind(locationDetailsService);
