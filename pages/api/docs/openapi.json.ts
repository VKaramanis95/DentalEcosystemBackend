import "@/composition/wiring";
import { getOpenApiDocument } from "@/composition/docs.controller";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/docs/openapi.json – OpenAPI document (method → controller). */
export default apiRoute({ GET: getOpenApiDocument });
