import "@/composition/wiring";
import { completeAppointment } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/appointments/{id}/complete – the dentist marks the visit done. */
export default apiRoute({ POST: completeAppointment });
