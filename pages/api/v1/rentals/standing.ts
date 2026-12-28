import "@/composition/wiring";
import { getRentalStanding } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/rentals/standing – method → controller. */
export default apiRoute({ GET: getRentalStanding });
