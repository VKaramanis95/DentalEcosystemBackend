import "@/composition/wiring";
import { getHealth } from "@/platform/controllers/health.controller";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/health – method → controller. */
export default apiRoute({ GET: getHealth });
