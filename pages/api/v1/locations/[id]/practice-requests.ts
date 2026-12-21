import { requestToPractise } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/locations/{id}/practice-requests – method → controller. */
export default apiRoute({ POST: requestToPractise });
