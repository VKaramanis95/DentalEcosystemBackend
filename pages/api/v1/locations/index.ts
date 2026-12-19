import { searchLocations } from "@/controllers/practices.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/locations – method → controller. */
export default apiRoute({ GET: searchLocations });
