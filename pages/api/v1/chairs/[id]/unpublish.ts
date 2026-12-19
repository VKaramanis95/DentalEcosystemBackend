import { unpublishChair } from "@/controllers/chairs.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/chairs/{id}/unpublish – method → controller. */
export default apiRoute({ POST: unpublishChair });
