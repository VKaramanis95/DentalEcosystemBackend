import "@/composition/wiring";
import { listFavorites } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/favorites – method → controller. */
export default apiRoute({ GET: listFavorites });
