import { searchLocations } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/locations – method → controller. */
export default apiRoute({ GET: searchLocations });
