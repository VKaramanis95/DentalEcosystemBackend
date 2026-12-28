import "@/composition/wiring";
import { requestRental } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/chair-listings/{id}/rentals – method → controller. */
export default apiRoute({ POST: requestRental });
