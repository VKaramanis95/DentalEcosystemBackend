import "@/composition/wiring";
import { searchChairListings } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/chair-listings – method → controller. */
export default apiRoute({ GET: searchChairListings });
