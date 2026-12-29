import "@/composition/wiring";
import { rescheduleAppointment } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/appointments/{id}/reschedule – method → controller. */
export default apiRoute({ POST: rescheduleAppointment });
