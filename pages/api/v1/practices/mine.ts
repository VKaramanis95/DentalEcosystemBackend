import { listMyPractices } from "@/controllers/practices.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/practices/mine – method → controller. */
export default apiRoute({ GET: listMyPractices });
