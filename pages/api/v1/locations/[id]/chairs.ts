import { createChair, listChairs } from "@/controllers/chairs.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/locations/{id}/chairs – method → controller. */
export default apiRoute({ GET: listChairs, POST: createChair });
