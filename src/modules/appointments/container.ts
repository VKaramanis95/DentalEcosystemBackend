import { auditService } from "@/platform/audit/container";
import { runInTransaction } from "@/platform/database/transaction";
import { notificationsService } from "@/modules/notifications";
import { getListedDentist } from "@/modules/directory";
import { registerLocationUsageCheck } from "@/modules/practices";
import { registerRentalAppointmentsCounter, registerRentalCancelledHandler } from "@/modules/rent-a-chair";
import { PrismaAppointmentsRepository } from "./repositories/appointments.repository";
import { AppointmentsService } from "./services/appointments.service";
import { PrismaReviewsRepository } from "./repositories/reviews.repository";
import { ReviewsService } from "./services/reviews.service";

const appointments = new PrismaAppointmentsRepository();

export const appointmentsService = new AppointmentsService({
  appointments,
  listedDentist: getListedDentist,
  audit: auditService,
  runInTransaction,
  notify: notificationsService,
});

export const reviewsService = new ReviewsService({
  reviews: new PrismaReviewsRepository(),
  appointments,
  listedDentist: getListedDentist,
  audit: auditService,
  runInTransaction,
  notify: notificationsService,
});

// Upcoming visits block hiding or deleting an address; past visits block deleting it (practices asks; appointments answers).
registerLocationUsageCheck((locationId, db, purpose) => appointmentsService.locationBlockers(locationId, db, purpose));

// Cancelling a rental cancels the renter's patient visits at that chair; the rental cards show how many there are.
registerRentalCancelledHandler(appointmentsService.cancelForRental);
registerRentalAppointmentsCounter((rentalIds, db) => appointmentsService.countForRentals(rentalIds, db));
