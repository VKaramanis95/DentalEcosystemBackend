import "@/composition/wiring";
import { getLocationServices, setLocationServices } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/locations/{id}/services – services and "from" prices (owner). */
export default apiRoute({ GET: getLocationServices, PUT: setLocationServices });
