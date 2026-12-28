import "@/composition/wiring";
import { getChairListing } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/chair-listings/{id} – method → controller. */
export default apiRoute({ GET: getChairListing });
