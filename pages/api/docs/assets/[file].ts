import { getDocsAsset } from "@/controllers/docs.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/docs/assets/{file} – Swagger UI files (method → controller). */
export default apiRoute({ GET: getDocsAsset });
