import "@/composition/wiring";
import { acceptRental } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/rentals/{id}/accept – method → controller. */
export default apiRoute({ POST: acceptRental });
