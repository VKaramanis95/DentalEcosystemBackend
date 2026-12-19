import { requestToPractise } from "@/controllers/practices.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/locations/{id}/practice-requests – method → controller. */
export default apiRoute({ POST: requestToPractise });
