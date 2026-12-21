import { getOpeningHours, setOpeningHours } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/locations/{id}/hours – weekly opening hours (owner). */
export default apiRoute({ GET: getOpeningHours, PUT: setOpeningHours });
