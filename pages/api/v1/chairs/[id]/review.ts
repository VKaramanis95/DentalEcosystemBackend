import { reviewChair } from "@/controllers/chairs.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/chairs/{id}/review – method → controller. */
export default apiRoute({ PATCH: reviewChair });
