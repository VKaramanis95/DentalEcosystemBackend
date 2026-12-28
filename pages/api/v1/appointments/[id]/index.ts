import "@/composition/wiring";
import { getAppointment } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/appointments/{id} – for its patient or dentist. */
export default apiRoute({ GET: getAppointment });
