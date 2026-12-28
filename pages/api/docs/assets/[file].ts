import "@/composition/wiring";
import { getDocsAsset } from "@/composition/docs.controller";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/docs/assets/{file} – Swagger UI files (method → controller). */
export default apiRoute({ GET: getDocsAsset });
