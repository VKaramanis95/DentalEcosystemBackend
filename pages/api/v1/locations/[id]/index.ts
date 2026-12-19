import { updateLocation } from "@/controllers/practices.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/locations/{id} – method → controller. */
export default apiRoute({ PATCH: updateLocation });
