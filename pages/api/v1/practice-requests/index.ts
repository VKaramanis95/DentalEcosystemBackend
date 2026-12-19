import { listPracticeRequests } from "@/controllers/practices.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/practice-requests – method → controller. */
export default apiRoute({ GET: listPracticeRequests });
