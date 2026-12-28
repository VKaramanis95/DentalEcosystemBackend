import "@/composition/wiring";
import { withdrawRental } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/rentals/{id}/withdraw – method → controller. */
export default apiRoute({ POST: withdrawRental });
