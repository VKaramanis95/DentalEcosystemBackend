import { reviewLocation } from "@/controllers/practices.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/locations/{id}/review – method → controller. */
export default apiRoute({ PATCH: reviewLocation });
