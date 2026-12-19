import { getChairListing } from "@/controllers/chairs.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/chair-listings/{id} – method → controller. */
export default apiRoute({ GET: getChairListing });
