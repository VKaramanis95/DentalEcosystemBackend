import "@/composition/wiring";
import { listIncomingRentals } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/rentals/incoming – method → controller. */
export default apiRoute({ GET: listIncomingRentals });
