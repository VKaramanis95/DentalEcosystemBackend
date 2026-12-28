import "@/composition/wiring";
import { listMyRentals } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/rentals/mine – method → controller. */
export default apiRoute({ GET: listMyRentals });
