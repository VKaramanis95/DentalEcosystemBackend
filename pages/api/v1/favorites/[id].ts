import "@/composition/wiring";
import { addFavorite, removeFavorite } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/favorites/{id} – method → controller. */
export default apiRoute({ PUT: addFavorite, DELETE: removeFavorite });
