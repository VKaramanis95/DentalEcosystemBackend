import "@/composition/wiring";
import { createChair, listChairs } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/locations/{id}/chairs – method → controller. */
export default apiRoute({ GET: listChairs, POST: createChair });
