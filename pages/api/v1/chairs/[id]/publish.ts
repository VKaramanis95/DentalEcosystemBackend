import { publishChair } from "@/controllers/chairs.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/chairs/{id}/publish – method → controller. */
export default apiRoute({ POST: publishChair });
