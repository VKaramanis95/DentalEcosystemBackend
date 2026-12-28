import "@/composition/wiring";
import { rateRental } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/rentals/{id}/review – method → controller. */
export default apiRoute({ POST: rateRental });
