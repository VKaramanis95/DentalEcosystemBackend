import "@/composition/wiring";
import { deleteLocation, updateLocation } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/locations/{id} – method → controller. */
export default apiRoute({ PATCH: updateLocation, DELETE: deleteLocation });
