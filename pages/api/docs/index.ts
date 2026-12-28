import "@/composition/wiring";
import { getDocsPage } from "@/composition/docs.controller";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/docs – Swagger page (method → controller). */
export default apiRoute({ GET: getDocsPage });
