import "@/composition/wiring";
import { reviewChair } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/chairs/{id}/review – method → controller. */
export default apiRoute({ PATCH: reviewChair });
