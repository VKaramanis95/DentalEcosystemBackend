import "@/composition/wiring";
import { listFavoriteIds } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/favorites/ids – method → controller. */
export default apiRoute({ GET: listFavoriteIds });
