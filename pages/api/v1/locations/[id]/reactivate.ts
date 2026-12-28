import "@/composition/wiring";
import { reactivateLocation } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/locations/{id}/reactivate – method → controller. */
export default apiRoute({ POST: reactivateLocation });
