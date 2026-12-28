import "@/composition/wiring";
import { getMyServices, setMyServices } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/users/me/services – a dentist's own services, shown with the days they rent a chair. */
export default apiRoute({ GET: getMyServices, PUT: setMyServices });
