import { getDocsPage } from "@/controllers/docs.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/docs – Swagger page (method → controller). */
export default apiRoute({ GET: getDocsPage });
