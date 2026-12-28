import "@/composition/wiring";
import { setLocationPin } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/locations/{id}/pin – the owner places the address's map point. */
export default apiRoute({ PUT: setLocationPin });
