import { listPracticeRequests } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/practice-requests – method → controller. */
export default apiRoute({ GET: listPracticeRequests });
