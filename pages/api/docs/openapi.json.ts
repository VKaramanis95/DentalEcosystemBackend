import { getOpenApiDocument } from "@/controllers/docs.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/docs/openapi.json – OpenAPI document (method → controller). */
export default apiRoute({ GET: getOpenApiDocument });
