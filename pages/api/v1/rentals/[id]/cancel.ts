import "@/composition/wiring";
import { cancelRental } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/rentals/{id}/cancel – method → controller. */
export default apiRoute({ POST: cancelRental });
