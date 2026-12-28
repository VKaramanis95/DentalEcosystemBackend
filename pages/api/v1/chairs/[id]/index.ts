import "@/composition/wiring";
import { deleteChair, updateChair } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/chairs/{id} – method → controller. */
export default apiRoute({ PATCH: updateChair, DELETE: deleteChair });
