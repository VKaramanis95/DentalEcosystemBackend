import { searchChairListings } from "@/controllers/chairs.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/chair-listings – method → controller. */
export default apiRoute({ GET: searchChairListings });
