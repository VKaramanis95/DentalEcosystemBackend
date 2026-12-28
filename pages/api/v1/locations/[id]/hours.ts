import "@/composition/wiring";
import { getOpeningHours, setOpeningHours } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/locations/{id}/hours – weekly hours when the dentist sees his own patients (owner). */
export default apiRoute({ GET: getOpeningHours, PUT: setOpeningHours });
