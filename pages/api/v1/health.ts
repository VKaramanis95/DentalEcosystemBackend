import { getHealth } from "@/controllers/health.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/health – method → controller. */
export default apiRoute({ GET: getHealth });
