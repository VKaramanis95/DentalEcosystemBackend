import "@/composition/wiring";
import { reviewLocation } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/locations/{id}/review – method → controller. */
export default apiRoute({ PATCH: reviewLocation });
