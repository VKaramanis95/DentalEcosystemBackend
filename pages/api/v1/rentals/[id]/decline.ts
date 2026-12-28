import "@/composition/wiring";
import { declineRental } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/rentals/{id}/decline – method → controller. */
export default apiRoute({ POST: declineRental });
