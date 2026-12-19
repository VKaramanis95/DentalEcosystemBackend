import { deleteChair, updateChair } from "@/controllers/chairs.controller";
import { apiRoute } from "@/middleware/api-handler";

/** /api/v1/chairs/{id} – method → controller. */
export default apiRoute({ PATCH: updateChair, DELETE: deleteChair });
