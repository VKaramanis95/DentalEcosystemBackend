import "@/composition/wiring";
import { getRental } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/rentals/{id} – method → controller. */
export default apiRoute({ GET: getRental });
