import "@/composition/wiring";
import { deactivateLocation } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/locations/{id}/deactivate – method → controller. */
export default apiRoute({ POST: deactivateLocation });
