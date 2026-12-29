import "@/composition/wiring";
import { staffCancelAppointment } from "@/modules/appointments";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/appointments/{id}/staff-cancel – method → controller. */
export default apiRoute({ POST: staffCancelAppointment });
